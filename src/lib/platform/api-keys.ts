/**
 * Chaves de API de plataforma (SPEC 091 F4a, A-12 a A-14, A-19).
 *
 * Server-only, `service_role` (migração 116: tabela com RLS ligada e
 * nenhuma policy). Duas portas, e só duas:
 *
 *   - gestão (`createPlatformKey`, `listPlatformKeys`,
 *     `revokePlatformKey`): chamada SÓ pelas rotas de
 *     `/api/platform/api-keys/**`, atrás de `requirePlatformOwner()`.
 *     Uma chave nunca cria nem revoga chave (A-12);
 *   - autenticação (`requirePlatformApiKey`): toda rota de
 *     `/api/platform/v1/**` começa por aqui, antes de tocar no banco
 *     para qualquer outra coisa.
 *
 * Segredo: `zapcrm_platform_` + 32 bytes de CSPRNG em base64url. O banco
 * guarda só o SHA-256 (hex) e um prefixo de exibição (o literal + 8
 * caracteres). Mesmo raciocínio de `src/lib/api-keys/keys.ts` (sem KDF
 * lento: o segredo tem entropia cheia), com outro prefixo e outra tabela
 * de propósito: chave de conta (`wacrm_live_`) não abre rota de
 * plataforma, e chave de plataforma não abre `/api/v1` (SPEC 091 §6).
 *
 * Falha de autenticação é **404 uniforme** (sem `PLATFORM_OWNER_EMAILS`,
 * sem chave, chave de outro formato, desconhecida, revogada, de um
 * criador que deixou de ser proprietário, ou a tabela ausente): a
 * existência do console não se infere pelo código de status, como em
 * `requirePlatformOwner()` (SPEC 062 §2.4). Só uma chave VÁLIDA sem o
 * escopo ouve 403.
 *
 * Não existe escopo de exclusão (A-19, ratificada): nem aqui, nem no
 * CHECK da coluna `scopes`.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { ApiError, rateLimited } from '@/lib/api/v1/respond';
import { getClientIp } from '@/lib/contact-portal/request';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase/admin';

import {
  consoleActorTag,
  platformApiActorTag,
  writePlatformAudit,
} from './audit';
import { fail, type ConsoleResult } from './console-result';
import { isPlatformOwnerEmail, parseOwnerEmails } from './owner';

// ── Formato ──────────────────────────────────────────────────────────

/** Prefixo literal de toda chave de plataforma. Não é segredo. */
export const PLATFORM_KEY_PREFIX = 'zapcrm_platform_';

/** Caracteres do corpo aleatório que entram no prefixo de exibição. */
const DISPLAY_BODY_CHARS = 8;

/**
 * Os cinco escopos de plataforma (SPEC 091 §5.5). Os três do assistente abrem
 * `/api/platform/v1/assistant/**` (F4b): `read` lê tudo; `content` escreve o
 * que o assistente SABE (prompt, base de conhecimento, escalações); `config`
 * escreve como ele SE COMPORTA e o que ele GASTA (modelo, orçamento,
 * liga/desliga, ferramentas, teste do provedor). O escopo único
 * `platform:assistant:write` foi dividido em dois (F4B-5, migração 123).
 * NÃO existe escopo de exclusão (A-19).
 */
export const PLATFORM_SCOPES = [
  'platform:read',
  'platform:accounts:write',
  'platform:assistant:read',
  'platform:assistant:content',
  'platform:assistant:config',
] as const;

export type PlatformScope = (typeof PLATFORM_SCOPES)[number];

/**
 * Escopos que o console oferece. Os do assistente entraram com os endpoints
 * da F4b: uma chave com escopo que não abre nada só confunde quem lê a lista.
 */
export const CONSOLE_GRANTABLE_SCOPES: readonly PlatformScope[] = [
  'platform:read',
  'platform:accounts:write',
  'platform:assistant:read',
  'platform:assistant:content',
  'platform:assistant:config',
];

export function isPlatformScope(value: unknown): value is PlatformScope {
  return (
    typeof value === 'string' &&
    (PLATFORM_SCOPES as readonly string[]).includes(value)
  );
}

/** Teto de chaves ativas: o suficiente para uma instância do MCP por máquina e um script. */
export const MAX_ACTIVE_PLATFORM_KEYS = 10;

/** Nome da chave: aparado, 1 a 80 caracteres (mesmo CHECK da 116). */
export const PLATFORM_KEY_NAME_MAX = 80;

