import type {
  Automation,
  AutomationLogStepResult,
  AutomationStep,
  AutomationTriggerType,
  ConditionStepConfig,
  KeywordMatchTriggerConfig,
  InteractiveReplyTriggerConfig,
  SendMessageStepConfig,
  SendButtonsStepConfig,
  SendListStepConfig,
  SendTemplateStepConfig,
  SendWebhookStepConfig,
  TagStepConfig,
  UpdateContactFieldStepConfig,
  WaitStepConfig,
  CreateDealStepConfig,
  AssignConversationStepConfig,
  WindowGuardConfig,
} from '@/types';
import { resolveWindowRoute, type FallbackChannel } from './window-fallback';
import { supabaseAdmin } from './admin-client';
import {
  engineSendText,
  engineSendTemplate,
  engineSendInteractive,
} from './meta-send';
import { validateInteractivePayload } from '@/lib/whatsapp/interactive';
import { resolveSessionWindow } from '@/lib/channels/session-window';
import { sendAndPersistOutbound } from '@/lib/channels/send';
import { findOrCreateConversation } from '@/lib/whatsapp/resolve-conversation';
import { ColdSendLimitError } from '@/lib/channels/cold-send-wiring';
import { ChannelNotConfiguredError } from '@/lib/channels/errors';
import type { ChannelType } from '@/lib/channels/types';
import { isDeliverableUrl } from '@/lib/webhooks/ssrf';
import { isAccountBlocked } from '@/lib/platform/blocked';
import { ASSIGNABLE_ACCOUNT_ROLES } from '@/lib/auth/roles';
import { isAssignableMember } from '@/lib/inbox/assignment';
import { excludesOptedOut, isOptedOut } from '@/lib/contacts/consent';
import { recordActivity } from '@/lib/activity/record';

// ------------------------------------------------------------
// Public API
// ------------------------------------------------------------

/**
 * Caracteres que um id pode ter para entrar numa expressão `.or()` do
 * PostgREST sem poder reescrevê-la. Vírgula, ponto, parêntese e aspas
 * são a sintaxe do filtro — nenhum deles passa. Ver o uso em
 * `runAutomationsForTrigger`.
 */
const SAFE_FILTER_ID = /^[A-Za-z0-9_-]+$/;

export interface AutomationContext {
  /** Raw message text, for keyword_match + message_content conditions. */
  message_text?: string;
  /** Conversation the event belongs to, if any. */
  conversation_id?: string;
  /** Arbitrary variables accumulated during execution. */
  vars?: Record<string, unknown>;
  /** The tag id that was added, for tag_added trigger. */
  tag_id?: string;
  /** Agent the conversation was assigned to, for conversation_assigned. */
  agent_id?: string;
  /** Button / list-row id the customer tapped, for interactive_reply. */
  interactive_reply_id?: string;
}

export interface DispatchInput {
  /** Account-level tenancy key. Drives the lookup of which active
   *  automations to fire — `automations.account_id` is the tenant
   *  isolation after migration 017. Replaces the previous `userId`
   *  field; the per-automation user_id is read off each row when
   *  needed (sender identity for outbound messages, log audit). */
  accountId: string;
  triggerType: AutomationTriggerType;
  contactId?: string | null;
  /**
   * `channels.id` de onde o evento veio (SPEC 065 D-4). Preenchido por
   * `lib/channels/ingest.ts`, que já o tem em mãos.
   *
   * Decide QUAIS automações são candidatas: com canal, rodam as sem
   * escopo mais as escopadas nele; **sem** canal (o POST manual de
   * `/api/automations/engine`, que não sabe de onde veio), rodam só as
   * sem escopo — nunca "todas". Uma automação criada para o número de
   * Suporte não pode disparar por um evento cuja origem ninguém sabe.
   */
  channelId?: string | null;
  context?: AutomationContext;
}

/**
 * Fire all active automations matching the given trigger for an
 * account.
 *
 * Must never throw — callers use fire-and-forget from the webhook.
 * All errors are caught and logged; per-automation failures are
 * recorded into automation_logs with status='failed'.
 */
export async function runAutomationsForTrigger(
  input: DispatchInput
): Promise<void> {
  try {
    const db = supabaseAdmin();

    // SPEC 062 §4.3 ponto 2. This client is service-role, so RLS — the
    // layer that stops a blocked account everywhere else — does not
    // apply. Without this line a blocked account keeps auto-replying
    // and keeps sending. Placed before the contact-ownership check so a
    // blocked account costs one query, not three.
    if (await isAccountBlocked(db, input.accountId)) {
      return;
    }

    // Tenant isolation. `contactId` can be caller-supplied (the manual
    // POST /api/automations/engine entrypoint reads it straight from the
    // request body), and every step below runs through the service-role
    // client, which bypasses RLS. So before any step can touch the
    // contact, verify it actually belongs to this account. A foreign or
    // forged id is refused silently — callers are fire-and-forget, and a
    // distinct error would leak whether a given contact UUID exists.
    if (input.contactId) {
      const { data: owned, error: ownErr } = await db
        .from('contacts')
        .select('id')
        .eq('id', input.contactId)
        .eq('account_id', input.accountId)
        .maybeSingle();
      if (ownErr) {
        console.error('[automations] contact ownership check failed:', ownErr);
        return;
      }
      if (!owned) {
        console.warn(
          '[automations] contact not in account, refusing dispatch',
          input.contactId
        );
        return;
      }
    }

    const base = db
      .from('automations')
      .select('*')
      .eq('account_id', input.accountId)
      .eq('trigger_type', input.triggerType)
      .eq('is_active', true);

    // SPEC 065 D-4. `idx_automations_active_trigger_channel` (migração
    // 075) cobre exatamente este filtro. Ver `DispatchInput.channelId`
    // para por que a ausência de canal restringe em vez de liberar.
    //
    // `.or()` monta um filtro por STRING, então o id é conferido contra
    // o formato de UUID antes de entrar nela. Hoje ele só vem de
    // `ingest.ts` (um uuid lido do nosso próprio banco), mas um valor
    // com vírgula ou parêntese reescreveria a expressão inteira — e o
    // dia em que alguém repassar `body.channel_id` para cá, isto já
    // está no lugar. Formato inválido cai no ramo restritivo.
    const scopedChannelId =
      input.channelId && SAFE_FILTER_ID.test(input.channelId)
        ? input.channelId
        : null;
    const { data: automations, error } = await (scopedChannelId
      ? base.or(`channel_id.is.null,channel_id.eq.${scopedChannelId}`)
      : base.is('channel_id', null));

    if (error) {
      console.error('[automations] fetch failed:', error);
      return;
    }
    if (!automations || automations.length === 0) return;

    for (const automation of automations as Automation[]) {
      if (!triggerMatches(automation, input.context)) continue;
      try {
        await executeAutomation(automation, input);
      } catch (err) {
        console.error('[automations] execute failed:', automation.id, err);
      }
    }
  } catch (err) {
    console.error('[automations] dispatch failed:', err);
  }
}

