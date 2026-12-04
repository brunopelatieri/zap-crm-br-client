// ============================================================
// Referências de uma definição de automação (SPEC 090 F5, §4.8
// `invalid_reference`).
//
// Um passo guarda ids de OUTRAS tabelas (etiqueta, funil e etapa,
// membro, canal de desvio, campo personalizado) num JSON que nada no
// banco amarra à conta. O motor roda com service_role, e parte dele usa o
// id como veio: `add_tag` liga a etiqueta ao contato e `create_deal`
// grava o negócio no funil e na etapa do `step_config`, sem conferir de
// quem são. Pelo painel isso exige alguém da conta montando um JSON à
// mão; pela API pública, um cliente qualquer com `automations:write`.
//
// Por isso a rota v1 confere TODA referência antes de gravar: id que não
// é desta conta (ou nem é uuid) → 400 `invalid_reference`, com
// `details.references: [{ path, kind, id }]`, sem dizer se ele existe em outra
// conta. Vazio não é referência (rascunho pode estar incompleto; a
// ativação cobra o obrigatório).
//
// A rota interna NÃO chama isto (a extração da parte A não muda o
// comportamento do painel).
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { ASSIGNABLE_ACCOUNT_ROLES } from '@/lib/auth/roles';
import { internalError } from '@/lib/service/errors';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

export type ReferenceKind =
  'tag' | 'pipeline' | 'stage' | 'member' | 'channel' | 'custom_field';

export interface AutomationReference {
  kind: ReferenceKind;
  id: string;
  /** Caminho no corpo, no formato dos `issues` (`steps[1].yes.steps[0].tag_id`). */
  path: string;
  /** Só `stage`: o funil do mesmo passo (a etapa tem de ser DELE). */
  pipelineId?: string;
}

interface StepLike {
  step_type?: unknown;
  step_config?: unknown;
  branches?: { yes?: unknown; no?: unknown };
}

const CUSTOM_PREFIX = 'custom:';

/**
 * Valor de um campo de id como referência. Vazio/ausente = sem
 * referência (rascunho). Qualquer outra coisa é conferida CRUA: um id com
 * espaço em volta, ou que nem é string, cai em `invalid_reference` em vez
 * de passar sem conferência e ser gravado como veio.
 */
function refValue(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') return v.trim() === '' ? null : v;
  return JSON.stringify(v) ?? String(v);
}

/** uuid vem do Postgres em minúsculas; o corpo pode trazer maiúsculas. */
const norm = (id: string) => id.toLowerCase();

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

/**
 * Todas as referências de `trigger_config` e `steps` (o que veio no
 * corpo). O gatilho é lido pelas chaves, sem depender de `trigger_type`
 * (num PATCH ele pode não vir).
 */
export function collectAutomationReferences(input: {
  trigger_config?: unknown;
  steps?: unknown;
}): AutomationReference[] {
  const refs: AutomationReference[] = [];
  const push = (
    kind: ReferenceKind,
    value: unknown,
    path: string,
    pipelineId?: string
  ) => {
    const id = refValue(value);
    if (id)
      refs.push({ kind, id, path, ...(pipelineId ? { pipelineId } : {}) });
  };

  const trigger = asRecord(input.trigger_config);
  push('tag', trigger.tag_id, 'trigger.tag_id');
  push('tag', trigger.audience_tag_id, 'trigger.audience_tag_id');

  const walk = (steps: unknown, prefix: string) => {
    if (!Array.isArray(steps)) return;
    steps.forEach((raw, i) => {
      const step = asRecord(raw) as StepLike;
      const path = `${prefix}steps[${i}]`;
      const c = asRecord(step.step_config);
      switch (step.step_type) {
        case 'add_tag':
        case 'remove_tag':
          push('tag', c.tag_id, `${path}.tag_id`);
          break;
        case 'assign_conversation':
          push('member', c.agent_id, `${path}.agent_id`);
          break;
        case 'create_deal': {
          push('pipeline', c.pipeline_id, `${path}.pipeline_id`);
          push(
            'stage',
            c.stage_id,
            `${path}.stage_id`,
            refValue(c.pipeline_id) ?? undefined
          );
          break;
        }
        case 'update_contact_field': {
          // `field` é texto livre ("name", "custom:<id>"): só o prefixo
          // custom: vira referência, e o id depois dele é conferido cru.
          const field = typeof c.field === 'string' ? c.field : null;
          if (field?.startsWith(CUSTOM_PREFIX)) {
            push(
              'custom_field',
              field.slice(CUSTOM_PREFIX.length),
              `${path}.field`
            );
          }
          break;
        }
        case 'condition':
          if (c.subject === 'tag_presence') {
            push('tag', c.operand, `${path}.operand`);
          }
          break;
      }
      push('channel', c.fallback_channel_id, `${path}.fallback_channel_id`);
      const branches = asRecord(step.branches);
      walk(branches.yes, `${path}.yes.`);
      walk(branches.no, `${path}.no.`);
    });
  };
  walk(input.steps, '');
  return refs;
}

