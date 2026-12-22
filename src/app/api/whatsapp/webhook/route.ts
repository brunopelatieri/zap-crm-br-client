import { NextResponse, after } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { decrypt, encrypt, isLegacyFormat } from '@/lib/whatsapp/encryption';
import { getMediaUrl, downloadMedia } from '@/lib/whatsapp/meta-api';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';
import { detectDeadNumberOnFailure } from '@/lib/contacts/whatsapp-status';
import {
  isMetaSignatureHeader,
  resolveMetaWebhookSigner,
  resolveWebhookChannelSecrets,
  signerCoversPhoneNumber,
  accountIdsForSigner,
  type MetaWebhookSigner,
} from '@/lib/whatsapp/webhook-signature';
import {
  META_WEBHOOK_MAX_BODY_BYTES,
  readTextWithLimit,
} from '@/lib/whatsapp/webhook-body';
import {
  WebhookPostGuard,
  isJsonObject,
} from '@/lib/whatsapp/webhook-post-guard';
import { proxyMediaUrl } from '@/lib/storage/media-url';
import { buildMediaPath, baseMimeType } from '@/lib/storage/upload-media';
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver';
import { relayMetaWebhook } from '@/lib/webhooks/meta-relay';
import { ingestInbound, type IngestContext } from '@/lib/channels/ingest';
import { markRevokedByContact } from '@/lib/messages/revoke-by-contact';
import { resolveDefaultChannelId } from '@/lib/channels/send';
import type { NormalizedMessage } from '@/lib/channels/types';
import {
  handleTemplateWebhookChange,
  isTemplateWebhookField,
} from '@/lib/whatsapp/template-webhook';
import { readStatus } from '@/lib/whatsapp/billing-monitor';
import { resolveNumberOwner } from '@/lib/whatsapp/number-owner';
import {
  findStatusMessages,
  findStatusRecipient,
} from '@/lib/whatsapp/status-scope';
import {
  createWebhookPaymentSignals,
  notePricingSchemaMissing,
  parseMetaTimestamp,
  pricingPatchFor,
  type WebhookPaymentSignals,
} from '@/lib/whatsapp/billing-signal';

// The `after()` callback in POST runs within this route's max duration.
// Inbound processing can fan out to per-media Meta verification calls, and
// the AI auto-reply runs its agent loop here (up to 60 s: `deadlineMs` in
// `agent-loop.ts`) on top of the ingestion, the prompt composition and the
// send. SPEC 092 D-9: 120 s leaves at least 30 s beyond the loop (a test
// pins it); only a platform that enforces it (Vercel, clamped to the plan's
// ceiling) cuts at this value — the standalone server does not. The literal
// is required: Next reads segment config statically.
export const maxDuration = 120;

// Lazy-initialized to avoid build-time crash when env vars are missing
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _adminClient: any = null;
function supabaseAdmin() {
  if (!_adminClient) {
    _adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
  }
  return _adminClient;
}

interface WhatsAppMessage {
  id: string;
  from: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type: string; caption?: string };
  video?: { id: string; mime_type: string; caption?: string };
  document?: {
    id: string;
    mime_type: string;
    filename?: string;
    caption?: string;
  };
  audio?: { id: string; mime_type: string };
  sticker?: { id: string; mime_type: string };
  location?: {
    latitude: number;
    longitude: number;
    name?: string;
    address?: string;
  };
  reaction?: { message_id: string; emoji: string };
  /**
   * SPEC 074 §9.1 — o CONTATO apagou uma mensagem DELE. Campo cru
   * conforme o texto da SPEC ("messages[].type = 'revoke' com
   * original_message_id"); `revoke.original_message_id` fica como
   * alternativa defensiva — nenhum dos dois foi medido contra um evento
   * real ainda (ver F10).
   */
  original_message_id?: string;
  revoke?: { original_message_id?: string };
  /**
   * Set when the customer taps a button or list row on an interactive
   * message we sent. `button_reply.id` / `list_reply.id` is whatever id
   * we put on the button/row when sending — the Flows engine uses this
   * to advance the per-contact run.
   */
  interactive?: {
    type: 'button_reply' | 'list_reply';
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
  };
  /**
   * Set when the customer taps a Quick Reply button on a message
   * TEMPLATE we sent. Distinct from `interactive` (which covers taps on
   * Interactive messages we composed ourselves) — Meta uses this
   * separate `button` type for template quick replies. `payload` is the
   * developer-defined value configured on the template button; `text` is
   * its display label.
   */
  button?: { text: string; payload: string };
  /** Present when the customer shares one or more contact cards. */
  contacts?: Array<{
    name?: { formatted_name?: string };
    phones?: Array<{ phone?: string }>;
  }>;
  /** Present when the customer swipe-replies to one of our messages. */
  context?: { id: string };
}

interface WhatsAppWebhookEntry {
  id: string;
  changes: Array<{
    value: {
      messaging_product: string;
      metadata: {
        display_phone_number: string;
        phone_number_id: string;
      };
      contacts?: Array<{
        profile: { name: string };
        wa_id: string;
      }>;
      messages?: WhatsAppMessage[];
      statuses?: Array<{
        id: string;
        status: string;
        timestamp: string;
        recipient_id: string;
        /**
         * Present on `status: 'failed'` events. `code` 131026 means the
         * recipient isn't a WhatsApp user (SPEC 044 §6.4) — see
         * `isInvalidWhatsappNumberError`.
         */
        errors?: Array<{
          code: number;
          title?: string;
          message?: string;
        }>;
        /**
         * SPEC 076 §10.1 — cobrança da mensagem (F-12). `billable` é o
         * que importa ao monitor: `true` em `sent`/`delivered` depois de
         * um 131042 prova que o pagamento voltou (§6.3).
         */
        pricing?: {
          billable?: boolean;
          pricing_model?: string; // ex.: "PMP"
          category?: string; // ex.: "marketing", "utility", "service"
          type?: string; // ex.: "regular", "free_customer_service"
        };
      }>;
    };
    field: string;
  }>;
}