/**
 * Execute ONE already-resolved automation. Exists for the session-window
 * scan (SPEC 045 §5.5.3), which enumerates the automations itself and
 * claims per (automation × conversation × window anchor).
 *
 * ⚠️ Do NOT "simplify" this back into `runAutomationsForTrigger`. That
 * function fetches and runs EVERY active automation of the trigger in
 * the account — the right contract for a webhook event, and the wrong
 * one for the scan. With two automations of this trigger in an account,
 * a per-automation claim loop calling it would run both on each claim:
 * 4 executions for 2 intended, 2 duplicate messages to the customer,
 * and a claims table showing exactly 2 rows — i.e. an audit trail that
 * says everything is fine. The regression is invisible in the claims
 * table, invisible in EXPLAIN, and only shows up in an account that has
 * a second automation.
 *
 * Tenancy is the CALLER's responsibility — there's no ownership check
 * here because the scan's contact and conversation both come out of a
 * query already scoped by `account_id`. Any other caller must provide
 * the same guarantee.
 *
 * Unlike `runAutomationsForTrigger`, this THROWS on failure: the caller
 * records the outcome on the claim row (`sent_at` / `failed_at`, §5.5.5)
 * and has nothing to record if failures are swallowed here.
 */
export async function runSingleAutomation(
  automation: Automation,
  input: DispatchInput
): Promise<void> {
  // Falls through to the final `return true` for this trigger today,
  // but calling it keeps the new path equivalent to the old one if the
  // trigger ever grows a filterable trigger_config.
  if (!triggerMatches(automation, input.context)) return;
  await executeAutomation(automation, input);
}

/**
 * Resume a run that was parked at a wait step. Called from the cron
 * endpoint after it grabs a due `automation_pending_executions` row.
 */
export async function resumePendingExecution(pending: {
  id: string;
  automation_id: string;
  /** Audit-only; the automation row carries account_id for tenancy. */
  user_id: string;
  /** Account-scoped lookups read from the automation row, so this
   *  field is just here to mirror the row shape and keep the cron's
   *  pass-through self-documenting. */
  account_id: string;
  contact_id: string | null;
  log_id: string | null;
  parent_step_id: string | null;
  branch: 'yes' | 'no' | null;
  next_step_position: number;
  context: AutomationContext;
}): Promise<void> {
  const db = supabaseAdmin();

  // SPEC 062 §4.3 ponto 2, same gate as `runAutomationsForTrigger` above.
  // This entry point is reached directly by id from the cron's drain
  // loop, not through the trigger-matching path that already checks
  // this — without it, a `wait` step resuming after the account was
  // blocked would run every step after it (tags, deals, webhooks),
  // even though a fresh trigger firing for that account is refused.
  if (await isAccountBlocked(db, pending.account_id)) {
    await markPending(pending.id, 'done');
    return;
  }

  const { data: automation, error } = await db
    .from('automations')
    .select('*')
    .eq('id', pending.automation_id)
    .single();

  if (error || !automation) {
    console.error(
      '[automations] resume: missing automation',
      pending.automation_id,
      error
    );
    await markPending(pending.id, 'failed');
    return;
  }

  // SPEC 090 Q-24 — só retoma se o `wait` em que esta execução parou ainda
  // está onde ela o gravou. Trocar os passos (painel ou API) recria todos
  // com ids novos; a RPC da 114 realoca ou cancela as esperas na mesma
  // transação, mas uma linha danificada antes dela (o pai apagado pela FK
  // `ON DELETE SET NULL` deixa `parent_step_id` nulo com `branch`
  // preenchido) seria retomada na RAIZ, na posição do ramo: o passo
  // errado. Na dúvida, não roda nada e registra o motivo.
  let resumePointError: string | null;
  try {
    resumePointError = await checkResumePoint(db, pending);
  } catch (err) {
    // Mesmo tratamento da automação que não pôde ser lida, logo acima.
    console.error('[automations] resume: resume point check failed:', err);
    await markPending(pending.id, 'failed');
    return;
  }
  if (resumePointError) {
    console.warn('[automations] resume: resume point gone, run cancelled', {
      pendingId: pending.id,
      automationId: pending.automation_id,
    });
    await finalizeLog(pending.log_id, 'failed', resumePointError);
    await markPending(pending.id, 'failed');
    return;
  }

  try {
    await executeStepsFrom({
      automation: automation as Automation,
      contactId: pending.contact_id,
      context: pending.context ?? {},
      parentStepId: pending.parent_step_id,
      branch: pending.branch,
      startPosition: pending.next_step_position,
      logId: pending.log_id,
      triggerEvent: 'resumed_wait',
    });
    await markPending(pending.id, 'done');
  } catch (err) {
    console.error('[automations] resume failed:', err);
    await markPending(pending.id, 'failed');
  }
}

/** Motivo gravado no log quando a retomada não tem mais onde cair (Q-24). */
export const RESUME_POINT_GONE_MESSAGE =
  'automation_steps_changed: the wait this run was parked at no longer exists after the steps were edited; the run was cancelled';

/**
 * `null` quando o `wait` desta execução continua na posição
 * `next_step_position - 1` do escopo gravado; senão, o motivo para o log.
 * Erro de leitura sobe (o chamador marca a execução como `failed`).
 */
async function checkResumePoint(
  db: ReturnType<typeof supabaseAdmin>,
  pending: {
    automation_id: string;
    parent_step_id: string | null;
    branch: 'yes' | 'no' | null;
    next_step_position: number;
  }
): Promise<string | null> {
  // Ramo sem pai: o pai foi apagado depois que a execução parou.
  if (pending.parent_step_id === null && pending.branch !== null) {
    return RESUME_POINT_GONE_MESSAGE;
  }
  const base = db
    .from('automation_steps')
    .select('id')
    .eq('automation_id', pending.automation_id)
    .eq('step_type', 'wait')
    .eq('position', pending.next_step_position - 1);
  const scoped =
    pending.parent_step_id === null
      ? base.is('parent_step_id', null)
      : base
          .eq('parent_step_id', pending.parent_step_id)
          .eq('branch', pending.branch ?? 'yes');
  const { data, error } = await scoped.limit(1);
  if (error) {
    throw new Error(`resume point lookup failed: ${error.message}`);
  }
  return Array.isArray(data) && data.length > 0
    ? null
    : RESUME_POINT_GONE_MESSAGE;
}

// ------------------------------------------------------------
// Internal execution
// ------------------------------------------------------------

async function executeAutomation(automation: Automation, input: DispatchInput) {
  const db = supabaseAdmin();

  const { data: log, error: logErr } = await db
    .from('automation_logs')
    .insert({
      automation_id: automation.id,
      // Tenancy: matches automation.account_id (NOT NULL post-017).
      account_id: automation.account_id,
      // Audit: keeps the historical "author of this automation"
      // pointer so logs still attribute to the right user even
      // after teammates join the account.
      user_id: automation.user_id,
      contact_id: input.contactId ?? null,
      trigger_event: input.triggerType,
      steps_executed: [],
      status: 'success',
    })
    .select()
    .single();

  if (logErr || !log) {
    console.error('[automations] cannot create log:', logErr);
    return;
  }

  await executeStepsFrom({
    automation,
    contactId: input.contactId ?? null,
    context: input.context ?? {},
    parentStepId: null,
    branch: null,
    startPosition: 0,
    logId: log.id,
    triggerEvent: input.triggerType,
  });

  // Atomic counter update via the SQL function from migration 007.
  // Doing this with a client-side read-modify-write raced when the
  // same automation fired for two contacts simultaneously — both
  // would read N and both write N+1, losing one count permanently.
  const { error: rpcErr } = await db.rpc(
    'increment_automation_execution_count',
    {
      p_automation_id: automation.id,
    }
  );
  if (rpcErr) {
    console.error('[automations] increment counter failed:', rpcErr);
  }
}

