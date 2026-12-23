import { NextResponse } from 'next/server';
import {
  requireRole,
  toErrorResponse,
  type AccountContext,
} from '@/lib/auth/account';
import { sendTemplateMessage } from '@/lib/whatsapp/meta-api';
import { schedulePaymentErrorSignal } from '@/lib/whatsapp/billing-signal';
import { decrypt } from '@/lib/whatsapp/encryption';
import type { SendTimeParams } from '@/lib/whatsapp/template-send-builder';
import { isMessageTemplate } from '@/lib/whatsapp/template-row-guard';
import { createHeaderMediaResolver } from '@/lib/whatsapp/header-media';
import { emptyVariableError } from '@/lib/whatsapp/broadcast-variables';
import { resolveCloudConfig } from '@/lib/whatsapp/cloud-channels';
import {
  assertTemplateChannelCompatible,
  findTemplateRowForWaba,
  TemplateChannelMismatchError,
} from '@/lib/whatsapp/template-waba';
import { ChannelNotConfiguredError } from '@/lib/channels/errors';
import {
  sanitizePhoneForMeta,
  isValidE164,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { excludesOptedOut } from '@/lib/contacts/consent-rules';
import { loadOptedOutMatcher } from '@/lib/contacts/opted-out-phones';
import { BroadcastError } from '@/lib/whatsapp/broadcast-core';
import { assertFitsQuota } from '@/lib/whatsapp/broadcast-dispatch';
import { loadAccountQuota } from '@/lib/whatsapp/messaging-limit-server';

interface BroadcastResult {
  phone: string;
  status: 'sent' | 'failed';
  whatsapp_message_id?: string;
  error?: string;
}

/**
 * Two input shapes are accepted:
 *
 *   NEW (preferred — supports per-recipient variable substitution):
 *     {
 *       recipients: Array<{ phone: string; params: string[] }>,
 *       template_name, template_language
 *     }
 *
 *   LEGACY (all phones receive the same params — kept so existing
 *   callers don't break):
 *     {
 *       phone_numbers: string[],
 *       template_params: string[],
 *       template_name, template_language
 *     }
 *
 * Previous implementation only supported the legacy shape, and the
 * sending hook was forced to ship every batch with `templateParams[0]`
 * — meaning every recipient got contact-0's personalization. The new
 * shape is what actually fixes that.
 */
interface NewRecipient {
  phone: string;
  /** Body variable values, one per {{N}}. Legacy field. */
  params?: string[];
  /**
   * Structured per-send values (header text variable, media URL
   * override, URL/COPY_CODE button values). When set, takes
   * precedence over `params` for the body too — see
   * sendTemplateMessage for the merge rules.
   */
  messageParams?: SendTimeParams;
}

export async function POST(request: Request) {
  try {
    // Disparar é enviar mensagem: piso `agent`, o mesmo das rotas de
    // `/api/broadcasts/**`. Vem antes de qualquer leitura de credencial ou
    // chamada à Meta: esta rota não grava nada, então a RLS nunca a barra.
    let ctx: AccountContext;
    try {
      ctx = await requireRole('agent');
    } catch (e) {
      return toErrorResponse(e);
    }
    const { supabase, userId, accountId } = ctx;

    // Per-user broadcast budget. Note: this limits how often a user
    // can *start* a campaign, not how many messages go out inside
    // one — the fan-out loop below runs without additional gating.
    const limit = checkRateLimit(`broadcast:${userId}`, RATE_LIMITS.broadcast);
    if (!limit.success) {
      return rateLimitResponse(limit);
    }

    const body = await request.json();
    const {
      recipients: newRecipients,
      phone_numbers,
      template_name,
      template_language,
      template_params,
      channel_id,
    } = body;

    // Normalize to a list of {phone, params} regardless of shape.
    let recipients: NewRecipient[];
    if (Array.isArray(newRecipients) && newRecipients.length > 0) {
      recipients = newRecipients;
    } else if (Array.isArray(phone_numbers) && phone_numbers.length > 0) {
      const shared: string[] = Array.isArray(template_params)
        ? template_params
        : [];
      recipients = phone_numbers.map((phone: string) => ({
        phone,
        params: shared,
      }));
    } else {
      return NextResponse.json(
        {
          error:
            'Provide either `recipients` (preferred) or `phone_numbers` — must be a non-empty array',
        },
        { status: 400 }
      );
    }

    if (!template_name) {
      return NextResponse.json(
        { error: 'template_name is required' },
        { status: 400 }
      );
    }

    let channel: Awaited<ReturnType<typeof resolveCloudConfig>>['channel'];
    let config: Awaited<ReturnType<typeof resolveCloudConfig>>['config'];
    try {
      ({ channel, config } = await resolveCloudConfig(
        supabase,
        accountId,
        typeof channel_id === 'string' ? channel_id : null
      ));
    } catch (e) {
      if (e instanceof ChannelNotConfiguredError) {
        return NextResponse.json(
          {
            error:
              'WhatsApp not configured. Please set up your WhatsApp integration first.',
          },
          { status: 400 }
        );
      }
      throw e;
    }

    const accessToken = decrypt(config.access_token);

    // SPEC 065 D-3 — recusa antes de planejar. `channel.id` (o canal
    // RESOLVIDO), nunca `channel_id` do corpo: sem escolha explícita o
    // disparo sai pelo padrão da conta, e validar contra "nenhum canal"
    // calaria a guarda no caso mais comum.
    try {
      await assertTemplateChannelCompatible(supabase, {
        accountId,
        channelId: channel.id,
        templateName: template_name,
        templateLanguage: template_language || 'en_US',
      });
    } catch (e) {
      if (e instanceof TemplateChannelMismatchError) {
        return NextResponse.json(
          { error: e.message, code: e.code },
          { status: e.status }
        );
      }
      throw e;
    }

    // Load the template row once so sendTemplateMessage can build
    // header + button components on each iteration. Loading inside
    // the loop would N+1 against Supabase for every recipient.
    // Guard against a malformed local row crashing every send in
    // the loop with the same opaque TypeError — fail loudly once.
    // Scoped to the resolved channel's WABA (SPEC 064 D-2) — see
    // template-waba.ts for why a plain `.maybeSingle()` breaks the
    // moment a second WABA gets a same-named template.
    const rawTemplateRow = await findTemplateRowForWaba(supabase, {
      accountId,
      name: template_name,
      language: template_language || 'en_US',
      wabaId: config.waba_id ?? null,
    });
    if (rawTemplateRow && !isMessageTemplate(rawTemplateRow)) {
      return NextResponse.json(
        {
          error:
            'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before broadcasting.',
        },
        { status: 500 }
      );
    }
    const templateRow = rawTemplateRow ?? null;

    // Header de mídia: o bucket virou privado na migração 040, então a
    // URL do template precisa ser assinada. Um disparo longo
    // ultrapassaria a validade de uma assinatura única, então o
    // resolvedor reassina sozinho antes de vencer — ver `header-media.ts`.
    const resolveHeaderParams = createHeaderMediaResolver(
      supabase,
      templateRow
    );

    // Descadastro (LGPD, SPEC 044 §6.8): a mesma regra do disparo pelo
    // painel. Sem linha local do template a categoria é desconhecida e
    // vale a conservadora — não mandar.
    const isOptedOut = excludesOptedOut(templateRow?.category)
      ? await loadOptedOutMatcher(supabase, accountId)
      : () => false;

    // Teto da Meta por disparo, no número que vai enviar. Só conta quem
    // de fato receberia, e a recusa vem antes do primeiro envio.
    const quota = await loadAccountQuota(supabase, accountId, {
      channelId: channel.id,
    });
    const sendable = recipients.filter((r) => {
      const phone = sanitizePhoneForMeta(r.phone);
      return isValidE164(phone) && !isOptedOut(phone);
    }).length;
    assertFitsQuota(
      sendable,
      quota.configured ? quota.snapshot.batchLimit : Number.POSITIVE_INFINITY
    );

    const results: BroadcastResult[] = [];
    let sentCount = 0;
    let failedCount = 0;
    let excludedOptedOut = 0;

    for (const recipient of recipients) {
      const sanitized = sanitizePhoneForMeta(recipient.phone);

      if (!isValidE164(sanitized)) {
        results.push({
          phone: recipient.phone,
          status: 'failed',
          error: 'Invalid phone number format',
        });
        failedCount++;
        continue;
      }

      if (isOptedOut(sanitized)) {
        results.push({
          phone: recipient.phone,
          status: 'failed',
          error: 'Contact has opted out of marketing messages',
        });
        failedCount++;
        excludedOptedOut++;
        continue;
      }

      const emptyVariable = emptyVariableError(
        recipient.messageParams?.body ?? recipient.params ?? [],
        templateRow
      );
      if (emptyVariable) {
        results.push({
          phone: recipient.phone,
          status: 'failed',
          error: emptyVariable,
        });
        failedCount++;
        continue;
      }

      // Retry with phone variants on "not in allowed list" so numbers
      // that differ only in a trunk-prefix 0 still reach recipients.
      const variants = phoneVariants(sanitized);
      let sentMessageId: string | null = null;
      let lastError: string | null = null;

      for (const variant of variants) {
        try {
          const result = await sendTemplateMessage({
            phoneNumberId: config.phone_number_id,
            accessToken,
            to: variant,
            templateName: template_name,
            language: template_language || 'en_US',
            template: templateRow ?? undefined,
            messageParams: await resolveHeaderParams(recipient.messageParams),
            params: recipient.params ?? [],
          });
          sentMessageId = result.messageId;
          lastError = null;
          break;
        } catch (error) {
          // SPEC 076 RF-07 — rota que chama a Meta direto, fora de
          // `sendContentViaChannel`: o gancho do 131042 síncrono é
          // repetido aqui. Best-effort, sem esperar.
          schedulePaymentErrorSignal({
            accountId,
            phoneNumberId: config.phone_number_id,
            error,
          });
          const errorMessage =
            error instanceof Error ? error.message : 'Unknown error';
          if (!isRecipientNotAllowedError(errorMessage)) {
            lastError = errorMessage;
            break;
          }
          lastError = errorMessage;
          // retry with next variant
        }
      }

      if (sentMessageId) {
        results.push({
          phone: recipient.phone,
          status: 'sent',
          whatsapp_message_id: sentMessageId,
        });
        sentCount++;
      } else {
        console.error(
          `Failed to send broadcast to ${recipient.phone}:`,
          lastError
        );
        results.push({
          phone: recipient.phone,
          status: 'failed',
          error: lastError || 'Unknown error',
        });
        failedCount++;
      }
    }

    return NextResponse.json({
      success: true,
      total: recipients.length,
      sent: sentCount,
      failed: failedCount,
      excludedOptedOut,
      results,
    });
  } catch (error) {
    if (error instanceof BroadcastError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error('Error in WhatsApp broadcast POST:', error);
    return NextResponse.json(
      { error: 'Failed to process broadcast' },
      { status: 500 }
    );
  }
}