// GET - Webhook verification
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('hub.mode');
    const challenge = searchParams.get('hub.challenge');
    const verifyToken = searchParams.get('hub.verify_token');

    if (mode !== 'subscribe' || !challenge || !verifyToken) {
      return NextResponse.json(
        { error: 'Missing verification parameters' },
        { status: 400 }
      );
    }

    // Fetch all whatsapp configs to check verify tokens
    const { data: configs, error: configError } = await supabaseAdmin()
      .from('whatsapp_config')
      .select('id, verify_token');

    if (configError || !configs) {
      console.error('Error fetching configs for verification:', configError);
      return NextResponse.json(
        { error: 'Verification failed' },
        { status: 403 }
      );
    }

    // Check if any config's verify_token matches. Also collect the
    // matching row so we can opportunistically upgrade its token to
    // GCM if it was still in the legacy CBC format.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let matchedConfig: any = null;
    for (const config of configs) {
      if (!config.verify_token) continue;
      try {
        if (decrypt(config.verify_token) === verifyToken) {
          matchedConfig = config;
          break;
        }
      } catch {
        // Malformed / wrong-key token row — skip it and keep checking.
      }
    }

    if (matchedConfig) {
      // Fire-and-forget GCM upgrade. Safe to run on every subscribe
      // since it's a no-op once the column is already GCM.
      if (isLegacyFormat(matchedConfig.verify_token)) {
        void supabaseAdmin()
          .from('whatsapp_config')
          .update({ verify_token: encrypt(verifyToken) })
          .eq('id', matchedConfig.id)
          .then(({ error }: { error: unknown }) => {
            if (error) {
              console.warn(
                '[webhook] verify_token GCM upgrade failed:',
                (error as { message?: string })?.message ?? error
              );
            }
          });
      }
      // Return challenge as plain text
      return new Response(challenge, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    return NextResponse.json(
      { error: 'Verification token mismatch' },
      { status: 403 }
    );
  } catch (error) {
    console.error('Error in webhook GET verification:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

function invalidSignature() {
  // 401 (not 200) — we want Meta's delivery dashboard to show failures
  // loudly if a misconfiguration causes signatures to stop matching,
  // rather than silently eating events.
  console.warn('[webhook] rejected request with invalid signature');
  return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
}

// POST - Receive messages
export async function POST(request: Request) {
  // Da checagem mais barata para a mais cara (achado M-1 da revisão da
  // SPEC 088): esta rota é anônima até a assinatura validar, então um POST
  // qualquer não pode custar memória, banco nem decifração. Cabeçalho que
  // não tem como validar cai aqui, sem ler o corpo.
  const signature = request.headers.get('x-hub-signature-256');
  if (!isMetaSignatureHeader(signature)) return invalidSignature();

  // Raw body, so we can HMAC-verify the exact bytes Meta signed.
  // request.json() would re-encode and break the signature. Com teto: a
  // Meta documenta até 3 MB, então nenhum POST legítimo recebe este 413.
  const rawBody = await readTextWithLimit(request, META_WEBHOOK_MAX_BODY_BYTES);
  if (rawBody === null) {
    console.warn('[webhook] rejected request over the body size limit');
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  // Um segundo número oficial pode estar sob um App da Meta diferente
  // (WABA/credenciais próprios) — cada App assina com o PRÓPRIO App
  // Secret. Sem isto, só o `META_APP_SECRET` padrão valida, e todo
  // evento do outro App cai aqui como assinatura inválida mesmo com o
  // canal "conectado" e o registro/subscrição OK na Meta (migração 073).
  //
  // `signer` diz QUAL segredo validou (revisão de segurança da SPEC 088,
  // achado 1): o `app_secret` de um canal só fala pelos números que o
  // guardam. O repetidor E o ingest (`processWebhook`) respeitam esse
  // escopo; o `META_APP_SECRET` vale para todos, como antes.
  //
  // O `META_APP_SECRET` é testado antes; os segredos dos canais só são
  // lidos e decifrados se ele não validar.
  const signer = await resolveMetaWebhookSigner(rawBody, signature, () =>
    resolveWebhookChannelSecrets(supabaseAdmin())
  );

  if (!signer) return invalidSignature();

  let body: { entry?: WhatsAppWebhookEntry[] };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  // Process AFTER the response so we ack Meta within their ~20s timeout
  // (a slow ack triggers Meta retries + duplicate inserts), while still
  // guaranteeing the work runs to completion.
  //
  // This MUST use `after()` rather than a detached `processWebhook(body)`
  // promise: on serverless platforms (we run on Vercel) the function can
  // be frozen or terminated the moment the response is sent, so a floating
  // promise's DB writes are not guaranteed to finish. That dropped a
  // non-deterministic *subset* of inbound messages — contacts/conversations
  // were created but the message insert never landed, leaving conversations
  // that show in the inbox with an empty thread, and no logs to explain it
  // (see issue #301). `after()` hands the callback to the runtime, which
  // keeps the function alive until it resolves (within the route's
  // maxDuration).
  //
  // SPEC 088 §4.4 — o repetidor do webhook da Meta roda AQUI, depois da
  // assinatura validada, em PARALELO ao ingest: destino lento ou falho não
  // atrasa nem derruba o processamento (e vice-versa). Continua dentro do
  // `after()` — nada de promessa solta (#301). `rawBody` é a string lida
  // acima, sem reserializar. `relayMetaWebhook` nunca lança;
  // o `allSettled` é a segunda trava.
  after(async () => {
    await Promise.allSettled([
      processWebhook(body, signer).catch((error) =>
        console.error('Error processing webhook:', error)
      ),
      relayMetaWebhook(supabaseAdmin(), { rawBody, body, signer }),
    ]);
  });

  return NextResponse.json({ status: 'received' }, { status: 200 });
}

/** Onde, no POST, a unidade de trabalho está (só posições, nunca conteúdo). */
interface WorkSite {
  entry: number;
  change: number;
  /** `status` / `message`, quando a unidade é menor que o `change`. */
  unit?: 'status' | 'message';
  index?: number;
  phoneNumberId?: unknown;
}

/**
 * Executa UMA unidade de trabalho (um `change`, um `status` ou uma
 * mensagem) isolada das demais do mesmo POST (achado B-6 da revisão de
 * segurança da SPEC 088). A Meta já recebeu 200 e não reenvia: uma exceção
 * que escapasse daqui apagaria, em definitivo, tudo o que vem depois no
 * mesmo POST, inclusive os eventos de OUTRO número.
 *
 * Nunca lança. O log leva só o tipo e a mensagem do erro (curta), a
 * posição e o `phone_number_id` truncado: o corpo, o token, o segredo e o
 * telefone do contato nunca entram. A quantidade de linhas por POST é a do
 * `guard` (A-1).
 */
async function isolated(
  guard: WebhookPostGuard,
  site: WorkSite,
  work: () => Promise<unknown>
) {
  try {
    await work();
  } catch (error) {
    // Erro do Supabase/PostgREST costuma ser um objeto simples
    // `{ code, message }`, não `Error`: lê os campos dos dois.
    const err =
      error !== null && typeof error === 'object'
        ? (error as { name?: unknown; message?: unknown; code?: unknown })
        : null;
    guard.failed(
      `[webhook] ${site.unit ?? 'change'} failed — the remaining events of this POST are still processed:`,
      JSON.stringify({
        entry: site.entry,
        change: site.change,
        unit: site.unit ?? 'change',
        index: site.index ?? null,
        // Valor vem do corpo (de quem assinou): limitado.
        phone_number_id:
          typeof site.phoneNumberId === 'string'
            ? site.phoneNumberId.slice(0, 64)
            : null,
        error: typeof err?.name === 'string' ? err.name : typeof error,
        ...(typeof err?.code === 'string'
          ? { code: err.code.slice(0, 32) }
          : {}),
        // Valores entre aspas (Postgres cita a entrada rejeitada) saem do
        // log: podem ser dado do contato.
        error_message: (typeof err?.message === 'string' ? err.message : '')
          .replace(/"[^"]*"|'[^']*'/g, '…')
          .slice(0, 200),
      })
    );
  }
}

async function processWebhook(
  body: { entry?: WhatsAppWebhookEntry[] },
  signer: MetaWebhookSigner
) {
  // A-1: quantos itens, quantas linhas de log e quanto event loop este
  // POST pode gastar. O corpo é de quem assinou.
  const guard = new WebhookPostGuard();
  try {
    await processEntries(body, signer, guard);
  } finally {
    guard.finish();
  }
}

async function processEntries(
  body: { entry?: WhatsAppWebhookEntry[] },
  signer: MetaWebhookSigner,
  guard: WebhookPostGuard
) {
  // Defesa de forma (B-6): o corpo é de quem assinou. `entry`/`changes`
  // que não sejam lista, ou itens nulos, só pulam o que está quebrado.
  const entries: unknown = body?.entry;
  if (entries === undefined || entries === null) return;
  if (!Array.isArray(entries)) {
    guard.warn('[webhook] body ignored — `entry` is not a list');
    return;
  }

  // Contas cujos templates este POST pode tocar (eventos de template não
  // têm `phone_number_id`). Só consultado com segredo de canal, uma vez
  // por POST e só se vier evento de template; `null` = sem restrição.
  let templateAccounts: Promise<string[] | null> | null = null;
  const getTemplateAccounts = () =>
    (templateAccounts ??= accountIdsForSigner(supabaseAdmin(), signer));

  for (let e = 0; e < entries.length; e++) {
    if (!(await guard.next())) return;
    const entry = entries[e] as WhatsAppWebhookEntry | null;
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.changes)) {
      guard.malformed(
        `[webhook] entry ${e} ignored — missing or invalid \`changes\``
      );
      continue;
    }

    for (let c = 0; c < entry.changes.length; c++) {
      if (!(await guard.next())) return;
      const change = entry.changes[c]!;
      if (!isJsonObject(change)) {
        guard.malformed(
          `[webhook] change ${c} of entry ${e} ignored — not an object`
        );
        continue;
      }
      await isolated(
        guard,
        {
          entry: e,
          change: c,
          phoneNumberId: change?.value?.metadata?.phone_number_id,
        },
        () =>
          processChange(
            entry,
            change,
            { e, c },
            signer,
            getTemplateAccounts,
            guard
          )
      );
    }
  }
}

/** Um `change` do POST. Quem chama isola a exceção (`isolated`). */
async function processChange(
  entry: WhatsAppWebhookEntry,
  change: WhatsAppWebhookEntry['changes'][number],
  pos: { e: number; c: number },
  signer: MetaWebhookSigner,
  getTemplateAccounts: () => Promise<string[] | null>,
  guard: WebhookPostGuard
) {
  // Template-lifecycle events (status / quality / components
  // updates from Meta) come in on a different change.field and
  // have a different value shape — route them through the
  // dedicated handler. Skip the messaging branches below so we
  // don't try to read message-shaped fields off a template event.
  if (isTemplateWebhookField(change.field)) {
    const accountIds = await getTemplateAccounts();
    await handleTemplateWebhookChange(
      { field: change.field, value: change.value as unknown },
      supabaseAdmin(),
      accountIds ? { accountIds } : undefined,
      guard
    );
    return;
  }

  const value = change.value;
  if (!isJsonObject(value)) {
    guard.malformed(
      `[webhook] change ${pos.c} of entry ${pos.e} ignored — no \`value\``
    );
    return;
  }

  // Revisão de segurança da SPEC 088 — o `app_secret` de um canal é
  // gravado pelo admin da conta, sem validação na Meta. Sem esta
  // guarda, o admin de A assina com o próprio segredo um `change` do
  // número de B e injeta mensagens/status no inbox de B. Fora do
  // escopo do segredo (ou sem número, com segredo de canal): ignora
  // ESTE `change` e segue com os demais; a Meta recebe 200 do mesmo
  // jeito (nada de reentrega).
  const changePhoneNumberId = value.metadata?.phone_number_id;
  if (!signerCoversPhoneNumber(signer, changePhoneNumberId)) {
    guard.warn(
      '[webhook] change ignored — phone_number_id outside the scope of the App Secret that signed this POST:',
      // Valor vem do corpo (de quem assinou): limitado, sem quebra de linha.
      JSON.stringify(String(changePhoneNumberId ?? '').slice(0, 64))
    );
    return;
  }

  // Handle status updates
  if (Array.isArray(value.statuses)) {
    await processStatuses(
      value.statuses,
      value.metadata?.phone_number_id,
      entry.id,
      pos,
      guard
    );
  }

  // Handle incoming messages
  if (!Array.isArray(value.messages) || !Array.isArray(value.contacts)) return;

  const phoneNumberId = value.metadata?.phone_number_id;

  // Antes de qualquer consulta (A-1): lista só de itens malformados não
  // toca o banco.
  const messages = await guard.wellFormed(
    value.messages as unknown[],
    isMessageItem,
    (index) => malformedItem(guard, pos, 'message', index)
  );
  if (messages.length === 0) return;

  // Find user's config by phone_number_id. `.single()` returns
  // PGRST116 for both 0 rows AND ≥2 rows — distinguish them so
  // operators see the real cause in logs. ≥2 rows shouldn't happen
  // post-migration 013 (UNIQUE constraint), but a row created
  // before the constraint, or a race, would still surface here.
  const { data: configRows, error: configError } = await supabaseAdmin()
    .from('whatsapp_config')
    .select('*')
    .eq('phone_number_id', phoneNumberId);

  if (configError) {
    guard.error(
      'Error fetching whatsapp_config for phone_number_id:',
      phoneNumberId,
      configError
    );
    return;
  }

  if (!configRows || configRows.length === 0) {
    guard.error('No config found for phone_number_id:', phoneNumberId);
    return;
  }

  if (configRows.length > 1) {
    guard.error(
      `Multiple configs (${configRows.length}) found for phone_number_id:`,
      phoneNumberId,
      '— inbound message dropped. Resolve duplicates so each number maps to a single account.',
      'Account owners:',
      configRows.map(
        (r: { account_id: string; user_id: string }) =>
          `${r.account_id} (admin ${r.user_id})`
      )
    );
    return;
  }

  const config = configRows[0];

  // `channel_id` já vive em `whatsapp_config` desde a 055; o
  // fallback só cobre uma conta que nunca passou pelo backfill.
  // Resolvido UMA vez, fora do laço de mensagens.
  const channelId: string =
    config.channel_id ??
    (await resolveDefaultChannelId(supabaseAdmin(), config.account_id));

  // SPEC 064 D-12 — número desativado não ingere.
  //
  // "Desativar" preserva canal, histórico e configuração e zera só
  // o segredo (`access_token = ''`). Sem esta guarda, o `decrypt`
  // logo abaixo estouraria com erro de criptografia, e pior: uma
  // conversa nova nasceria num canal que não pode responder. Antes
  // da 072 o caso equivalente (config apagada) caía no genérico
  // "No config found" — agora o log diz o motivo certo.
  const { data: channelRow, error: channelError } = await supabaseAdmin()
    .from('channels')
    .select('id, name, status')
    .eq('id', channelId)
    .eq('account_id', config.account_id)
    .maybeSingle();

  if (channelError) {
    guard.error(
      '[webhook] channel lookup failed for phone_number_id:',
      phoneNumberId,
      channelError
    );
    return;
  }
  if (!channelRow) {
    guard.error(
      '[webhook] inbound message dropped — channel',
      channelId,
      'no longer exists for phone_number_id:',
      phoneNumberId
    );
    return;
  }
  if (channelRow.status === 'disabled') {
    guard.warn(
      '[webhook] inbound message ignored — number is disabled:',
      `${channelRow.name} (phone_number_id ${phoneNumberId}, channel ${channelId})`
    );
    return;
  }

  // Token ilegível deste canal derruba só ESTE `change` (`isolated`): os
  // `changes` de outro número no mesmo POST seguem.
  const decryptedAccessToken = decrypt(config.access_token);

  for (const { item: message, index: i } of messages) {
    const contact = value.contacts[i] || value.contacts[0];

    await guard.breathe();
    // Uma mensagem que falha não derruba as seguintes do mesmo `change`.
    await isolated(
      guard,
      {
        entry: pos.e,
        change: pos.c,
        unit: 'message',
        index: i,
        phoneNumberId,
      },
      () =>
        processMessage(
          message,
          contact,
          // Tenancy — drives every contact / conversation lookup
          // and the engines' active-row dispatch.
          config.account_id,
          // Audit / sender-of-record — used as the user_id on row
          // inserts that need it for NOT NULL FK compliance. Always
          // the admin who saved the WhatsApp config.
          config.user_id,
          decryptedAccessToken,
          channelId,
          guard
        )
    );
  }
}

// The happy-path status ladder — pending → sent → delivered → read →
// replied. Webhook replays must never regress a recipient back down
// this ladder.
//
// `failed` is NOT on this ladder. It's a terminal side branch that is
// only valid from the early states (pending / sent) — once Meta has
// delivered or the user has read or replied, a later "failed" status
// event is a bug in Meta's pipeline or a spoof attempt and must be
// ignored.
const RECIPIENT_STATUS_LADDER = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
] as const;

function ladderLevel(s: string): number {
  const idx = (RECIPIENT_STATUS_LADDER as readonly string[]).indexOf(s);
  return idx < 0 ? -1 : idx;
}

/**
 * Can a recipient transition from `current` to `incoming`?
 *   - Along the ladder, only forward moves are allowed.
 *   - `failed` is accepted only from `pending` or `sent`; it's refused
 *     once the recipient has reached any of the success states.
 */
function isValidStatusTransition(current: string, incoming: string): boolean {
  if (incoming === 'failed') {
    return current === 'pending' || current === 'sent';
  }
  if (current === 'failed') {
    return false; // failed is terminal
  }
  const ci = ladderLevel(current);
  const ii = ladderLevel(incoming);
  if (ii < 0) return false; // unknown incoming status
  if (ci < 0) return true; // unknown current — accept anything on the ladder
  return ii > ci;
}

/** `messages.status` recusado pela CHECK da migração 001. */
const PG_CHECK_VIOLATION = '23514';

type WhatsAppStatus = NonNullable<
  WhatsAppWebhookEntry['changes'][number]['value']['statuses']
>[number];

/** Item de forma inválida numa lista do `change`: só a posição vai ao log. */
function malformedItem(
  guard: WebhookPostGuard,
  pos: { e: number; c: number },
  unit: 'status' | 'message',
  index: number
) {
  guard.malformed(
    `[webhook] ${unit} ignored — malformed:`,
    JSON.stringify({ entry: pos.e, change: pos.c, unit, index })
  );
}

function isMessageItem(item: unknown): item is WhatsAppMessage {
  return isJsonObject(item);
}

/** Um `status` sem `id` não aponta para mensagem nenhuma. */
function isStatusItem(item: unknown): item is WhatsAppStatus {
  return isJsonObject(item) && typeof item.id === 'string' && item.id !== '';
}

/**
 * Todos os `statuses` de um `change`, na conta do número (achado B-1 da
 * revisão de segurança da SPEC 088).
 *
 * O escopo do segredo só prova que quem assinou fala pelo NÚMERO; o
 * `statuses[].id` é texto livre. Por isso a conta é resolvida pela
 * `whatsapp_config`, uma vez por `change`, e todo efeito de
 * `handleStatusUpdate` fica dentro dela.
 *
 * Sem número (só passa pelo escopo com `META_APP_SECRET`): sem conta para
 * filtrar e sem sinal de pagamento, como sempre foi.
 */
async function processStatuses(
  rawStatuses: unknown[],
  phoneNumberId: string | null | undefined,
  entryWabaId: string,
  pos: { e: number; c: number },
  guard: WebhookPostGuard
) {
  // Antes de qualquer consulta (A-1): item malformado não toca o banco.
  const statuses = await guard.wellFormed(rawStatuses, isStatusItem, (index) =>
    malformedItem(guard, pos, 'status', index)
  );
  if (statuses.length === 0) return;

  let accountId: string | null = null;
  let signals: WebhookPaymentSignals | null = null;

  if (phoneNumberId !== undefined && phoneNumberId !== null) {
    const { owner, reason } = await resolveNumberOwner(
      supabaseAdmin(),
      phoneNumberId
    );
    if (!owner) {
      guard.warn(
        `[webhook] statuses ignored — no active account for the number (${reason}):`,
        JSON.stringify(String(phoneNumberId).slice(0, 64))
      );
      return;
    }
    accountId = owner.accountId;
    // SPEC 076 §10.2 — o retrato de pagamento vem de um cache de PROCESSO
    // dentro do `signals` (R-10): criar um por `change` é barato.
    signals = createWebhookPaymentSignals(supabaseAdmin(), {
      phoneNumberId,
      entryWabaId,
      owner,
      warn: (message) => guard.warn(message),
    });
  }

  let foreign = 0;
  for (const { item: status, index } of statuses) {
    await guard.breathe();
    // Um status quebrado não derruba os outros do mesmo `change` (B-6).
    await isolated(
      guard,
      {
        entry: pos.e,
        change: pos.c,
        unit: 'status',
        index,
        phoneNumberId,
      },
      async () => {
        const outcome = await handleStatusUpdate(
          status,
          accountId,
          signals,
          guard
        );
        if (outcome === 'foreign') foreign++;
      }
    );
  }
  // Um aviso por `change`: a quantidade de statuses é de quem assinou.
  if (foreign > 0) {
    guard.warn(
      `[webhook] ${foreign} status(es) ignored — message belongs to another account than the number:`,
      JSON.stringify(String(phoneNumberId).slice(0, 64))
    );
  }
}

/** `foreign`: o `wamid` é de outra conta e nenhum efeito foi disparado. */
async function handleStatusUpdate(
  status: WhatsAppStatus,
  // Conta do número do `change`; `null` sem `metadata.phone_number_id`.
  accountId: string | null,
  // SPEC 076 §10.2 — `null` sem `metadata.phone_number_id`.
  signals: WebhookPaymentSignals | null,
  guard: WebhookPostGuard
): Promise<'handled' | 'foreign'> {
  const logError = (...message: unknown[]) => guard.error(...message);

  // Meta's async "message undeliverable" callback — the only place this
  // error ever surfaces, since the send call itself already returned
  // 200. Computed once, up front, so both mirrors below (messages and
  // broadcast_recipients) persist the same reason.
  let errorMessage: string | null = null;
  if (status.status === 'failed' && status.errors && status.errors[0]) {
    const e = status.errors[0];
    errorMessage = e.message
      ? `(#${e.code}) ${e.title ?? ''}: ${e.message}`.trim()
      : `(#${e.code}) ${e.title ?? 'Message undeliverable'}`;
  }

  // 1) Mirror onto messages (legacy behavior) — Meta's status values
  //    already match the CHECK constraint on messages.status.
  //    message_id is NOT unique (migration 009 — Meta ids repeat across
  //    numbers), so this updates 0..N rows and must not assume a single
  //    row — but only rows of the number's own account (B-1). PostgREST
  //    can't filter an UPDATE by an embed, hence SELECT, then UPDATE by id.
  //
  //    SPEC 076 D-7 — `pricing` da Meta (`billable`/`category`) vai no
  //    MESMO UPDATE, sem 2ª escrita por status (todo `sent` e `delivered`
  //    cobrável traz pricing). Onde a 086 não foi aplicada (o `rs`) o
  //    PostgREST recusa a coluna inteira: nesse caso o UPDATE é REPETIDO
  //    só com o status — o espelho sent/delivered/read nunca cai junto —
  //    e o pricing fica desligado por 10 min neste processo. Sem
  //    `pricing` no evento, nada é gravado (nunca nulo por cima).
  const read = readStatus(status);
  const statusPatch = {
    status: status.status,
    ...(errorMessage ? { error_message: errorMessage } : {}),
  };
  const pricingPatch = pricingPatchFor(read);
  // Leitura que falha é repetida UMA vez, aqui (L-2): o espelho e o webhook
  // de saída usam o MESMO resultado. Reler só no fim deixava sair um
  // `message.status_updated` de um status que o CRM não gravou.
  const readMessages = () =>
    findStatusMessages(supabaseAdmin(), status.id, accountId, logError);
  let messages = await readMessages();
  if (messages.failed) messages = await readMessages();
  const messageIds = messages.own.map((m) => m.id);

  // O espelho deixou de ser gravado por falha do banco: o CRM segue no
  // status anterior, então o webhook de saída não anuncia este.
  let mirrorLost = false;
  if (messageIds.length > 0) {
    const updateMessages = (patch: Record<string, unknown>) =>
      supabaseAdmin().from('messages').update(patch).in('id', messageIds);

    let patch: Record<string, unknown> = { ...statusPatch, ...pricingPatch };
    let { error: msgErr } = await updateMessages(patch);

    if (
      msgErr &&
      Object.keys(pricingPatch).length > 0 &&
      notePricingSchemaMissing(msgErr)
    ) {
      patch = statusPatch;
      ({ error: msgErr } = await updateMessages(patch));
    }

    // Falha passageira: UMA nova tentativa (o UPDATE é idempotente). Status
    // fora do vocabulário do CRM (ex.: `played`) nunca será gravado: não se
    // repete, e o evento segue saindo como sempre.
    const outsideVocabulary = () => msgErr?.code === PG_CHECK_VIOLATION;
    if (msgErr && !outsideVocabulary()) {
      ({ error: msgErr } = await updateMessages(patch));
    }

    if (msgErr) {
      mirrorLost = !outsideVocabulary();
      guard.error('Error updating message status:', msgErr);
    }
  }

  // Webhook fan-out for this status change happens at the END of this
  // handler (after the broadcast mirror below), so a slow subscriber
  // endpoint can't delay the broadcast_recipients update.

  // 2) Mirror onto broadcast_recipients via whatsapp_message_id
  //    (added in migration 003). The aggregate trigger on
  //    broadcast_recipients re-derives the parent broadcast's
  //    sent/delivered/read/failed counts automatically.
  //    Timestamp ausente/ilegível (B-6): o status NÃO é descartado; os
  //    carimbos `sent_at`/`delivered_at`/`read_at` usam o nosso relógio,
  //    a aproximação mais próxima do instante real.
  const metaAt = parseMetaTimestamp(status.timestamp);
  if (!metaAt) {
    guard.warn(
      '[webhook] status with missing or unreadable timestamp — using the server clock'
    );
  }
  const tsIso = (metaAt ?? new Date()).toISOString();

  const recipientLookup = await findStatusRecipient(
    supabaseAdmin(),
    status.id,
    accountId,
    logError
  );
  const recipient = recipientLookup.own;

  if (
    recipient &&
    // Guard transitions — forward-only on the success ladder, and
    // `failed` only from pre-delivered states.
    isValidStatusTransition(recipient.status, status.status)
  ) {
    const update: Record<string, unknown> = { status: status.status };
    if (status.status === 'sent' && !('sent_at' in update))
      update.sent_at = tsIso;
    if (status.status === 'delivered') update.delivered_at = tsIso;
    if (status.status === 'read') update.read_at = tsIso;
    if (errorMessage) update.error_message = errorMessage;

    const { error: recUpdateErr } = await supabaseAdmin()
      .from('broadcast_recipients')
      .update(update)
      .eq('id', recipient.id);

    if (recUpdateErr) {
      guard.error('Error updating broadcast recipient status:', recUpdateErr);
    } else if (status.status === 'failed' && recipient.contactId) {
      // Auto-limpeza de números mortos (§6.4) — best-effort.
      await detectDeadNumberOnFailure(supabaseAdmin(), {
        contactId: recipient.contactId,
        errorMessage,
      });
    }
  }

  // B-1 — o `wamid` existe e é de outra conta: nada daqui para baixo.
  // `wamid` que não existe em conta NENHUMA segue: o status pode chegar
  // antes do INSERT da mensagem, ou ser de um envio feito fora do CRM pelo
  // mesmo número, e o 131042 vale para o WABA do número do mesmo jeito.
  const isOwn = messageIds.length > 0 || recipient !== null;
  if (!isOwn && (messages.foreign || recipientLookup.foreign)) {
    return 'foreign';
  }
  // Leitura que falhou (posse desconhecida) também segue (L-1): o sinal só
  // atinge o WABA do PRÓPRIO número, e a Meta não reenvia o 131042.

  // SPEC 076 §10.3 — sinal de pagamento (131042 liga; cobrável
  // `sent`/`delivered` posterior ao último erro limpa). Nunca lança — e o
  // try/catch daqui é a segunda trava: uma falha do sinal não pode
  // impedir o fan-out abaixo (§10.4).
  if (signals) {
    try {
      await signals.handleStatus(status, read);
    } catch (err) {
      guard.error('[webhook] payment signal failed:', err);
    }
  }

  // 3) Webhook fan-out for messages we store (inbox / API sends).
  //    Runs last so a slow subscriber can't delay the mirrors above.
  //    One row (message_id isn't unique) purely to resolve the
  //    conversation/channel, always of the number's own account — the
  //    same read the mirror used: a row the mirror didn't see, or failed
  //    to write, is not announced.
  const target = mirrorLost ? undefined : messages.own[0];

  if (target) {
    // SPEC 049 §5.5 — purely additive, same fields as message.received
    // / conversation.created: existing subscribers ignore what they
    // don't know about.
    await dispatchWebhookEvent(
      supabaseAdmin(),
      target.accountId,
      'message.status_updated',
      {
        whatsapp_message_id: status.id,
        conversation_id: target.conversationId,
        status: status.status,
        channel_id: target.channelId,
        channel_type: target.channelType,
      }
    );
  }
  return 'handled';
}

/**
 * Mapeia o `type` que a Meta entrega para o `content_type` do nosso
 * schema.
 *
 * A CHECK constraint de `messages.content_type` (ampliada na migração
 * 010 para aceitar 'interactive') permite: text, image, document, audio,
 * video, location, template, interactive. Tipos de entrada que não estão
 * nessa lista são mapeados para o valor permitido mais próximo, senão o
 * INSERT falha por violação de constraint.
 *
 * É tradução ESPECÍFICA DA META e por isso ficou na rota: o canal QRCode
 * entrega outro vocabulário e terá o seu próprio mapeamento.
 */
function toStoredContentType(
  metaType: string
): NormalizedMessage['contentType'] {
  const ALLOWED_CONTENT_TYPES = new Set([
    'text',
    'image',
    'document',
    'audio',
    'video',
    'location',
    'template',
    'interactive',
  ]);
  const stored = ALLOWED_CONTENT_TYPES.has(metaType)
    ? metaType
    : metaType === 'sticker'
      ? 'image' // stickers are images
      : metaType === 'button'
        ? 'interactive' // template quick-reply tap — same UI as an interactive tap
        : 'text'; // reaction, contacts, unknown → text fallback
  // `template` está na constraint mas não no vocabulário de entrada — a
  // Meta nunca entrega uma mensagem RECEBIDA com esse tipo. O cast cobre
  // essa diferença sem afrouxar o mapeamento acima.
  return stored as NormalizedMessage['contentType'];
}

async function processMessage(
  message: WhatsAppMessage,
  contact: { profile: { name: string }; wa_id: string },
  // Tenancy. Resolved from the matched whatsapp_config row; every
  // contact / conversation / message row created downstream is
  // stamped with this so any member of the account can see it.
  accountId: string,
  // Sender-of-record for inserts that need a NOT NULL user_id FK
  // (contacts, conversations). Always the admin who saved the
  // WhatsApp config; the choice is arbitrary post-017 but stable.
  configOwnerUserId: string,
  accessToken: string,
  channelId: string,
  guard: WebhookPostGuard
) {
  // Tudo o que acontece DEPOIS de uma mensagem entrar (contato,
  // conversa, janela de 24h, opt-out, flows, automações, IA, webhooks de
  // saída) mora em `lib/channels/ingest.ts` desde a F2 — ver o cabeçalho
  // de lá. O que sobrou aqui é a tradução do formato da Meta.
  const ctx: IngestContext = {
    db: supabaseAdmin(),
    accountId,
    ownerUserId: configOwnerUserId,
    channelType: 'whatsapp_cloud',
    channelId,
  };

  const senderPhone = normalizePhone(message.from);
  const contactName = contact.profile.name;

  // Instante DA META, não do nosso servidor (SPEC 045 §5.2.1) — o
  // ingest o usa tanto no `created_at` da mensagem quanto na âncora da
  // janela de sessão, e um `new Date()` aqui produziria uma âncora no
  // futuro sempre que o webhook chegasse atrasado.
  //
  // Timestamp ausente/ilegível (B-6): a mensagem NÃO é descartada (perdê-la
  // é pior que um horário aproximado) e usa o nosso relógio. Antes, uma
  // `Date` inválida lançava `RangeError` dentro do ingest, depois de o
  // contato e a conversa já existirem.
  const metaMessageAtOrNull = parseMetaTimestamp(message.timestamp);
  if (!metaMessageAtOrNull) {
    guard.warn(
      '[webhook] message with missing or unreadable timestamp — using the server clock'
    );
  }
  const metaMessageAt = metaMessageAtOrNull ?? new Date();

  // Reactions aren't messages: the ingest never inserts into `messages`,
  // never bumps unread_count and never touches last_message_text for
  // them. Short-circuiting via the event kind (instead of parsing the
  // content first) is what keeps the media-URL fetch out of this path.
  if (message.type === 'reaction') {
    await ingestInbound(ctx, {
      kind: 'reaction',
      fromPhone: senderPhone,
      pushName: contactName,
      // Vazio quando a Meta manda um evento de reação sem alvo. O
      // ingest ignora a reação nesse caso — mas só DEPOIS de contato e
      // conversa existirem, que é como esta rota sempre se comportou.
      targetProviderMessageId: message.reaction?.message_id ?? '',
      // Emoji vazio = remoção da reação (spec da Cloud API).
      emoji: message.reaction?.emoji ?? '',
      occurredAt: metaMessageAt,
    });
    return;
  }

  // SPEC 074 §9.1 — revogação: o CONTATO apagou uma mensagem DELE que já
  // tínhamos ingerido. Não é mensagem nem reação: não cria linha, não
  // mexe em `unread_count` — só localiza e marca. Fora de `ingestInbound`
  // de propósito (nenhum outro evento normalizado faz UPDATE direto em
  // `messages`; a decisão mora em `revoke-by-contact.ts`, compartilhada
  // com o webhook do canal QRCode).
  if (message.type === 'revoke') {
    const originalId =
      message.original_message_id || message.revoke?.original_message_id;
    if (!originalId) {
      guard.warn(
        '[whatsapp webhook] evento revoke sem original_message_id — ignorado'
      );
      return;
    }
    await markRevokedByContact(supabaseAdmin(), accountId, originalId);
    return;
  }

  // Parse message content based on type.
  //
  // ⚠️ Mudança de ORDEM em relação ao código anterior à F2: a
  //    verificação da mídia contra a Graph API acontecia DEPOIS de
  //    contato e conversa existirem; agora acontece antes, porque virou
  //    parte da tradução. Nada observável muda — `verifyMedia` nunca
  //    lança (falha vira `mediaUrl: null`) e o resultado só é usado no
  //    INSERT da mensagem. O custo é uma chamada à Meta desperdiçada no
  //    caso raro em que a criação do contato falha logo depois.
  const {
    contentText,
    mediaUrl,
    mediaId,
    mediaPath,
    mediaType,
    interactiveReplyId,
  } = await parseMessageContent(message, accountId, accessToken);

  // `mediaType` is intentionally unused — the schema has no media_type
  // column; the MIME type is only used to construct the proxy URL during
  // parseMessageContent. Silence the unused-var warning:
  void mediaType;

  await ingestInbound(ctx, {
    kind: 'message',
    fromPhone: senderPhone,
    pushName: contactName,
    providerMessageId: message.id,
    // A Meta nunca entrega no webhook uma mensagem que NÓS enviamos —
    // ao contrário do canal QRCode, que entrega (`SEND_MESSAGE`).
    fromMe: false,
    contentType: toStoredContentType(message.type),
    // `contentText` já é o valor final. Para `type: 'text'` ele é
    // `text.body || null`, então o antigo fallback duplo
    // (`contentText ?? message.text?.body ?? ''`) nunca podia produzir
    // valor diferente de `contentText ?? ''` — que é exatamente o que o
    // ingest faz com este campo.
    text: contentText,
    mediaUrl,
    mediaId,
    mediaPath,
    interactiveReplyId,
    occurredAt: metaMessageAt,
    // Resposta com citação. O ingest resolve o pai dentro da conversa;
    // pai ausente vira NULL e a bolha renderiza sem a citação.
    replyToProviderMessageId: message.context?.id ?? null,
    // O preview da lista de conversas sempre mostrou o tipo CRU
    // (`[sticker]`, `[contacts]`), não o normalizado (`[image]`).
    providerContentLabel: message.type,
  });
}

/**
 * Extensão de arquivo a partir do subtipo MIME (`image/jpeg` → `jpg` não
 * é coberto — usamos o subtipo cru, que já serve pra maioria e não
 * precisa de uma tabela pra manter). Só afeta o nome do objeto no bucket;
 * quem determina o tipo real servido é o `Content-Type` do upload.
 */
function extensionFromMime(mime: string | null): string {
  if (!mime) return 'bin';
  const subtype = mime.split('/')[1];
  return subtype ? subtype.replace(/^x-/, '') : 'bin';
}

/**
 * Baixa o byte da mídia recebida (via a `downloadUrl` que `getMediaUrl`
 * acabou de obter) e sobe ao bucket privado `chat-media`, no mesmo
 * padrão que o canal QRCode já usa (`storeInboundMedia` em
 * `evolution/webhook/route.ts`).
 *
 * Por quê: até aqui, `verifyMedia` só CONFIRMAVA que a mídia existia na
 * Meta no instante do webhook — o byte em si só era buscado depois,
 * quando um agente abria a conversa (rota-proxy). Na prática a Meta
 * apaga mídia recebida bem antes do que a documentação sugere (casos
 * observados em produção falhando minutos depois de confirmados), então
 * qualquer mensagem não aberta a tempo virava bolha quebrada pra
 * sempre — sem retry possível, porque o byte nunca tinha sido guardado
 * em lugar nenhum. Copiar o arquivo agora, na entrada, fecha essa janela.
 *
 * Best-effort: falha aqui não derruba o webhook. Quando retorna `null`,
 * o chamador cai de volta pro caminho antigo (proxy sob demanda) — pior
 * que ter o byte garantido, mas não pior que o comportamento anterior.
 */
async function storeInboundMedia(
  accountId: string,
  downloadUrl: string,
  accessToken: string,
  metaMimeType: string
): Promise<string | null> {
  try {
    const { buffer, contentType } = await downloadMedia({
      downloadUrl,
      accessToken,
    });
    if (buffer.length === 0) {
      console.error('[webhook] mídia recebida veio vazia — nada a guardar.');
      return null;
    }
    const mime = baseMimeType(contentType) ?? baseMimeType(metaMimeType);
    const path = buildMediaPath(accountId, `media.${extensionFromMime(mime)}`);
    const { error } = await supabaseAdmin()
      .storage.from('chat-media')
      .upload(path, buffer, {
        contentType: mime ?? undefined,
        upsert: false,
      });
    if (error) {
      console.error(
        `[webhook] upload da mídia recebida falhou (${mime ?? 'sem mimetype'}):`,
        error.message
      );
      return null;
    }
    return path;
  } catch (err) {
    console.error('[webhook] falha ao baixar/guardar a mídia recebida:', err);
    return null;
  }
}

async function parseMessageContent(
  message: WhatsAppMessage,
  accountId: string,
  accessToken: string
): Promise<{
  contentText: string | null;
  mediaUrl: string | null;
  /**
   * Id da mídia na Meta. Persistido em `messages.media_id` (migração
   * 040) porque é por ele que a rota-proxy autoriza o download: sem
   * uma coluna própria, o id só existiria embutido na string de
   * `mediaUrl` e a autorização ficaria amarrada ao formato da rota.
   * Só é preenchido quando a verificação com a Meta passou — um id
   * cuja mídia não existe não deve virar uma linha "autorizável".
   */
  mediaId: string | null;
  /**
   * Caminho no bucket `chat-media`, quando o download eager (acima) deu
   * certo. `resolveMediaRef` prioriza este campo sobre `mediaUrl` — uma
   * vez preenchido, a rota-proxy nunca mais é chamada pra essa mensagem.
   */
  mediaPath: string | null;
  mediaType: string | null;
  /**
   * For interactive button / list replies: the stable id of the tapped
   * option (whatever we put on the button when sending). Used by the
   * Flows engine to advance the per-contact run; persisted to
   * `messages.interactive_reply_id` so the inbox bubble can render the
   * tap with the right affordance. Null for everything else.
   */
  interactiveReplyId: string | null;
}> {
  // getMediaUrl signature is (mediaId, accessToken) — earlier code had
  // the args swapped, so every verification hit an invalid Meta URL and
  // fell through to the catch block, leaving mediaUrl as null. That's
  // why images showed up as empty bubbles in the inbox.
  const verifyMedia = async (
    mediaId: string
  ): Promise<{
    mediaUrl: string | null;
    mediaId: string | null;
    mediaPath: string | null;
  }> => {
    try {
      const { url, mimeType } = await getMediaUrl({ mediaId, accessToken });
      const path = await storeInboundMedia(
        accountId,
        url,
        accessToken,
        mimeType
      );
      if (path) {
        return { mediaUrl: null, mediaId, mediaPath: path };
      }
      // Download/upload eager falhou — cai pro caminho antigo (a
      // verificação acima já confirmou que a mídia existe AGORA; pode
      // não existir mais quando o proxy tentar buscá-la de novo, mas é
      // a mesma garantia que o código já dava antes desta mudança).
      return { mediaUrl: proxyMediaUrl(mediaId), mediaId, mediaPath: null };
    } catch (error) {
      console.error(
        `Failed to verify media ${mediaId} with Meta:`,
        error instanceof Error ? error.message : error
      );
      return { mediaUrl: null, mediaId: null, mediaPath: null };
    }
  };

  // Default shape — each case overrides only the fields it cares about.
  // Keeps the new `interactiveReplyId` field DRY across every return site.
  const empty = {
    contentText: null,
    mediaUrl: null,
    mediaId: null,
    mediaPath: null,
    mediaType: null,
    interactiveReplyId: null,
  };

  switch (message.type) {
    case 'text':
      return { ...empty, contentText: message.text?.body || null };

    case 'image':
      if (message.image?.id) {
        return {
          ...empty,
          contentText: message.image.caption || null,
          ...(await verifyMedia(message.image.id)),
          mediaType: message.image.mime_type,
        };
      }
      return empty;

    case 'video':
      if (message.video?.id) {
        return {
          ...empty,
          contentText: message.video.caption || null,
          ...(await verifyMedia(message.video.id)),
          mediaType: message.video.mime_type,
        };
      }
      return empty;

    case 'document':
      if (message.document?.id) {
        return {
          ...empty,
          contentText:
            message.document.caption || message.document.filename || null,
          ...(await verifyMedia(message.document.id)),
          mediaType: message.document.mime_type,
        };
      }
      return empty;

    case 'audio':
      if (message.audio?.id) {
        return {
          ...empty,
          ...(await verifyMedia(message.audio.id)),
          mediaType: message.audio.mime_type,
        };
      }
      return empty;

    case 'sticker':
      // Stickers are images under the hood. Treat them as such so the
      // MessageBubble renders the <img>. The caller maps the DB
      // content_type to 'image' for the CHECK constraint.
      if (message.sticker?.id) {
        return {
          ...empty,
          ...(await verifyMedia(message.sticker.id)),
          mediaType: message.sticker.mime_type,
        };
      }
      return empty;

    case 'location':
      if (message.location) {
        const loc = message.location;
        const locationText = [
          loc.name,
          loc.address,
          `${loc.latitude},${loc.longitude}`,
        ]
          .filter(Boolean)
          .join(' - ');
        return { ...empty, contentText: locationText };
      }
      return empty;

    case 'reaction':
      return { ...empty, contentText: message.reaction?.emoji || null };

    case 'interactive': {
      // The customer tapped a reply button or a list row on a message
      // we previously sent. Meta delivers `interactive.button_reply` for
      // 3-button messages and `interactive.list_reply` for list messages.
      // Use the human-readable title as contentText so the inbox bubble
      // renders the tap legibly ("Existing customer"), and stash the
      // stable id separately so the Flows engine can route on it.
      const reply =
        message.interactive?.button_reply ?? message.interactive?.list_reply;
      if (reply?.id) {
        return {
          ...empty,
          contentText: reply.title || reply.id,
          interactiveReplyId: reply.id,
        };
      }
      return { ...empty, contentText: '[Interactive reply]' };
    }

    case 'button':
      // Quick-reply tap on a message TEMPLATE (not an Interactive message —
      // see the `button` field comment on WhatsAppMessage). Same shape/intent
      // as interactive.button_reply, so route it through interactiveReplyId
      // too: Flows/automations that key off a tapped option's stable id work
      // the same way regardless of whether the tap came from a template or
      // an interactive send.
      if (message.button) {
        return {
          ...empty,
          contentText: message.button.text || message.button.payload || null,
          interactiveReplyId: message.button.payload || null,
        };
      }
      return { ...empty, contentText: '[Button reply]' };

    case 'contacts': {
      const names = (message.contacts ?? [])
        .map((c) => c.name?.formatted_name)
        .filter((n): n is string => !!n);
      return {
        ...empty,
        contentText: names.length
          ? `\u{1F464} ${names.join(', ')}`
          : '[Contact shared]',
      };
    }

    default:
      return {
        ...empty,
        contentText: `[Unsupported message type: ${message.type}]`,
      };
  }
}