interface ExecuteArgs {
  automation: Automation;
  contactId: string | null;
  context: AutomationContext;
  parentStepId: string | null;
  branch: 'yes' | 'no' | null;
  startPosition: number;
  logId: string | null;
  triggerEvent: string;
}

async function executeStepsFrom(args: ExecuteArgs): Promise<void> {
  const db = supabaseAdmin();

  const baseQuery = db
    .from('automation_steps')
    .select('*')
    .eq('automation_id', args.automation.id)
    .gte('position', args.startPosition)
    .order('position', { ascending: true });

  const scoped =
    args.parentStepId === null
      ? baseQuery.is('parent_step_id', null)
      : baseQuery
          .eq('parent_step_id', args.parentStepId)
          .eq('branch', args.branch ?? 'yes');

  const { data: steps, error: stepsErr } = await scoped;

  if (stepsErr) {
    if (args.parentStepId === null) {
      await recordAutomationFailedActivity(
        args.automation,
        args.logId,
        stepsErr.message
      );
    }
    await finalizeLog(args.logId, 'failed', stepsErr.message);
    return;
  }
  if (!steps || steps.length === 0) {
    if (args.parentStepId === null && args.logId) {
      await finalizeLog(args.logId, 'success', null);
    }
    return;
  }

  const results: AutomationLogStepResult[] = [];
  let status: 'success' | 'partial' | 'failed' = 'success';
  let errorMessage: string | null = null;

  for (const step of steps as AutomationStep[]) {
    // `wait` is the suspension point: enqueue and stop processing this
    // scope. The cron endpoint will pick it up later.
    if (step.step_type === 'wait') {
      const cfg = step.step_config as WaitStepConfig;
      const ms = waitMs(cfg);
      const { error: waitErr } = await db
        .from('automation_pending_executions')
        .insert({
          automation_id: args.automation.id,
          // Tenancy: account_id required NOT NULL post-017.
          account_id: args.automation.account_id,
          user_id: args.automation.user_id,
          contact_id: args.contactId,
          log_id: args.logId,
          parent_step_id: args.parentStepId,
          branch: args.branch,
          next_step_position: step.position + 1,
          context: args.context,
          run_at: new Date(Date.now() + ms).toISOString(),
          status: 'pending',
        });
      if (waitErr) {
        // SPEC 090 Q-24: os passos foram trocados enquanto esta execução
        // rodava (a FK de `parent_step_id` recusa o pai já apagado), ou
        // outra falha de gravação. Sem a linha, a execução sumiria com o
        // log parado em `partial`: registra a falha e para.
        console.error('[automations] wait could not be scheduled:', {
          automationId: args.automation.id,
          stepId: step.id,
          error: waitErr.message,
        });
        results.push({
          step_id: step.id,
          step_type: step.step_type,
          status: 'failed',
          detail: waitErr.message,
        });
        await appendResults(
          args.logId,
          results,
          'failed',
          `wait could not be scheduled: ${waitErr.message}`
        );
        return;
      }
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'success',
        detail: `waiting ${cfg.amount} ${cfg.unit}`,
      });
      status = 'partial';
      await appendResults(args.logId, results, status, errorMessage);
      return;
    }

    try {
      if (step.step_type === 'condition') {
        const cfg = step.step_config as ConditionStepConfig;
        const taken = await evaluateCondition(cfg, args);
        results.push({
          step_id: step.id,
          step_type: 'condition',
          status: 'success',
          detail: `branch=${taken ? 'yes' : 'no'}`,
        });
        // Recurse into the chosen branch at position 0 (children use their
        // own ordering within the branch scope).
        await executeStepsFrom({
          ...args,
          parentStepId: step.id,
          branch: taken ? 'yes' : 'no',
          startPosition: 0,
          logId: args.logId,
        });
        continue;
      }

      const stepResult = await runStep(step, args);
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: stepResult.status,
        detail: stepResult.detail,
      });
    } catch (err) {
      const msg = describeStepFailure(err);
      results.push({
        step_id: step.id,
        step_type: step.step_type,
        status: 'failed',
        detail: msg,
      });
      status = 'failed';
      errorMessage = msg;
      break;
    }
  }

  if (args.parentStepId === null) {
    if (status === 'failed') {
      await recordAutomationFailedActivity(
        args.automation,
        args.logId,
        errorMessage
      );
    }
    await appendResults(args.logId, results, status, errorMessage);
  } else {
    // Nested branch — just append results; parent scope decides final status.
    await appendResults(args.logId, results, null, errorMessage);
  }
}

interface StepResult {
  status: 'success' | 'skipped';
  detail: string;
}
function success(detail: string): StepResult {
  return { status: 'success', detail };
}
function skipped(detail: string): StepResult {
  return { status: 'skipped', detail };
}

/**
 * Motivo ESTÁVEL, greppável em `automation_logs`, para todo passo que
 * falha por causa do canal escolhido (o da automação, D-4, ou o do
 * desvio, `fallback_channel`) — SPEC 065 D-8/F8, estendido por um
 * achado de code review.
 *
 * Sem isto, `detail` carregava só a mensagem crua de
 * `ChannelNotConfiguredError` — legível, mas sem um código fixo que uma
 * consulta de auditoria ou um alerta futuro possam filtrar. A versão
 * original só tratava `disabled` (o cenário do D-8: canal que a
 * automação escolheu e que foi desativado DEPOIS) e deixava as outras
 * cinco razões de `ChannelNotConfiguredReason` (`no_channel`,
 * `not_found`, `wrong_type`, `no_credentials`, `read_failed`) sem
 * prefixo nenhum — a próxima que precisasse de um código estável
 * dependeria de alguém lembrar de adicionar mais um `if` aqui.
 *
 * `disabled` continua usando `channel_unavailable` — o MESMO código
 * estável que a campanha já usa desde a SPEC 064 D-3 para o mesmo
 * cenário — em vez de `channel_disabled`, para as duas superfícies
 * (automação e campanha) ficarem grepáveis pelo mesmo termo. As outras
 * cinco usam o próprio `reason` como código.
 */
