// ============================================================
// Peças comuns das rotas `/api/v1/contacts/**` (SPEC 090 F2).
// ============================================================

import { isDryRun } from './dry-run';
import { badRequest } from './respond';

/**
 * Contato não tem `dry_run` (P-14). Ignorar o parâmetro deixaria o
 * cliente achar que simulou e ter gravado de verdade: `?dry_run=true`
 * é 400. `false`/`0` passam; valor inválido já é 400 em `isDryRun`.
 */
export function rejectDryRun(request: Request): void {
  if (isDryRun(request)) {
    throw badRequest("Contact endpoints do not support 'dry_run'");
  }
}

/** Corpo JSON que tem de ser objeto; senão 400. */
export async function readJsonObject(
  request: Request
): Promise<Record<string, unknown>> {
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
}
