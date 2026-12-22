/**
 * In-memory per-key rate limiter.
 *
 * Fixed-window counter (not token bucket): every identifier gets a
 * fresh N-request budget each window. Simple, allocation-light, and
 * fine for a single-instance VPS — which is how forkers of this
 * template will usually deploy.
 *
 * Trade-off: a single Node process holds the Map, so horizontal scale
 * (multiple regions, multiple Hostinger nodes, Vercel serverless fan-
 * out) silently defeats the limit. If you scale beyond one instance,
 * swap the `check` implementation for Redis / Upstash / Cloudflare
 * Durable Objects keeping the same return shape. The call sites won't
 * change.
 *
 * Memory: entries are ~50 bytes each. With LIGHT_SWEEP below, expired
 * keys get cleared opportunistically on every ~1 000th call, so a
 * healthy instance stays in the low-MB range even with thousands of
 * distinct users. No background timer — works in serverless edge
 * runtimes that don't keep timers alive across requests.
 */

import { NextResponse } from 'next/server';

export interface RateLimitOptions {
  /** Max requests allowed in `windowMs`. */
  limit: number;
  /** Window size, milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  success: boolean;
  /** Requests still allowed in the current window. */
  remaining: number;
  /** Unix ms when the bucket refills. */
  reset: number;
  limit: number;
}

interface Entry {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Entry>();

// Opportunistic cleanup. Running a sweep on every call would be
// quadratic; running it 1-in-N lets the Map self-drain without a
// background timer.
const LIGHT_SWEEP_EVERY = 1000;
let callsSinceSweep = 0;

function sweepExpired(now: number) {
  for (const [k, v] of buckets) {
    if (v.resetAt <= now) buckets.delete(k);
  }
}

export function checkRateLimit(
  key: string,
  { limit, windowMs }: RateLimitOptions
): RateLimitResult {
  const now = Date.now();

  callsSinceSweep += 1;
  if (callsSinceSweep >= LIGHT_SWEEP_EVERY) {
    callsSinceSweep = 0;
    sweepExpired(now);
  }

  const entry = buckets.get(key);

  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      success: true,
      remaining: limit - 1,
      reset: now + windowMs,
      limit,
    };
  }

  if (entry.count >= limit) {
    return { success: false, remaining: 0, reset: entry.resetAt, limit };
  }

  entry.count += 1;
  return {
    success: true,
    remaining: limit - entry.count,
    reset: entry.resetAt,
    limit,
  };
}

/**
 * Standard 429 response with the headers clients expect (RFC 6585 +
 * draft-ietf-httpapi-ratelimit-headers). Callers just `return` this.
 */
export function rateLimitResponse(result: RateLimitResult): NextResponse {
  const retryAfterSec = Math.max(
    1,
    Math.ceil((result.reset - Date.now()) / 1000)
  );
  return NextResponse.json(
    {
      error: 'Rate limit exceeded',
      retry_after_seconds: retryAfterSec,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSec),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
        'X-RateLimit-Reset': String(Math.ceil(result.reset / 1000)),
      },
    }
  );
}