export interface GeneratedPlatformKey {
  /** Texto da chave — devolvido UMA vez ao criador, nunca persistido. */
  plaintext: string;
  /** SHA-256 hex — vai para `platform_api_keys.key_hash`. */
  hash: string;
  /** Prefixo de exibição — vai para `key_prefix` e para o ator `api:<prefixo>`. */
  prefix: string;
}

export function generatePlatformKey(): GeneratedPlatformKey {
  const body = randomBytes(32).toString('base64url');
  const plaintext = `${PLATFORM_KEY_PREFIX}${body}`;
  return {
    plaintext,
    hash: hashPlatformKey(plaintext),
    prefix: `${PLATFORM_KEY_PREFIX}${body.slice(0, DISPLAY_BODY_CHARS)}`,
  };
}

export function hashPlatformKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

/** Corpo base64url de 32 bytes = 43 caracteres. */
const PLATFORM_KEY_RE = /^zapcrm_platform_[A-Za-z0-9_-]{43}$/;

/** Formato exato: barra cedo chave de conta (`wacrm_live_…`) e lixo. */
export function looksLikePlatformKey(value: string): boolean {
  return PLATFORM_KEY_RE.test(value);
}

/** Comparação de dois SHA-256 hex em tempo constante (64 caracteres). */
export function hashesEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ── Autenticação ─────────────────────────────────────────────────────

export interface PlatformApiKeyContext {
  /** `service_role`: a chave já foi validada antes deste cliente existir. */
  db: SupabaseClient;
  keyId: string;
  keyPrefix: string;
  /** `api:<prefixo>` — o ator de toda escrita feita com esta chave (A-14). */
  actor: string;
  scopes: PlatformScope[];
  /** Usuário que criou a chave (`null` se foi excluído depois). */
  createdBy: string | null;
  /** E-mail do proprietário que criou a chave (normalizado). */
  createdByEmail: string;
}

interface PlatformKeyAuthRow {
  id: string;
  key_prefix: string;
  key_hash: string;
  scopes: string[];
  created_by: string | null;
  created_by_email: string;
  revoked_at: string | null;
}

function missingScope(wanted: readonly PlatformScope[]): ApiError {
  return new ApiError(
    'forbidden',
    wanted.length === 1
      ? `This platform API key is missing the '${wanted[0]}' scope`
      : `This platform API key needs one of these scopes: ${wanted.map((w) => `'${w}'`).join(', ')}`,
    403
  );
}

/** 404 do contrato de plataforma — o mesmo corpo para toda falha de autenticação. */
export function platformNotFound(): ApiError {
  return new ApiError('not_found', 'Not found', 404);
}

function extractBearer(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const value = header.startsWith('Bearer ')
    ? header.slice('Bearer '.length).trim()
    : header.trim();
  return value.length > 0 ? value : null;
}

/** Hash de comparação quando nenhuma linha casou: mantém o mesmo trabalho. */
const DUMMY_HASH = '0'.repeat(64);

/**
 * Autentica uma chamada a `/api/platform/v1/**` e exige `scope`. Lança
 * `ApiError` (a rota converte com `toApiErrorResponse`):
 *
 *   404 not_found    — qualquer falha de autenticação (ver o cabeçalho);
 *   429 rate_limited — orçamento do IP (`platformApiPreAuth`, antes da
 *                      consulta) ou da chave (`RATE_LIMITS.platformApi`);
 *   403 forbidden    — chave válida sem `scope`.
 *
 * Ordem: variável → formato → limite por IP (F4B-7) → busca pelo hash (comparado em tempo
 * constante) → revogada → criador ainda proprietário → limite → escopo →
 * `last_used_at` (melhor esforço, nunca derruba a chamada).
 */