function describeStepFailure(err: unknown): string {
  if (err instanceof ChannelNotConfiguredError) {
    const code =
      err.reason === 'disabled'
        ? 'channel_unavailable'
        : `channel_${err.reason}`;
    return `${code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

async function runStep(
  step: AutomationStep,
  args: ExecuteArgs
): Promise<StepResult> {
  const db = supabaseAdmin();

  switch (step.step_type) {
    case 'send_message': {
      const cfg = step.step_config as SendMessageStepConfig;
      if (!args.contactId) throw new Error('send_message needs a contact');
      const text = interpolate(cfg.text, args);
      if (!text.trim()) throw new Error('send_message has empty text');
      const conversationId = await resolveConversationId(args);
      const guard = await checkWindowGuard(cfg, conversationId, args);
      if (guard.kind === 'skip') return skipped(guard.detail);
      if (guard.kind === 'fallback') {
        return success(
          await sendFallbackTemplate(guard.template, conversationId, args)
        );
      }
      if (guard.kind === 'fallback_channel') {
        return sendViaFallbackChannel(guard, text, conversationId, args);
      }
      try {
        const { whatsapp_message_id } = await engineSendText({
          accountId: args.automation.account_id,
          userId: args.automation.user_id,
          conversationId,
          contactId: args.contactId,
          text,
        });
        return success(`sent via Meta (${whatsapp_message_id})`);
      } catch (err) {
        // Teto de envio frio estourado (SPEC 049 §6.2, D-1): cota é
        // ADIAMENTO, não defeito (PRD §10.3) — igual à recusa da janela
        // logo acima, e pelo mesmo motivo.
        if (err instanceof ColdSendLimitError) return skipped(err.message);
        throw err;
      }
    }

    case 'send_buttons':
    case 'send_list': {
      const payload = step.step_config as
        SendButtonsStepConfig | SendListStepConfig;
      if (!args.contactId) throw new Error(`${step.step_type} needs a contact`);
      // Validate against Meta's limits before the network call so a bad
      // payload surfaces as a clear failed-step detail rather than a raw
      // Meta 400 mid-conversation.
      const check = validateInteractivePayload(payload);
      if (!check.ok) throw new Error(check.error);
      const conversationId = await resolveConversationId(args);
      const guard = await checkWindowGuard(payload, conversationId, args);
      if (guard.kind === 'skip') return skipped(guard.detail);
      if (guard.kind === 'fallback') {
        return success(
          await sendFallbackTemplate(guard.template, conversationId, args)
        );
      }
      if (guard.kind === 'fallback_channel') {
        // `validate.ts` já barra esta combinação na ativação; isto cobre
        // um step_config escrito à mão direto no banco. Falhar é o certo:
        // entregar um menu sem as opções é pior que não entregar.
        throw new Error(
          `"fallback_channel" is not available for ${step.step_type} — a QR code instance cannot render buttons or lists`
        );
      }
      const { whatsapp_message_id } = await engineSendInteractive({
        accountId: args.automation.account_id,
        userId: args.automation.user_id,
        conversationId,
        contactId: args.contactId,
        payload,
      });
      return success(`interactive sent via Meta (${whatsapp_message_id})`);
    }

    case 'send_template': {
      const cfg = step.step_config as SendTemplateStepConfig;
      const conversationId = await resolveConversationId(args);
      return success(await sendTemplateStep(cfg, conversationId, args));
    }

    case 'add_tag': {
      // contact_tags has no account_id column; cross-tenant protection for
      // the attacker-supplied contactId comes from the ownership guard in
      // runAutomationsForTrigger.
      const cfg = step.step_config as TagStepConfig;
      if (!args.contactId || !cfg.tag_id)
        throw new Error('add_tag needs contact + tag_id');
      await db
        .from('contact_tags')
        .upsert(
          { contact_id: args.contactId, tag_id: cfg.tag_id },
          { onConflict: 'contact_id,tag_id', ignoreDuplicates: true }
        );
      return success(`tag ${cfg.tag_id} added`);
    }

    case 'remove_tag': {
      // See add_tag: tenant scoping relies on the runAutomationsForTrigger
      // ownership guard, since contact_tags carries no account_id.
      const cfg = step.step_config as TagStepConfig;
      if (!args.contactId || !cfg.tag_id)
        throw new Error('remove_tag needs contact + tag_id');
      await db
        .from('contact_tags')
        .delete()
        .eq('contact_id', args.contactId)
        .eq('tag_id', cfg.tag_id);
      return success(`tag ${cfg.tag_id} removed`);
    }

    case 'assign_conversation': {
      // ⚠️ Defense in depth (SPEC 041, F-41-A). `db` é o cliente de
      // service role: a RLS não opina, e nenhuma das travas que a 039
      // criou se aplica aqui — nem a policy `conversations_update` com
      // `WITH CHECK`, nem o RPC `reassign_conversation`.
      //
      // O `.eq('account_id', …)` do UPDATE protege a CONVERSA (não dá
      // para atribuir a de outro inquilino). Não protege o DESTINO:
      // `agent_id` vem de `step_config`, um JSON gravado quando a
      // automação foi criada, e nada o revalida na hora de executar.
      //
      // Sem a checagem abaixo, três cenários — todos plausíveis sem
      // má-fé — deixam a conversa INVISÍVEL PARA TODOS: ela ganha dono
      // (some da fila) mas o dono não é ninguém que a conta enxergue
      // (some da aba "Chat" de todo mundo). Nenhum erro é logado.
      //   1. agente desligado, mas ainda no `step_config`;
      //   2. `round_robin` sorteando um `viewer`, que não pode responder
      //      nem devolver a conversa à fila;
      //   3. uuid de outra conta — a FK da 039 aponta para `auth.users`,
      //      não para `profiles`, então ela passa.
      const cfg = step.step_config as AssignConversationStepConfig;
      if (!args.contactId)
        throw new Error('assign_conversation needs a contact');
      let agentId = cfg.agent_id;
      if (cfg.mode === 'round_robin') {
        // Pick any ELIGIBLE member of the account. The existing
        // implementation only ever returned the automation's author;
        // preserving that shape until a real round-robin algorithm
        // replaces it — mas o filtro de papel não é adiável, senão o
        // sorteio pode cair num `viewer` e travar a conversa.
        const { data: profiles } = await db
          .from('profiles')
          .select('user_id')
          .eq('account_id', args.automation.account_id)
          .in('account_role', ASSIGNABLE_ACCOUNT_ROLES)
          .limit(1);
        agentId = profiles?.[0]?.user_id;
      }
      if (!agentId) return success('no agent resolved');

      // O destino tem de ser membro DESTA conta com papel que possa
      // atender. Mesmo predicado que a 039 usa no backfill (seção 12),
      // compartilhado com os outros escritores de service role.
      const eligible = await isAssignableMember(
        db,
        args.automation.account_id,
        agentId
      );

      if (!eligible) {
        // Retorno de passo, não exceção: a automação continua e o log da
        // execução registra o motivo — mesmo tratamento que
        // `update_contact_field` dá a um custom field de outra conta.
        // Uma automação configurada com um agente que saiu da conta
        // passa a aparecer no log em vez de sumir com a conversa.
        return success(
          `agent ${agentId} is not an eligible member of this account`
        );
      }

      let assignQuery = db
        .from('conversations')
        .update({ assigned_agent_id: agentId })
        .eq('account_id', args.automation.account_id)
        .eq('contact_id', args.contactId);
      // SPEC 065 D-4 (achado de code review): uma automação ESCOPADA a
      // um canal só pode reatribuir a conversa DAQUELE canal — sem
      // isto, ela reatribuía as conversas do contato em TODO canal da
      // conta, já que desde a migração 059 um contato pode ter uma
      // conversa por canal. Sem escopo (`channel_id` null), o
      // comportamento continua o de sempre: qualquer conversa do
      // contato.
      if (args.automation.channel_id) {
        assignQuery = assignQuery.eq('channel_id', args.automation.channel_id);
      }
      await assignQuery;
      return success(`assigned to ${agentId}`);
    }

    case 'update_contact_field': {
      const cfg = step.step_config as UpdateContactFieldStepConfig;
      if (!args.contactId)
        throw new Error('update_contact_field needs a contact');
      // Resolve workflow variables ({{ vars.* }}, {{ message.text }}) so custom
      // values can be populated dynamically from the triggering context.
      const value = interpolate(cfg.value, args);

      // Custom fields are encoded as `custom:<custom_field_id>`; anything else
      // is a built-in contact column.
      if (cfg.field.startsWith('custom:')) {
        const customFieldId = cfg.field.slice('custom:'.length);
        if (!customFieldId) {
          return success(`field ${cfg.field} not writable from automations`);
        }
        // Defense in depth: the service-role client bypasses RLS, so confirm
        // the field definition belongs to this account before writing.
        const { data: field } = await db
          .from('custom_fields')
          .select('id')
          .eq('id', customFieldId)
          .eq('account_id', args.automation.account_id)
          .maybeSingle();
        if (!field) {
          return success(`field ${cfg.field} not writable from automations`);
        }
        // Upsert on the table's UNIQUE(contact_id, custom_field_id) so repeated
        // runs overwrite rather than duplicate. Tenancy is enforced above and,
        // for the contact side, by the entry-point ownership guard.
        await db.from('contact_custom_values').upsert(
          {
            contact_id: args.contactId,
            custom_field_id: customFieldId,
            value,
          },
          { onConflict: 'contact_id,custom_field_id' }
        );
        return success(`custom field updated`);
      }

      const allowed = new Set(['name', 'email', 'company']);
      if (!allowed.has(cfg.field)) {
        return success(`field ${cfg.field} not writable from automations`);
      }
      // Defense in depth: scope the service-role write to the account so
      // a future caller that skips the entry-point ownership guard still
      // cannot write across tenants.
      await db
        .from('contacts')
        .update({ [cfg.field]: value, updated_at: new Date().toISOString() })
        .eq('id', args.contactId)
        .eq('account_id', args.automation.account_id);
      return success(`${cfg.field} updated`);
    }

    case 'create_deal': {
      const cfg = step.step_config as CreateDealStepConfig;
      if (!cfg.pipeline_id || !cfg.stage_id)
        throw new Error('create_deal needs pipeline + stage');
      // Match the account's configured default currency rather than
      // the static `deals.currency` DB default — keeps automation-
      // created deals consistent with the one-currency-per-account
      // rule (issue #218). Fall back to USD if the row is somehow
      // missing the value (pre-021 forks).
      const { data: acct } = await db
        .from('accounts')
        .select('default_currency')
        .eq('id', args.automation.account_id)
        .maybeSingle();
      await db.from('deals').insert({
        // Tenancy + audit, same split as automation_logs above.
        account_id: args.automation.account_id,
        user_id: args.automation.user_id,
        pipeline_id: cfg.pipeline_id,
        stage_id: cfg.stage_id,
        contact_id: args.contactId,
        title: interpolate(cfg.title, args),
        value: cfg.value ?? 0,
        currency: acct?.default_currency ?? 'USD',
        status: 'open',
      });
      return success('deal created');
    }

    case 'send_webhook': {
      const cfg = step.step_config as SendWebhookStepConfig;
      if (!cfg.url) throw new Error('send_webhook needs url');
      // SSRF guard: the URL and headers are account-controlled and the
      // server makes the request, so refuse any destination that resolves
      // to a private / loopback / link-local / reserved address. Mirrors
      // the webhook_endpoints delivery path (see lib/webhooks/deliver.ts).
      if (!(await isDeliverableUrl(cfg.url))) {
        throw new Error('send_webhook: destination not allowed');
      }
      const body = cfg.body_template
        ? interpolate(cfg.body_template, args)
        : JSON.stringify(args.context);
      const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(cfg.headers ?? {}) },
        body,
        // Do NOT follow redirects — a public URL could 3xx-bounce to an
        // internal address, defeating the guard above. Bound the request
        // so a hung/slow internal host can't tie up the runner.
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`webhook returned ${res.status}`);
      return success(`webhook ${res.status}`);
    }

    case 'close_conversation': {
      if (!args.contactId)
        throw new Error('close_conversation needs a contact');
      let closeQuery = db
        .from('conversations')
        .update({ status: 'closed', updated_at: new Date().toISOString() })
        .eq('account_id', args.automation.account_id)
        .eq('contact_id', args.contactId);
      // Mesmo cuidado de `assign_conversation` acima (SPEC 065 D-4,
      // achado de code review): sem isto, fechar a conversa de uma
      // automação escopada a um número fechava a conversa do contato em
      // TODOS os números da conta.
      if (args.automation.channel_id) {
        closeQuery = closeQuery.eq('channel_id', args.automation.channel_id);
      }
      await closeQuery;
      return success('conversation closed');
    }

    default:
      return success(`unknown step: ${step.step_type}`);
  }
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

/**
 * A conversa que um passo de envio deve usar, dado o canal ESCOLHIDO
 * para a automação (SPEC 065 D-5 / §5.4).
 *
 * Exportada, e não privada, porque é a resposta a uma pergunta que o
 * motor faz em quatro pontos (três passos de envio e a condição
 * `session_window`) e que precisa ser testável sem montar um
 * `ExecuteArgs` inteiro.
 *
 * Três caminhos, e a diferença entre eles é o ponto da SPEC:
 *
 *   - **com canal, conversa existe** → é ela, escopada por
 *     `channel_id`. Desde a migração 059 o índice único é
 *     `(account_id, contact_id, channel_id)`, então um contato que fala
 *     com dois números da conta tem DUAS conversas;
 *
 *   - **com canal, conversa não existe** → abre nele
 *     (`findOrCreateConversation`, que já trata a corrida do índice
 *     único). É o fim do B3: hoje um gatilho "Baseado em horário" ou
 *     "Contato criado" morre em `no conversation for contact` porque o
 *     motor não tem como saber por qual número abrir;
 *
 *   - **sem canal** → a conversa mais recente do contato. É o fim do
 *     B2: o `.maybeSingle()` anterior estourava "multiple rows" assim
 *     que o contato tinha conversa em dois números, e o motor
 *     registrava isso como `conversation lookup failed` — falha alta,
 *     motivo obscuro. A mais recente é a resposta menos surpreendente,
 *     e nunca um erro.
 *
 * **Sem conversa e sem canal, continua falhando com o mesmo motivo.**
 * Abrir no canal padrão "porque sim" é exatamente o comportamento
 * implícito que a SPEC 065 existe para eliminar — e, num contato frio,
 * significaria iniciar diálogo por um número que ninguém escolheu.
 */
export async function resolveConversationForAutomation(params: {
  accountId: string;
  contactId: string | null;
  /** `automations.channel_id` — o canal escolhido para o RECURSO. */
  resourceChannelId: string | null;
  /** Autor da automação; vira `user_id` da conversa criada (auditoria). */
  ownerUserId: string;
}): Promise<string> {
  const { accountId, contactId, resourceChannelId, ownerUserId } = params;
  if (!contactId) throw new Error('cannot resolve conversation: no contact');

  const db = supabaseAdmin();
  const base = db
    .from('conversations')
    .select('id')
    .eq('account_id', accountId)
    .eq('contact_id', contactId);

  const { data, error } = await (resourceChannelId
    ? base.eq('channel_id', resourceChannelId).limit(1)
    : base
        // `nullsFirst: false` NÃO é decoração (achado de code review):
        // `ORDER BY x DESC` no Postgres é NULLS FIRST por padrão, e uma
        // conversa recém-aberta — por transferência, por envio frio, ou
        // pela própria criação do D-5 logo abaixo — nasce com
        // `last_message_at` NULL. Sem isto, a conversa VAZIA ganharia da
        // conversa viva do contato, e a automação responderia pelo
        // número errado: exatamente a falha muda que esta SPEC existe
        // para eliminar.
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(1));

  if (error) throw new Error(`conversation lookup failed: ${error.message}`);

  const found = (data as { id: string }[] | null)?.[0]?.id;
  if (found) return found;

  // D-5: só com canal escolhido. Ver o cabeçalho.
  if (resourceChannelId) {
    return findOrCreateConversation(
      db,
      accountId,
      contactId,
      resourceChannelId,
      ownerUserId
    );
  }

  throw new Error('no conversation for contact');
}

/**
 * Adaptador para os pontos internos que já carregam um `ExecuteArgs`.
 * Prefere o id que o webhook entregou (é o da conversa que acabou de
 * receber a mensagem) e só então consulta.
 */
async function resolveConversationId(args: ExecuteArgs): Promise<string> {
  const fromCtx = args.context.conversation_id;
  if (fromCtx) return fromCtx;
  return resolveConversationForAutomation({
    accountId: args.automation.account_id,
    contactId: args.contactId,
    resourceChannelId: args.automation.channel_id ?? null,
    ownerUserId: args.automation.user_id,
  });
}

type WindowGuardOutcome =
  | { kind: 'send' }
  | { kind: 'skip'; detail: string }
  | { kind: 'fallback'; template: SendTemplateStepConfig }
  | { kind: 'fallback_channel'; channelId: string; channelName: string };

/**
 * The guard SPEC 045 §5.3 requires before any session-message send
 * (`send_message` / `send_buttons` / `send_list` — never
 * `send_template`, which is already the correct path outside the
 * window). Recomputes the window AT SEND TIME, not at the time a
 * `wait` step was enqueued — that's what fixes the
 * `follow_up_reminder` bug (§2.4): a `wait` can sit for a day, during
 * which the customer may have written again and moved the anchor.
 *
 * A DECISÃO em si vive em `window-fallback.ts` (módulo puro, testado
 * sem banco). Esta função só reúne os fatos e executa o veredito — o
 * que mantém as doze combinações de rota cobertas por teste unitário e
 * esta camada com uma responsabilidade só.
 */
async function checkWindowGuard(
  cfg: WindowGuardConfig,
  conversationId: string,
  args: ExecuteArgs
): Promise<WindowGuardOutcome> {
  const db = supabaseAdmin();
  const { data: conv } = await db
    .from('conversations')
    .select('last_customer_message_at')
    .eq('id', conversationId)
    .eq('account_id', args.automation.account_id)
    .maybeSingle();

  // PRD 047 §7.1.1: a janela é uma restrição da META. Num canal sem
  // essa regra, `resolveSessionWindow` devolve `applicable:false` e o
  // envio segue livre — sem isto, a âncora nula de uma conversa de
  // canal QRCode reprovaria TODO envio (o default de leitura é 'fail').
  //
  // `channelForConversation` devolve 'whatsapp_cloud' enquanto a 057 não
  // popular `conversations.channel_id` — comportamento idêntico ao de
  // hoje até lá.
  const { isOpen, applicable } = resolveSessionWindow(
    await channelForConversation(conversationId, args.automation.account_id),
    conv?.last_customer_message_at
      ? new Date(conv.last_customer_message_at)
      : null
  );

  const action = cfg.on_window_closed ?? 'fail';

  // As duas consultas abaixo custam caro e só importam para o desvio
  // por canal com a janela JÁ fechada — o caminho raro. Mantê-las atrás
  // desta condição preserva o custo atual do guard (uma query) para
  // todos os outros envios.
  const needsChannelFacts = !isOpen && action === 'fallback_channel';
  const [contactOptedOut, availableChannels] = needsChannelFacts
    ? await Promise.all([
        isContactOptedOut(args),
        loadFallbackChannels(args.automation.account_id),
      ])
    : [false, [] as FallbackChannel[]];

  const route = resolveWindowRoute({
    action: cfg.on_window_closed,
    windowApplicable: applicable,
    windowOpen: isOpen,
    fallbackTemplate: cfg.fallback_template,
    fallbackChannelId: cfg.fallback_channel_id,
    availableChannels,
    contactOptedOut,
  });

  switch (route.kind) {
    case 'send':
      return { kind: 'send' };
    case 'skip':
      return { kind: 'skip', detail: route.detail };
    case 'fallback_template':
      return { kind: 'fallback', template: route.template };
    case 'fallback_channel':
      return {
        kind: 'fallback_channel',
        channelId: route.channelId,
        channelName: route.channelName,
      };
    case 'fail':
      // Lançar (em vez de devolver) preserva o contrato que a SPEC 045
      // já tinha: o step vira `failed` com esta mensagem em
      // `automation_logs`, e a automação para. As mensagens de 'fail'
      // são as mesmas de antes, palavra por palavra.
      throw new Error(route.reason);
  }
}

/**
 * Tipo do canal de uma conversa (PRD 047 §7.1.1).
 *
 * Enquanto a migração 057 não popular `conversations.channel_id`, a
 * coluna não existe e a query erra — caímos em `'whatsapp_cloud'`, que
 * é a verdade de hoje: só existe canal oficial. Isso mantém o
 * comportamento atual byte a byte até a 057 rodar, e faz o roteamento
 * por canal ligar sozinho depois, sem mudança de código aqui.
 */
async function channelForConversation(
  conversationId: string,
  accountId: string
): Promise<ChannelType> {
  const { data, error } = await supabaseAdmin()
    .from('conversations')
    .select('channels(type)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle();

  if (error || !data) return 'whatsapp_cloud';

  const rel = (data as { channels?: { type?: string } | { type?: string }[] })
    .channels;
  const type = Array.isArray(rel) ? rel[0]?.type : rel?.type;

  return type === 'whatsapp_qr' ? 'whatsapp_qr' : 'whatsapp_cloud';
}

/**
 * Contato pediu para não receber contato automatizado?
 *
 * Sem contato resolvido, responde `false` — o passo falharia adiante por
 * outro motivo, e inventar um opt-out aqui esconderia a causa real.
 */
async function isContactOptedOut(args: ExecuteArgs): Promise<boolean> {
  if (!args.contactId) return false;
  const { data: contact } = await supabaseAdmin()
    .from('contacts')
    .select('opt_in_status')
    .eq('id', args.contactId)
    .eq('account_id', args.automation.account_id)
    .maybeSingle();
  return contact ? isOptedOut(contact) : false;
}

/**
 * Canais que a conta pode usar como desvio quando a janela fecha
 * (PRD 047 §10.2).
 *
 * Enquanto a migração 055 não roda, a tabela `channels` não existe e a
 * query erra — devolvemos lista vazia, e `resolveWindowRoute` recusa o
 * desvio com "not found", que é exatamente a verdade: não há canal
 * algum para desviar. Nenhum envio de hoje muda de comportamento.
 *
 * Assim que a 055 for aplicada, esta função passa a devolver dados sem
 * alteração de código. A derivação de `freeformOutsideWindow` a partir
 * do `type` migra para `capabilities()` na F1 — é o único ponto que
 * duplica a matriz, e de propósito: um import de `@/lib/channels` aqui
 * quebraria o build antes de a camada existir.
 */
async function loadFallbackChannels(
  accountId: string
): Promise<FallbackChannel[]> {
  const { data, error } = await supabaseAdmin()
    .from('channels')
    .select('id, name, type, status')
    .eq('account_id', accountId);

  if (error || !data) return [];

  return (
    data as { id: string; name: string; type: string; status: string }[]
  ).map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status as FallbackChannel['status'],
    freeformOutsideWindow: row.type === 'whatsapp_qr',
  }));
}

/**
 * `fallback_template` is the one send this guard introduces that's
 * paid AND categorized (§5.3.4) — unlike a manually-configured
 * `send_template` step, which no path in the engine checks consent
 * for today. This is the only opt-out check on the fallback path,
 * deliberately asymmetric with manual `send_template` (out of scope
 * per §4 item 2): utility/authentication templates still reach an
 * opted-out contact, same rule `excludesOptedOut` already applies to
 * broadcasts.
 */
async function fallbackTemplateAllowed(
  templateName: string,
  language: string | undefined,
  args: ExecuteArgs
): Promise<boolean> {
  if (!args.contactId) return true;
  const db = supabaseAdmin();
  const { data: contact } = await db
    .from('contacts')
    .select('opt_in_status')
    .eq('id', args.contactId)
    .eq('account_id', args.automation.account_id)
    .maybeSingle();
  if (!contact || !isOptedOut(contact)) return true;

  let query = db
    .from('message_templates')
    .select('category')
    .eq('account_id', args.automation.account_id)
    .eq('name', templateName);
  if (language) query = query.eq('language', language);
  const { data } = await query.limit(1);
  return !excludesOptedOut(data?.[0]?.category ?? null);
}

/**
 * Executa o desvio por canal (PRD 047 §10.2, SPEC 049 §6.1): a MESMA
 * mensagem, pelo canal escolhido, sem template e sem custo de Meta.
 *
 * É o ÚNICO ponto do sistema que manda mensagem por um canal diferente
 * do da conversa. Daí os quatro pontos abaixo, que a decisão de rota
 * (`window-fallback.ts`) não cobre porque não fala com o banco:
 *
 * 1. O canal é explícito, não o da conversa. Sair pelo canal da thread
 *    seria justamente o errado — é a janela DELE que fechou. `type` e
 *    `id` viajam juntos: `resolveChannelContext` recusa `whatsapp_qr`
 *    sem id (uma conta pode ter várias instâncias). Como consequência,
 *    este caminho nunca toca `whatsapp_config`.
 *
 * 2. A bolha é persistida na conversa ORIGINAL (a do canal oficial onde
 *    a janela fechou), não numa thread nova do canal de desvio: a
 *    automação foi disparada por aquela thread e o log tem de estar
 *    lá; e abrir thread sem o cliente ter escrito poluiria a lista.
 *    ⚠️ O agente vê a bolha na thread do oficial embora o cliente tenha
 *    recebido de OUTRO número — o selo de canal na bolha (F5) é o que
 *    fecha essa lacuna de leitura.
 *
 * 3. Teto de envio frio negado é `skip`, não falha (PRD §10.3: cota
 *    estourada é adiamento). `sendAndPersistOutbound` já verifica antes
 *    de entregar e registra o consumo DEPOIS — contar antes faria uma
 *    falha de rede consumir cota que nunca saiu.
 *
 * 4. Qualquer OUTRO erro é falha do passo, com motivo. Em especial
 *    `channel_unavailable`: a rota foi decidida com
 *    `channels.status === 'connected'` lido da tabela, e entre a decisão
 *    e o envio a instância pode ter caído. Canal que caiu é problema a
 *    resolver, não cota a esperar — pular em silêncio esconderia uma
 *    instância desconectada de quem precisa reconectá-la.
 */
async function sendViaFallbackChannel(
  guard: { channelId: string; channelName: string },
  text: string,
  conversationId: string,
  args: ExecuteArgs
): Promise<StepResult> {
  if (!args.contactId) throw new Error('fallback_channel needs a contact');

  try {
    const { whatsapp_message_id } = await sendAndPersistOutbound({
      db: supabaseAdmin(),
      accountId: args.automation.account_id,
      origin: 'automation',
      channel: { type: 'whatsapp_qr', id: guard.channelId },
      conversationId,
      contactId: args.contactId,
      content: { kind: 'text', text },
      persist: {
        senderType: 'bot',
        contentType: 'text',
        contentText: text,
        previewText: text,
      },
    });
    return success(
      `sent via fallback channel "${guard.channelName}" (${whatsapp_message_id})`
    );
  } catch (err) {
    if (err instanceof ColdSendLimitError) return skipped(err.message);
    // O nome do canal entra no motivo porque a thread onde este log
    // será lido é a do canal oficial: sem ele, "instance unavailable"
    // aponta para o número errado. `describeStepFailure` (D-8) garante o
    // prefixo estável `channel_unavailable:` quando o motivo É o canal
    // de desvio ter sido desativado — este `throw` embrulha o resultado
    // numa `Error` genérica, então é aqui, e não no catch externo de
    // `executeStepsFrom`, que a checagem de `instanceof
    // ChannelNotConfiguredError` precisa acontecer.
    const reason = describeStepFailure(err);
    throw new Error(`fallback channel "${guard.channelName}": ${reason}`);
  }
}