/** Preconfigured budgets, tweak here not at call sites. */
export const RATE_LIMITS = {
  /** Individual message send. 60/min per user = one per second
   *  sustained, comfortable for a live human typing. */
  send: { limit: 60, windowMs: 60_000 },
  /** Broadcast dispatch. 5/min per user — even a 1 000-recipient
   *  broadcast is one call; this caps the rate at which a single user
   *  can launch campaigns, not the messages inside one. */
  broadcast: { limit: 5, windowMs: 60_000 },
  /** Reaction add/swap/remove. More permissive than send — users
   *  fidget with reactions and a single "swap" is actually two calls
   *  (remove + add) under the hood. */
  react: { limit: 120, windowMs: 60_000 },
  /** Invitation peek (public, per-IP). 30/min lets a forwarded link
   *  retry a handful of times under flaky connectivity without
   *  enabling brute-force token enumeration. With 256-bit tokens the
   *  enumeration risk is theoretical; this is belt-and-braces. */
  invitationPeek: { limit: 30, windowMs: 60_000 },
  /** Invitation redeem (authed, per-IP+user). Tighter than peek —
   *  successful redemption mutates two profiles and an invite row, so
   *  the abuse surface is "spam join attempts." */
  invitationRedeem: { limit: 10, windowMs: 60_000 },
  /** Admin-only account / member-management actions: create/revoke
   *  invitation, rename account, change member role, remove member,
   *  transfer ownership. 30/min per user is comfortably above any
   *  realistic legitimate use (the Members tab is a clicks-only UI)
   *  while still bounding accidental abuse from a script run in a
   *  loop or a compromised admin session spamming role flips. */
  adminAction: { limit: 30, windowMs: 60_000 },
  /** Public REST API (`/api/v1/*`), keyed per API key. 120/min ≈ 2
   *  req/s sustained — comfortable for a polling integration or an
   *  automation firing on inbound events, while bounding a runaway
   *  script. Like every bucket here it's per-process; a multi-
   *  instance deploy needs the Redis swap described at the top of
   *  this file (the per-key call sites don't change). */
  publicApi: { limit: 120, windowMs: 60_000 },
  /** Configuration writes through the public API (SPEC 090 M-18), per
   *  API key, ON TOP of `publicApi`: create/edit/delete/activate of
   *  forms, automations, flows, the AI agent and its knowledge base,
   *  broadcast drafts, and `POST /agent/test`. Dry runs count too — they
   *  cost the same validation work. 20/min ≈ one every 3 s: an assistant
   *  doing one tool call per model turn (several seconds each) stays well
   *  under it, with room for a dry run + write pair, while a script in a
   *  loop is cut at 20 resources a minute instead of 120. A brake, not a
   *  guarantee: in-memory and per process like every bucket here. */
  publicApiConfig: { limit: 20, windowMs: 60_000 },
  /** Platform API (`/api/platform/v1/*`, SPEC 091 F4a), per platform
   *  key. 60/min: the caller is the owner's MCP or a script reading the
   *  console, not an integration polling events; half of `publicApi`
   *  keeps a runaway assistant loop from sweeping every account's
   *  detail in seconds. Per process, like every bucket here. */
  platformApi: { limit: 60, windowMs: 60_000 },
  /** Platform API, per client IP, BEFORE the key lookup (SPEC 091
   *  F4B-7). Each well-formed `zapcrm_platform_…` bearer costs one
   *  service_role query, valid or not; the per-key bucket above only
   *  exists after that query. 300/min = five keys' worth of the per-key
   *  budget from one address: generous for an owner's MCP plus scripts
   *  behind one NAT, tight against a loop fabricating keys. Per process,
   *  like every bucket here. */
  platformApiPreAuth: { limit: 300, windowMs: 60_000 },
  /** AI draft-reply generation, per user. 20/min is generous for an
   *  agent clicking "Draft with AI" while working a thread, and bounds
   *  spend on the account's own LLM key against an accidental
   *  hold-down / script. */
  aiDraft: { limit: 20, windowMs: 60_000 },
  /** OpenRouter model-catalog suggestions, per user. Served from a
   *  1 h server cache and fired as the admin types (debounced), so it
   *  needs far more headroom than `aiDraft`; it never calls an LLM. */
  aiModels: { limit: 120, windowMs: 60_000 },
  /** AI draft-reply generation, per account. Caps the WHOLE team's
   *  draws on the one shared BYO provider key — without this, N agents
   *  each under their per-user limit could still stampede the account's
   *  key past the provider's own rate limit. 60/min ≈ three busy agents
   *  drafting flat-out. */
  aiDraftAccount: { limit: 60, windowMs: 60_000 },
  /** Meta messaging-limit (tier) lookup, per user. The route caches the
   *  tier for 15 min in `whatsapp_config`, so a healthy client hits Meta
   *  far less often than this — the budget exists to bound a component
   *  stuck in a refresh loop, not to pace normal use. */
  messagingLimit: { limit: 20, windowMs: 60_000 },
  /** Google Sheets import, per user — shared by the broadcast audience
   *  wizard and the contacts importer (SPEC 052 D-8: one route, one
   *  budget). Each call makes the server fetch an external URL, so this
   *  is the tightest useful budget: enough to fix a wrong link and retry
   *  a few times, not enough to make the CRM a convenient request
   *  amplifier. */
  spreadsheetImport: { limit: 10, windowMs: 60_000 },
  /** Audience staging (SPEC 044 §3.3), per user. One call per "Analisar
   *  audiência" click — a few retries after a mistaken template pick is
   *  normal; a tight budget here would punish that, not abuse. */
  audienceStage: { limit: 15, windowMs: 60_000 },
  /** AI auto-reply generation, per account. The per-conversation cap
   *  (`auto_reply_max_per_conversation`) bounds one thread; this bounds
   *  the whole account across threads, so a burst of inbound from many
   *  customers at once can't run the BYO key past the provider's limit
   *  or the owner's budget. 30/min is generous for organic inbound while
   *  capping a stampede; excess inbounds simply don't get an auto-reply
   *  (they still land in the inbox for a human). */
  aiAutoReplyAccount: { limit: 30, windowMs: 60_000 },
  /** Broadcast test send (dry run, SPEC 044 §6.7), per user. Each call
   *  sends up to 5 real WhatsApp messages, so the budget is closer to
   *  `broadcast` than to `send` — enough to retest a personalization
   *  fix a few times per minute, not enough to turn the button into a
   *  cheap way to blast real numbers. */
  broadcastTestSend: { limit: 10, windowMs: 60_000 },
  /** Create an Evolution (WhatsApp QRCode) instance, per user (PRD 047
   *  / SPEC 048 §7). Each call hits the VPS AND, on success, chains a
   *  `connect` call — a second, separate round trip. 10/min is enough
   *  to retry a typo'd label a few times without letting a script
   *  script hammer instance creation past the D-1 limit checks. */
  evolutionInstanceCreate: { limit: 10, windowMs: 60_000 },
  /** Fetch an Evolution instance's QR code, per user. `GET /instance/qr`
   *  costs a FIXED ~3s on the Evolution server regardless of outcome
   *  (SPEC 048 §1.3 R7) — a tight budget here protects the VPS from a
   *  connection dialog stuck in a fast refresh loop, while still
   *  comfortably covering the UI's own ~5s auto-refresh cadence. */
  evolutionInstanceQr: { limit: 15, windowMs: 60_000 },
  /** Every other Evolution instance action — status, pairing code,
   *  edit (label/advanced-settings), disconnect/logout/reconnect,
   *  delete — per user. These are occasional admin clicks, not a
   *  polling path, so the budget mirrors `adminAction`. */
  evolutionInstanceAction: { limit: 30, windowMs: 60_000 },
  /** Apagar mensagem enviada (SPEC 074 §6), por usuário. Apagar é ação
   *  rara e deliberada — 30/min é folgado para um humano clicando e
   *  fecha a porta de um script varrendo a conversa mensagem a mensagem. */
  msgDelete: { limit: 30, windowMs: 60_000 },
  /** "Atualizar" do monitor de cobrança do WhatsApp (SPEC 076 §9.1), por
   *  usuário. Cada clique pode custar até duas chamadas à Graph e o
   *  limite de taxa da Meta é por WABA (200/h no padrão) — daí 6/min,
   *  somado ao 1 leitura forçada por WABA a cada 60 s do servidor. */
  billingRefresh: { limit: 6, windowMs: 60_000 },
  /** Rotas PÚBLICAS dos formulários (`/api/forms/public/[slug]/**`, SPEC
   *  085 §7.2), por IP — o visitante não tem sessão. `start` cria contato
   *  e resposta, então é o mais apertado depois do envio; `autosave` é um
   *  PATCH por bloco respondido (um formulário de 20 blocos preenchido
   *  rápido faz uma rajada); `upload` assina URL de Storage; `submit`
   *  dispara mapeamento, faixa e atividade. */
  formStart: { limit: 30, windowMs: 60_000 },
  formAutosave: { limit: 120, windowMs: 60_000 },
  formUpload: { limit: 20, windowMs: 60_000 },
  formSubmit: { limit: 10, windowMs: 60_000 },
  /** F7: pedir o código de confirmação do telefone (cria linha em
   *  `form_phone_proofs`) e consultar se a mensagem já chegou (polling a
   *  cada 3 s por quem espera, ~20/min). Além disto, limites no banco por
   *  telefone/formulário/conta (`PROOF_LIMITS`). */
  formPhoneProof: { limit: 10, windowMs: 60_000 },
  formPhoneProofStatus: { limit: 60, windowMs: 60_000 },
  /** URLs de upload assinadas por CONTA (todas as rotas e formulários), por
   *  hora (SPEC 085 F6, achado M-1). O arquivo pendente só entra na quota de
   *  bytes no envio; sem este teto, um visitante anônimo girando de IP
   *  gravaria até 16 MB por URL em `form-uploads` sem tocar na quota, e a
   *  varredura só recolhe depois de 24 h + 7 dias. 600/h cabe numa campanha
   *  grande (um arquivo por respondente) e limita o pior caso a ~9,6 GB/h
   *  por conta. Em memória, por processo (como os demais). */
  formUploadAccount: { limit: 600, windowMs: 3_600_000 },
  /** "Testar conexão" do repetidor do webhook da Meta (SPEC 088 §5.3), por
   *  CONTA. Cada clique faz o servidor requisitar uma URL escolhida pelo
   *  usuário (até 5 s de timeout); 6/min cobre acertar a URL e repetir, e
   *  não deixa o botão virar um amplificador de requisições. */
  metaRelayTest: { limit: 6, windowMs: 60_000 },
  /** ENTREGAS do repetidor do webhook da Meta (SPEC 088 §4.3, achado B-2),
   *  por CONTA. Sem teto, o admin da conta assina com o próprio `app_secret`
   *  POSTs ilimitados do próprio número e cada um sai do servidor para a URL
   *  que ele escolheu. 50/s é folgado de propósito (R-5: uma conta com muito
   *  tráfego legítimo, como um disparo grande, recebe rajadas de status) e
   *  ainda limita o pior caso a ~50 requisições/s por conta. Excedente é
   *  descartado sem `fetch` e NÃO conta como falha. Janela fixa, em memória,
   *  por processo (como os demais): numa janela de 1 s uma rajada na virada
   *  pode levar até 2× o teto, e N instâncias multiplicam o teto por N. */
  metaRelayDelivery: { limit: 50, windowMs: 1_000 },
} as const;

/** Test-only helper. Clears the in-memory state so unit tests don't
 *  leak buckets across files. Not wired up in production code. */
export function __resetRateLimitForTests() {
  buckets.clear();
  callsSinceSweep = 0;
}