const unique = (ids: string[]) => [...new Set(ids)];

/** Ids de `ids` que existem em `table` na conta. */
async function idsInAccount(
  ctx: ServiceCtx,
  table: 'tags' | 'pipelines' | 'channels' | 'custom_fields',
  ids: string[]
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await ctx.db
    .from(table)
    .select('id')
    .eq('account_id', ctx.accountId)
    .in('id', ids);
  if (error)
    throw internalError(`automation reference check (${table})`, error);
  return new Set(((data ?? []) as { id: string }[]).map((r) => norm(r.id)));
}

/**
 * Lança 400 `invalid_reference` se alguma referência não for da conta.
 * Etapa vale só se for do funil do MESMO passo, e o funil for da conta.
 * Membro vale se for da conta com papel que recebe conversa.
 */
export async function assertAutomationReferences(
  ctx: ServiceCtx,
  input: { trigger_config?: unknown; steps?: unknown }
): Promise<void> {
  await assertReferencesInAccount(ctx, collectAutomationReferences(input));
}

/**
 * 400 `invalid_reference` quando algum id de `refs` não é desta conta.
 * Serve às automações e aos nós de fluxo da v1 (SPEC 090 F8).
 */
export async function assertReferencesInAccount(
  ctx: ServiceCtx,
  refs: AutomationReference[]
): Promise<void> {
  if (refs.length === 0) return;

  const ofKind = (kind: ReferenceKind) =>
    unique(
      refs.filter((r) => r.kind === kind && isUuid(r.id)).map((r) => norm(r.id))
    );

  const [tags, pipelines, channels, customFields] = await Promise.all([
    idsInAccount(ctx, 'tags', ofKind('tag')),
    idsInAccount(ctx, 'pipelines', ofKind('pipeline')),
    idsInAccount(ctx, 'channels', ofKind('channel')),
    idsInAccount(ctx, 'custom_fields', ofKind('custom_field')),
  ]);

  const stageIds = ofKind('stage');
  const stagePipeline = new Map<string, string>();
  if (stageIds.length > 0) {
    const { data, error } = await ctx.db
      .from('pipeline_stages')
      .select('id, pipeline_id')
      .in('id', stageIds);
    if (error) {
      throw internalError('automation reference check (stages)', error);
    }
    for (const r of (data ?? []) as { id: string; pipeline_id: string }[]) {
      stagePipeline.set(norm(r.id), norm(r.pipeline_id));
    }
  }

  const memberIds = ofKind('member');
  const members = new Set<string>();
  if (memberIds.length > 0) {
    const { data, error } = await ctx.db
      .from('profiles')
      .select('user_id')
      .eq('account_id', ctx.accountId)
      .in('user_id', memberIds)
      .in('account_role', [...ASSIGNABLE_ACCOUNT_ROLES]);
    if (error) {
      throw internalError('automation reference check (members)', error);
    }
    for (const r of (data ?? []) as { user_id: string }[]) {
      members.add(norm(r.user_id));
    }
  }

  const valid = (r: AutomationReference): boolean => {
    if (!isUuid(r.id)) return false;
    const id = norm(r.id);
    switch (r.kind) {
      case 'tag':
        return tags.has(id);
      case 'pipeline':
        return pipelines.has(id);
      case 'channel':
        return channels.has(id);
      case 'custom_field':
        return customFields.has(id);
      case 'member':
        return members.has(id);
      case 'stage': {
        const owner = stagePipeline.get(id);
        // A etapa precisa do funil do passo, e o funil precisa ser da
        // conta (a etapa não tem `account_id`).
        return (
          !!owner &&
          !!r.pipelineId &&
          owner === norm(r.pipelineId) &&
          pipelines.has(owner)
        );
      }
    }
  };

  const bad = refs.filter((r) => !valid(r));
  if (bad.length === 0) return;
  throw new ServiceError(
    'invalid_reference',
    bad.length === 1
      ? `${bad[0].path} does not reference a ${bad[0].kind.replace('_', ' ')} of this account`
      : `${bad.length} references are not of this account`,
    400,
    {
      references: bad.map((r) => ({ path: r.path, kind: r.kind, id: r.id })),
    }
  );
}
