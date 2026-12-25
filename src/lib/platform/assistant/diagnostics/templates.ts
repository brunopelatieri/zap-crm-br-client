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

/** O template aberto na tela; null = não achado. */
async function onScreen(ctx: DiagnosticContext, id: string) {
  const { data, error } = await ctx.db
    .from('message_templates')
    .select(
      'name, status, category, language, rejection_reason, submission_error, quality_score, updated_at'
    )
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as TemplateRow & {
    submission_error: string | null;
    quality_score: string | null;
  };
  return {
    ...describe(r),
    submission_error: r.submission_error
      ? maskAssistantLimited(r.submission_error, FREE_TEXT_MAX)
      : null,
    quality: r.quality_score,
  };
}

function describe(r: TemplateRow) {
  return {
    name: shortName(r.name),
    status: r.status,
    category: r.category,
    language: r.language,
    rejection_reason: r.rejection_reason
      ? maskAssistantLimited(r.rejection_reason, FREE_TEXT_MAX)
      : null,
  };
}

/**
 * get_templates_status: contagem por estado e por categoria e até 10
 * modelos não aprovados (nome do modelo na Meta, estado, categoria, idioma,
 * motivo de rejeição mascarado e cortado). Nunca o corpo, cabeçalho,
 * rodapé, botões ou variáveis. Com um template aberto na tela, `on_screen` o
 * descreve à parte.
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
    .map(describe);

  const ref = ctx.refs?.template_id;
  const open = ref ? await onScreen(ctx, ref) : undefined;

  return {
    ...(open === undefined ? {} : { on_screen: open }),
    total: rows.length,
    by_status: byStatus,
    by_category: byCategory,
    not_approved: notApproved,
  };
}
