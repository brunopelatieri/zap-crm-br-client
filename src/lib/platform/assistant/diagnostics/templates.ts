import { maskAssistantLimited } from '../mask';
import {
  DIAGNOSTIC_LIST_LIMIT,
  FREE_TEXT_MAX,
  shortName,
  type DiagnosticContext,
  type DiagnosticResult,
} from './types';

interface TemplateRow {
  name: string | null;
  status: string | null;
  category: string | null;
  language: string | null;
  rejection_reason: string | null;
  updated_at: string | null;
}

/**
 * get_templates_status: contagem por estado e por categoria e até 10
 * modelos não aprovados (nome do modelo na Meta, estado, categoria, idioma,
 * motivo de rejeição mascarado e cortado). Nunca o corpo, cabeçalho,
 * rodapé, botões ou variáveis.
 */
export async function getTemplatesStatus(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const { data, error } = await ctx.db
    .from('message_templates')
    .select('name, status, category, language, rejection_reason, updated_at')
    .eq('account_id', ctx.accountId)
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  const rows = (data ?? []) as TemplateRow[];

  const byStatus: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  for (const r of rows) {
    const s = (r.status ?? 'UNKNOWN').toUpperCase();
    byStatus[s] = (byStatus[s] ?? 0) + 1;
    const c = (r.category ?? 'UNKNOWN').toUpperCase();
    byCategory[c] = (byCategory[c] ?? 0) + 1;
  }

  const notApproved = rows
    .filter((r) => (r.status ?? '').toUpperCase() !== 'APPROVED')
    .slice(0, DIAGNOSTIC_LIST_LIMIT)
    .map((r) => ({
      name: shortName(r.name),
      status: r.status,
      category: r.category,
      language: r.language,
      rejection_reason: r.rejection_reason
        ? maskAssistantLimited(r.rejection_reason, FREE_TEXT_MAX)
        : null,
    }));

  return {
    total: rows.length,
    by_status: byStatus,
    by_category: byCategory,
    not_approved: notApproved,
  };
}