async function sendFallbackTemplate(
  template: SendTemplateStepConfig,
  conversationId: string,
  args: ExecuteArgs
): Promise<string> {
  const allowed = await fallbackTemplateAllowed(
    template.template_name,
    template.language,
    args
  );
  if (!allowed) {
    return 'opted out — template fallback suppressed';
  }
  return sendTemplateStep(template, conversationId, args);
}

async function sendTemplateStep(
  cfg: SendTemplateStepConfig,
  conversationId: string,
  args: ExecuteArgs
): Promise<string> {
  if (!args.contactId) throw new Error('send_template needs a contact');
  if (!cfg.template_name) throw new Error('send_template needs template_name');
  // Meta templates use positional {{1}}, {{2}}, … placeholders, so
  // we MUST emit params in strict numeric order. Lexicographic sort
  // of "1", "2", …, "10" yields "1", "10", "2", … which silently
  // scrambles every template with ≥10 variables.
  const params = cfg.variables
    ? Object.keys(cfg.variables)
        .sort((a, b) => {
          const na = Number(a);
          const nb = Number(b);
          const aNum = Number.isFinite(na);
          const bNum = Number.isFinite(nb);
          if (aNum && bNum) return na - nb;
          if (aNum) return -1;
          if (bNum) return 1;
          return a.localeCompare(b);
        })
        .map((k) => String(cfg.variables![k]))
    : [];
  const { whatsapp_message_id } = await engineSendTemplate({
    accountId: args.automation.account_id,
    userId: args.automation.user_id,
    conversationId,
    contactId: args.contactId,
    templateName: cfg.template_name,
    language: cfg.language,
    params,
  });
  return `template sent via Meta (${whatsapp_message_id})`;
}