export async function requirePlatformApiKey(
  request: Request,
  scope: PlatformScope | readonly PlatformScope[]
): Promise<PlatformApiKeyContext> {
  if (parseOwnerEmails(process.env.PLATFORM_OWNER_EMAILS).length === 0) {
    throw platformNotFound();
  }

  const presented = extractBearer(request);
  if (!presented || !looksLikePlatformKey(presented)) {
    throw platformNotFound();
  }

  // F4B-7: balde por IP ANTES da consulta. Só chave bem formada gasta (lixo
  // já saiu acima, sem tocar no banco). Sem IP identificável não há balde:
  // um balde "unknown" único deixaria um cliente derrubar todos os outros.
  const ip = getClientIp(request);
  if (ip !== 'unknown') {
    const ipLimit = checkRateLimit(
      `platform-api-ip:${ip}`,
      RATE_LIMITS.platformApiPreAuth
    );
    if (!ipLimit.success) throw rateLimited(ipLimit);
  }

  const hash = hashPlatformKey(presented);
  const db = supabaseAdmin();
  const { data, error } = await db
    .from('platform_api_keys')
    .select(
      'id, key_prefix, key_hash, scopes, created_by, created_by_email, revoked_at'
    )
    .eq('key_hash', hash)
    .maybeSingle();

  if (error) {
    // Tabela ausente (116 não aplicada) ou banco fora: 404 também, para
    // não abrir um código de status que diga "o console existe".
    console.error('[platform/api-keys] lookup failed:', error.message);
    throw platformNotFound();
  }

  const row = data as PlatformKeyAuthRow | null;
  // A busca já é por igualdade no índice; comparar de novo em tempo
  // constante (contra um hash fixo quando não há linha) mantém o mesmo
  // trabalho nos dois caminhos e não deixa dúvida sobre o casamento.
  const matches = hashesEqual(row?.key_hash ?? DUMMY_HASH, hash) && !!row;
  if (!matches || !row || row.revoked_at !== null) {
    throw platformNotFound();
  }

  // O criador deixou de ser proprietário (saiu de PLATFORM_OWNER_EMAILS):
  // a chave dele deixa de valer sem precisar ser revogada.
  if (!isPlatformOwnerEmail(row.created_by_email)) {
    throw platformNotFound();
  }

  const limit = checkRateLimit(
    `platform-api-key:${row.id}`,
    RATE_LIMITS.platformApi
  );
  if (!limit.success) throw rateLimited(limit);

  const scopes = row.scopes.filter(isPlatformScope);
  // Uma lista é "basta um deles" (rota que mistura grupos, como o
  // `PATCH /assistant`, e confere o resto por campo com `requireKeyScope`).
  const wanted = typeof scope === 'string' ? [scope] : scope;
  if (!wanted.some((w) => scopes.includes(w))) {
    throw missingScope(wanted);
  }

  void db
    .from('platform_api_keys')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', row.id)
    .then(({ error: touchErr }) => {
      if (touchErr) {
        console.warn(
          '[platform/api-keys] last_used_at bump failed:',
          touchErr.message
        );
      }
    });

  return {
    db,
    keyId: row.id,
    keyPrefix: row.key_prefix,
    actor: platformApiActorTag(row.key_prefix),
    scopes,
    createdBy: row.created_by,
    createdByEmail: row.created_by_email,
  };
}

// ── Gestão (só pelo console) ─────────────────────────────────────────

/** Linha como a tela a consome. Nunca inclui `key_hash`. */
export interface PlatformKeyView {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: PlatformScope[];
  createdByEmail: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
}

const VIEW_COLUMNS =
  'id, name, key_prefix, scopes, created_by_email, created_at, last_used_at, revoked_at, revoked_by';

interface PlatformKeyViewRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_by_email: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
}

function toView(row: PlatformKeyViewRow): PlatformKeyView {
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: row.scopes.filter(isPlatformScope),
    createdByEmail: row.created_by_email,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    revokedBy: row.revoked_by,
  };
}

export async function listPlatformKeys(
  db: SupabaseClient
): Promise<ConsoleResult<{ keys: PlatformKeyView[] }>> {
  const { data, error } = await db
    .from('platform_api_keys')
    .select(VIEW_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    console.error('[platform/api-keys] list failed:', error.message);
    return fail(500, 'read_failed', 'Failed to load platform API keys');
  }
  return {
    ok: true,
    data: { keys: ((data ?? []) as PlatformKeyViewRow[]).map(toView) },
  };
}

export interface CreatePlatformKeyInput {
  owner: { email: string; userId: string };
  body: { name?: unknown; scopes?: unknown } | null;
}

export interface CreatedPlatformKey {
  key: PlatformKeyView;
  /** O texto da chave: mostrado uma vez, nunca mais devolvido. */
  secret: string;
}

