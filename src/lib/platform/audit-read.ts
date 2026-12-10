/**
 * Leitura de `platform_audit_log` pela API de plataforma (SPEC 091 §5.5,
 * `GET /api/platform/v1/audit`).
 *
 * O console só lê a auditoria por conta (`getAccountAuditEvents`, lista
 * fechada de ações). Aqui a leitura é geral, paginada por
 * `(created_at, id)` e com filtros opcionais de conta e de ação.
 *
 * E-mails mascarados (decisão do controle, F4a): o que sai por aqui pode
 * ir parar no provedor do modelo de linguagem pelo MCP. `actor`
 * (`console:<email>`) e qualquer texto do `payload` com cara de e-mail
 * saem como `b***@dominio`. O resto do `payload` (motivo, plano,
 * vencimento, referência de pagamento) segue como está.
 *
 * `db` é `service_role`; o chamador já passou por `requirePlatformApiKey`.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { buildPage, decodeCursor, keysetFilter } from '@/lib/api/v1/pagination';

const EMAIL_RE =
  /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** `bruno@zap.com` → `b***@zap.com`, em qualquer ponto do texto. */
export function maskEmails(text: string): string {
  return text.replace(EMAIL_RE, '$1***@$2');
}

/** Aplica `maskEmails` a toda string de um valor JSON, em profundidade. */
export function maskEmailsDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return maskEmails(value);
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value))
    return value.map((v) => maskEmailsDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = maskEmailsDeep(v, depth + 1);
  }
  return out;
}

export interface PlatformAuditItem {
  id: string;
  actor: string;
  action: string;
  account_id: string | null;
  target_user_id: string | null;
  payload: unknown;
  created_at: string;
}

export interface ListAuditInput {
  accountId?: string;
  action?: string;
  limit: number;
  cursor?: string | null;
}

export async function listPlatformAudit(
  db: SupabaseClient,
  input: ListAuditInput
): Promise<
  | { ok: true; items: PlatformAuditItem[]; nextCursor: string | null }
  | { ok: false }
> {
  let query = db
    .from('platform_audit_log')
    .select(
      'id, actor, action, account_id, target_user_id, payload, created_at'
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);

  if (input.accountId) query = query.eq('account_id', input.accountId);
  if (input.action) query = query.eq('action', input.action);
  const filter = keysetFilter(decodeCursor(input.cursor ?? null));
  if (filter) query = query.or(filter);

  const { data, error } = await query;
  if (error) {
    console.error('[platform/audit-read] read failed:', error.message);
    return { ok: false };
  }

  const page = buildPage((data ?? []) as PlatformAuditItem[], input.limit);
  return {
    ok: true,
    items: page.items.map((row) => ({
      ...row,
      actor: maskEmails(row.actor),
      payload: maskEmailsDeep(row.payload),
    })),
    nextCursor: page.nextCursor,
  };
}