export function triggerMatches(
  automation: Automation,
  ctx: AutomationContext | undefined
): boolean {
  if (automation.trigger_type === 'keyword_match') {
    const cfg = automation.trigger_config as KeywordMatchTriggerConfig;
    if (!cfg?.keywords || cfg.keywords.length === 0) return false;
    const text = (ctx?.message_text ?? '').toString();
    if (!text) return false;
    const haystack = cfg.case_sensitive ? text : text.toLowerCase();
    return cfg.keywords.some((raw) => {
      const k = cfg.case_sensitive ? raw : raw.toLowerCase();
      return cfg.match_type === 'exact' ? haystack === k : haystack.includes(k);
    });
  }

  // Match on the tapped button / list-row id (exact). Lets multi-step
  // menus be chained: automation A sends buttons, automation B fires on
  // the reply id and sends the next step.
  if (automation.trigger_type === 'interactive_reply') {
    const cfg = automation.trigger_config as InteractiveReplyTriggerConfig;
    const replyId = ctx?.interactive_reply_id;
    if (
      !replyId ||
      !Array.isArray(cfg?.reply_ids) ||
      cfg.reply_ids.length === 0
    ) {
      return false;
    }
    return cfg.reply_ids.includes(replyId);
  }

  return true;
}

async function evaluateCondition(
  cfg: ConditionStepConfig,
  args: ExecuteArgs
): Promise<boolean> {
  const db = supabaseAdmin();
  switch (cfg.subject) {
    case 'tag_presence': {
      if (!args.contactId || !cfg.operand) return false;
      // contact_tags has no account_id column (its RLS keys off the parent
      // contact), so tenant scoping here relies on the contact-ownership
      // guard in runAutomationsForTrigger.
      const { count } = await db
        .from('contact_tags')
        .select('id', { count: 'exact', head: true })
        .eq('contact_id', args.contactId)
        .eq('tag_id', cfg.operand);
      return (count ?? 0) > 0;
    }
    case 'contact_field': {
      if (!args.contactId || !cfg.operand) return false;
      // Scope to the account so the condition can't be turned into a
      // cross-tenant read oracle via the service-role client.
      const { data } = await db
        .from('contacts')
        .select(cfg.operand)
        .eq('id', args.contactId)
        .eq('account_id', args.automation.account_id)
        .maybeSingle();
      const v = (data as Record<string, unknown> | null)?.[cfg.operand];
      return v != null && String(v) === String(cfg.value ?? '');
    }
    case 'message_content': {
      const text = (args.context.message_text ?? '').toString();
      return text.toLowerCase().includes((cfg.value ?? '').toLowerCase());
    }
    case 'time_of_day': {
      // operand form "HH:mm-HH:mm" — true if now is within that window
      // (supports over-midnight ranges like "18:00-09:00").
      const [from, to] = (cfg.operand ?? '').split('-');
      if (!from || !to) return false;
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const parse = (s: string) => {
        const [h, m] = s.split(':').map(Number);
        return (h || 0) * 60 + (m || 0);
      };
      const f = parse(from);
      const t = parse(to);
      return f <= t ? mins >= f && mins < t : mins >= f || mins < t;
    }
    case 'session_window': {
      // resolveConversationId THROWS when there's no conversation, and
      // an exception here would abort the whole automation instead of
      // taking the "no" branch (engine.ts, the `break` in
      // executeStepsFrom's catch). A condition must answer yes/no,
      // never blow up: contact with no conversation → window not open
      // → false (SPEC 045 §5.4).
      if (!args.contactId) return false;
      let conversationId: string;
      try {
        conversationId = await resolveConversationId(args);
      } catch {
        return false;
      }
      const { data: conv } = await db
        .from('conversations')
        .select('last_customer_message_at')
        .eq('id', conversationId)
        .eq('account_id', args.automation.account_id)
        .maybeSingle();
      // Mesma razão do `checkWindowGuard` (PRD 047 §7.1.1): num canal
      // sem janela, "aberta" é a resposta correta — não há restrição a
      // violar. Responder "fechada" faria a automação tomar o ramo
      // errado em silêncio.
      const { isOpen, minutesRemaining } = resolveSessionWindow(
        await channelForConversation(
          conversationId,
          args.automation.account_id
        ),
        conv?.last_customer_message_at
          ? new Date(conv.last_customer_message_at)
          : null
      );
      switch (cfg.operand) {
        case 'closed':
          return !isOpen;
        case 'closing_soon':
          return isOpen && minutesRemaining <= Number(cfg.value ?? 240);
        case 'open':
        default:
          return isOpen;
      }
    }
    default:
      return false;
  }
}