/** Valida o corpo de criação. Puro. */
export function validateCreateInput(
  body: CreatePlatformKeyInput['body']
):
  | { ok: true; name: string; scopes: PlatformScope[] }
  | { ok: false; code: string; error: string } {
  if (!body) {
    return { ok: false, code: 'invalid_body', error: 'Invalid request body' };
  }
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > PLATFORM_KEY_NAME_MAX) {
    return {
      ok: false,
      code: 'invalid_name',
      error: `'name' must have 1 to ${PLATFORM_KEY_NAME_MAX} characters`,
    };
  }
  if (!Array.isArray(body.scopes) || body.scopes.length === 0) {
    return {
      ok: false,
      code: 'invalid_scopes',
      error: "'scopes' must be a non-empty list",
    };
  }
  const scopes: PlatformScope[] = [];
  for (const s of body.scopes) {
    if (
      typeof s !== 'string' ||
      !(CONSOLE_GRANTABLE_SCOPES as readonly string[]).includes(s)
    ) {
      return {
        ok: false,
        code: 'invalid_scopes',
        error: `'scopes' accepts only: ${CONSOLE_GRANTABLE_SCOPES.join(', ')}`,
      };
    }
    if (!scopes.includes(s as PlatformScope)) scopes.push(s as PlatformScope);
  }
  return { ok: true, name, scopes };
}

export async function createPlatformKey(
  db: SupabaseClient,
  input: CreatePlatformKeyInput,
  generate: () => GeneratedPlatformKey = generatePlatformKey
): Promise<ConsoleResult<CreatedPlatformKey>> {
  const validated = validateCreateInput(input.body);
  if (!validated.ok) return fail(400, validated.code, validated.error);

  const { count, error: countErr } = await db
    .from('platform_api_keys')
    .select('id', { count: 'exact', head: true })
    .is('revoked_at', null);
  if (countErr) {
    console.error('[platform/api-keys] count failed:', countErr.message);
    return fail(500, 'read_failed', 'Failed to load platform API keys');
  }
  if ((count ?? 0) >= MAX_ACTIVE_PLATFORM_KEYS) {
    return fail(
      409,
      'too_many_keys',
      `At most ${MAX_ACTIVE_PLATFORM_KEYS} active platform API keys; revoke one first`
    );
  }

  const generated = generate();
  const { data, error } = await db
    .from('platform_api_keys')
    .insert({
      name: validated.name,
      key_prefix: generated.prefix,
      key_hash: generated.hash,
      scopes: validated.scopes,
      created_by: input.owner.userId,
      created_by_email: input.owner.email,
    })
    .select(VIEW_COLUMNS)
    .single();
  if (error || !data) {
    console.error('[platform/api-keys] insert failed:', error?.message);
    return fail(500, 'create_failed', 'Failed to create the platform API key');
  }

  const key = toView(data as PlatformKeyViewRow);
  await writePlatformAudit(db, {
    actor: consoleActorTag(input.owner.email),
    action: 'platform_api_key.create',
    // Nunca o segredo nem o hash: só o que a tela já mostra.
    payload: {
      keyId: key.id,
      keyPrefix: key.keyPrefix,
      name: key.name,
      scopes: key.scopes,
    },
  });

  return { ok: true, data: { key, secret: generated.plaintext } };
}

export async function revokePlatformKey(
  db: SupabaseClient,
  input: { keyId: string; ownerEmail: string }
): Promise<ConsoleResult<{ key: PlatformKeyView }>> {
  const actor = consoleActorTag(input.ownerEmail);
  const { data, error } = await db
    .from('platform_api_keys')
    .update({ revoked_at: new Date().toISOString(), revoked_by: actor })
    .eq('id', input.keyId)
    .is('revoked_at', null)
    .select(VIEW_COLUMNS)
    .maybeSingle();
  if (error) {
    console.error('[platform/api-keys] revoke failed:', error.message);
    return fail(500, 'update_failed', 'Failed to revoke the platform API key');
  }

  if (!data) {
    // Já revogada (idempotente, sem auditoria nova) ou inexistente.
    const { data: existing, error: readErr } = await db
      .from('platform_api_keys')
      .select(VIEW_COLUMNS)
      .eq('id', input.keyId)
      .maybeSingle();
    if (readErr) {
      console.error(
        '[platform/api-keys] revoke re-read failed:',
        readErr.message
      );
      return fail(500, 'read_failed', 'Failed to load the platform API key');
    }
    if (!existing)
      return fail(404, 'key_not_found', 'Platform API key not found');
    return { ok: true, data: { key: toView(existing as PlatformKeyViewRow) } };
  }

  const key = toView(data as PlatformKeyViewRow);
  await writePlatformAudit(db, {
    actor,
    action: 'platform_api_key.revoke',
    payload: { keyId: key.id, keyPrefix: key.keyPrefix, name: key.name },
  });
  return { ok: true, data: { key } };
}