function waitMs(cfg: WaitStepConfig): number {
  const unitMs =
    cfg.unit === 'days'
      ? 86_400_000
      : cfg.unit === 'hours'
        ? 3_600_000
        : 60_000;
  return Math.max(1_000, cfg.amount * unitMs);
}

function interpolate(s: string, args: ExecuteArgs): string {
  return s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const [ns, prop] = String(key).split('.');
    if (ns === 'message' && prop === 'text')
      return String(args.context.message_text ?? '');
    if (ns === 'vars' && prop) return String(args.context.vars?.[prop] ?? '');
    return '';
  });
}

async function appendResults(
  logId: string | null,
  newItems: AutomationLogStepResult[],
  status: 'success' | 'partial' | 'failed' | null,
  errorMessage: string | null
) {
  if (!logId) return;
  const db = supabaseAdmin();
  const { data: existing } = await db
    .from('automation_logs')
    .select('steps_executed, status')
    .eq('id', logId)
    .single();
  const merged = [
    ...((existing?.steps_executed as AutomationLogStepResult[] | undefined) ??
      []),
    ...newItems,
  ];
  const update: Record<string, unknown> = { steps_executed: merged };
  // Only overwrite status on the outermost scope — nested branches pass null.
  if (status !== null) {
    update.status = status;
  }
  if (errorMessage) update.error_message = errorMessage;
  await db.from('automation_logs').update(update).eq('id', logId);
}

// SPEC 075 F4 — o catálogo (§4) tem `automation.failed` para "gatilho
// falhou" (execução bem-sucedida fica de fora, de propósito). Chokepoint
// único no desfecho `failed` do escopo mais externo, mesmo espírito de
// `endRun()` em `src/lib/flows/engine.ts`.
async function recordAutomationFailedActivity(
  automation: Automation,
  logId: string | null,
  errorMessage: string | null
): Promise<void> {
  await recordActivity(supabaseAdmin(), {
    accountId: automation.account_id,
    resourceType: 'automation',
    action: 'automation.failed',
    resourceId: automation.id,
    resourceLabel: automation.name,
    actor: { kind: 'system', name: 'automation-engine' },
    source: { table: 'automation_logs', id: logId ?? automation.id },
    metadata: errorMessage ? { error: errorMessage } : undefined,
  });
}

async function finalizeLog(
  logId: string | null,
  status: 'success' | 'partial' | 'failed',
  errorMessage: string | null
) {
  if (!logId) return;
  await supabaseAdmin()
    .from('automation_logs')
    .update({ status, error_message: errorMessage })
    .eq('id', logId);
}

async function markPending(id: string, status: 'done' | 'failed') {
  await supabaseAdmin()
    .from('automation_pending_executions')
    .update({ status })
    .eq('id', id);
}
