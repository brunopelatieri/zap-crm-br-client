// ============================================================
// Serviço de automações (SPEC 090 F5, §4.6 e §5.1; inventário §1.3).
//
// Extraído das rotas internas `src/app/api/automations/**` SEM mudança de
// comportamento: o miolo do `PATCH` (cópia dos campos permitidos, canal
// normalizado e escopado, validação de ativação, reativação depois do
// gatilho da 075, troca de passos, atividade), o `POST` (modelo,
// validação, insert, passos), o `duplicate`, o `DELETE` e as leituras.
// As rotas internas e a `/api/v1` (parte B) chamam estas funções.
//
// Escrita de passos (SPEC 090 Q-12): sempre pela RPC
// `automation_steps_replace_for_account` (migração 114, só service_role),
// que grava cabeçalho e passos numa transação. Sem a 114 no banco, a
// escrita responde 503 (`src/lib/service/replace-rpc.ts`).
//
// Q-24: o `PATCH` manda à RPC o `is_active` lido e, quando validou a
// configuração (ativar, ou editar uma ativa), também o `updated_at` lido;
// uma gravação no meio dá 409 `invalid_state` com `details.reason:
// 'modified'` (reler e repetir). Ao trocar os passos, a RPC realoca as
// execuções paradas num `wait` para o mesmo `wait` da versão nova, ou as
// cancela com o motivo no log da execução; as canceladas entram em
// `metadata.waits_cancelled` da atividade `automation.updated`.
//
// Regras do padrão (`src/lib/service/types.ts`):
//   * `ctx.db` pode ser service_role (v1, e as rotas internas, que já
//     escreviam com ele): TODA consulta em `automations` filtra
//     `account_id`, inclusive UPDATE e DELETE por id. `automation_steps`
//     não tem a coluna: só é lido ou escrito DEPOIS de a automação ser
//     carregada na conta. Automação de outra conta = 404.
//   * Erro esperado = `ServiceError`. A validação de ativação sai como
//     `validation_failed` com `details.issues` e status 422 (a v1 usa; a
//     rota interna traduz para o 400 de hoje em `internal-response.ts`).
//   * `dryRun`: valida e monta o que gravaria; nada é escrito, nem
//     atividade (tudo fica dentro do `write` de `commitWrite`). As leituras
//     (canal, passos atuais, tipos de canal da conta) rodam.
//   * Item de plano e papel ficam na ROTA. Automações não têm item.
//   * `is_active` na criação e no `PATCH` continua aceito AQUI (a rota
//     interna depende disso). A recusa da P-16 é da v1, na rota.
//   * Quota: nenhum gatilho de quota cobre `automations` hoje; o insert
//     passa por `throwIfQuota` mesmo assim, para o dia em que houver.
// ============================================================

import type { PostgrestError } from '@supabase/supabase-js';

import { recordActivity } from '@/lib/activity/record';
import { keysetFilter, type Cursor } from '@/lib/api/v1/pagination';
import { loadAccountChannelTypes } from '@/lib/channels/account-channel-types';
import {
  loadScopedChannel,
  scopedChannelError,
  type ScopedChannel,
} from '@/lib/channels/scoped-channel';
import {
  commitWrite,
  auditUserIdOf,
  toActivityActor,
} from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  notFound,
  throwIfQuota,
} from '@/lib/service/errors';
import { replaceRpcError } from '@/lib/service/replace-rpc';
import {
  ServiceError,
  type ServiceCtx,
  type WriteOutcome,
} from '@/lib/service/types';
import type { Automation } from '@/types';

import {
  buildStepRows,
  loadStepsTree,
  type BuilderStepInput,
  type BuilderStepNode,
  type StepRow,
} from './steps-tree';
import { getTemplate } from './templates';
import {
  validateChannelForActivation,
  validateStepsForActivation,
  validateTriggerForActivation,
  type ValidationIssue,
} from './validate';

// ------------------------------------------------------------
// Tipos
// ------------------------------------------------------------

/** Linha de `automations` como o banco devolve (`select('*')`). */
export type AutomationRow = Automation & Record<string, unknown>;

/**
 * Corpo de criação. Os campos chegam crus do JSON (a rota interna nunca
 * validou tipo; quem quiser tipo estrito — a v1 — valida antes de chamar).
 */
export interface AutomationCreateInput {
  name?: unknown;
  description?: unknown;
  trigger_type?: unknown;
  trigger_config?: unknown;
  /** Aceito aqui (rota interna); a v1 recusa antes (P-16). */
  is_active?: unknown;
  steps?: unknown;
  /** Slug de `templates.ts`; só vale quando `steps` vem vazio. */
  template?: unknown;
  /** SPEC 065 D-4. `null`/ausente/`''` = todos os canais. */
  channel_id?: unknown;
}

/**
 * Corpo do `PATCH`. A PRESENÇA da chave importa (`'k' in patch`): ausente
 * = não mexe; `channel_id: null` = volta para todos os canais. Campos
 * fora desta lista são ignorados.
 */
export type AutomationPatch = Record<string, unknown>;

export interface AutomationCreatePreview {
  automation: Record<string, unknown>;
  steps: BuilderStepInput[];
}

export interface AutomationUpdateResult {
  id: string;
  /** Colunas de `automations` alteradas (`metadata.fields` do feed). */
  fields: string[];
  steps_replaced: boolean;
}

export interface AutomationUpdatePreview {
  id: string;
  update: Record<string, unknown>;
  steps: BuilderStepInput[] | null;
  /** Estado de `is_active` depois do PATCH. */
  will_be_active: boolean;
}

export interface AutomationDetail {
  automation: AutomationRow;
  steps: BuilderStepNode[];
}

// ------------------------------------------------------------
// Constantes e helpers
// ------------------------------------------------------------

const RESOURCE = 'Automation';

/** Campos que o `PATCH` copia do corpo. `channel_id` é tratado à parte
 *  (normalização de `''` → `null`, achado de code review da SPEC 065). */
const PATCHABLE_FIELDS = [
  'name',
  'description',
  'trigger_type',
  'trigger_config',
  'is_active',
] as const;

const DETAIL_COLUMNS =
  'id, user_id, account_id, name, is_active, trigger_type, trigger_config, channel_id, updated_at';

/** Mensagens da validação de ativação (o JSON da rota interna as usa). */
export const CREATE_ACTIVATION_MESSAGE =
  'Cannot activate automation with invalid configuration';
export const UPDATE_ACTIVATION_MESSAGE =
  'Cannot keep automation active with invalid configuration';

/**
 * Id que não é uuid faz o Postgres levantar 22P02. Para quem pergunta
 * por um id, isso é "não existe" (404), não erro do servidor.
 */
function isInvalidIdError(error: PostgrestError | null): boolean {
  return error?.code === '22P02';
}

/**
 * Corpo tem de ser objeto: com número, string ou lista, `'k' in corpo`
 * lançava TypeError (500). `is_active`, quando vem, tem de ser booleano:
 * `"true"` ia para o banco (o Postgres converte) sem passar pela
 * validação de ativação, que só olha `typeof === 'boolean'`.
 */
function assertBodyShape(
  body: unknown,
  opts: { nullActiveAllowed: boolean }
): asserts body is Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequestError('request body must be a JSON object');
  }
  if (!('is_active' in body)) return;
  const active = (body as Record<string, unknown>).is_active;
  if (typeof active === 'boolean') return;
  if (opts.nullActiveAllowed && (active === null || active === undefined)) {
    return;
  }
  throw badRequestError('is_active must be a boolean');
}

/** O canal pedido não é desta conta (400) ou a leitura falhou (503). */
function channelLookupError(reason: 'not_found' | 'read_failed'): ServiceError {
  const e = scopedChannelError(reason);
  return new ServiceError(e.body.code, e.body.error, e.status);
}

/** Canal normalizado: qualquer falsy (`''` do `<select>`) vira `null`. */
function normalizeChannelId(value: unknown): string | null {
  return (value as string | null | undefined) || null;
}

/**
 * Valida a configuração que ficará ativa. Escopada a um canal, a
 * cobertura de capacidade é a DELE (um passo de template numa instância
 * QRCode bloqueia em vez de avisar); sem escopo, a da conta inteira.
 * Avisos (`severity: 'warning'`) não bloqueiam, mas vão em `issues`.
 */
async function assertActivatable(
  ctx: ServiceCtx,
  message: string,
  args: {
    channelId: string | null;
    channel: ScopedChannel | null;
    triggerType: unknown;
    triggerConfig: unknown;
    steps: unknown;
  }
): Promise<void> {
  const accountChannelTypes = args.channel
    ? [args.channel.type]
    : await loadAccountChannelTypes(ctx.db, ctx.accountId);
  const issues: ValidationIssue[] = [
    ...validateChannelForActivation(args.channelId, args.channel),
    ...validateTriggerForActivation(
      args.triggerType as string,
      (args.triggerConfig ?? {}) as Record<string, unknown>,
      accountChannelTypes
    ),
    ...validateStepsForActivation(
      (args.steps ?? []) as {
        step_type: string;
        step_config: Record<string, unknown>;
      }[],
      accountChannelTypes
    ),
  ];
  const blockers = issues.filter((i) => i.severity !== 'warning');
  if (blockers.length > 0) {
    throw new ServiceError('validation_failed', message, 422, { issues });
  }
}

/**
 * Grava cabeçalho e passos numa transação só (SPEC 090 Q-12, migração 114):
 * a RPC trava a automação NA CONTA, aplica `patch` (presença da chave
 * conta), troca os passos se `steps` não for `null` e, quando o canal volta
 * para "todos" numa automação que deve seguir ativa, desfaz na mesma
 * transação o desligamento do gatilho da 075. Qualquer erro desfaz tudo.
 */
async function writeAutomationAtomic(
  ctx: ServiceCtx,
  automationId: string,
  args: {
    patch: Record<string, unknown> | null;
    steps: StepRow[] | null;
    /** `is_active` lido; diferente na hora de gravar → 409 (Q-24). */
    expectedActive?: boolean | null;
    /** `updated_at` lido, quando a configuração lida foi validada. */
    expectedUpdatedAt?: string | null;
  },
  where: string
): Promise<{ waitsMoved: number; waitsCancelled: number }> {
  const { data, error } = await ctx.db.rpc(
    'automation_steps_replace_for_account',
    {
      p_account: ctx.accountId,
      p_automation: automationId,
      p_steps: args.steps,
      p_patch: args.patch,
      p_expected_active: args.expectedActive ?? null,
      p_expected_updated_at: args.expectedUpdatedAt ?? null,
    }
  );
  if (error) throw replaceRpcError(error, RESOURCE, where);
  const out = (data ?? {}) as {
    waits_moved?: unknown;
    waits_cancelled?: unknown;
  };
  return {
    waitsMoved: Number(out.waits_moved) || 0,
    waitsCancelled: Number(out.waits_cancelled) || 0,
  };
}

/**
 * Desfaz o INSERT de uma automação cujos passos não entraram (criar e
 * duplicar). Melhor esforço: ela nasceu inativa, então uma sobra não roda.
 */
async function undoAutomationInsert(
  ctx: ServiceCtx,
  automationId: string
): Promise<void> {
  const { error } = await ctx.db
    .from('automations')
    .delete()
    .eq('id', automationId)
    .eq('account_id', ctx.accountId);
  if (error) {
    console.error(
      '[automations] rollback of an automation without steps failed, inactive draft left:',
      automationId,
      error.code
    );
  }
}

async function loadSteps(
  ctx: ServiceCtx,
  automationId: string
): Promise<BuilderStepNode[]> {
  try {
    return await loadStepsTree(automationId, ctx.db);
  } catch (err) {
    throw internalError('automation steps read failed', err);
  }
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

/** Todas as automações da conta, mais novas primeiro. */
export async function listAutomations(
  ctx: ServiceCtx
): Promise<AutomationRow[]> {
  const { data, error } = await ctx.db
    .from('automations')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false });
  if (error) throw internalError('automations list failed', error);
  return (data ?? []) as AutomationRow[];
}

/**
 * Página da lista para a v1: `(created_at, id)` decrescente, por cursor
 * (`src/lib/api/v1/pagination.ts`), com filtros opcionais.
 */
export async function listAutomationsPage(
  ctx: ServiceCtx,
  input: {
    limit: number;
    cursor: Cursor | null;
    isActive?: boolean | null;
    triggerType?: string | null;
  }
): Promise<{ items: AutomationRow[]; hasMore: boolean }> {
  let query = ctx.db
    .from('automations')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  if (typeof input.isActive === 'boolean') {
    query = query.eq('is_active', input.isActive);
  }
  if (input.triggerType) query = query.eq('trigger_type', input.triggerType);
  const filter = keysetFilter(input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('automations page failed', error);
  const rows = (data ?? []) as AutomationRow[];
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}

/** A automação e a árvore de passos que o builder espera. */
export async function getAutomation(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<AutomationDetail> {
  const { data, error } = await ctx.db
    .from('automations')
    .select('*')
    .eq('id', input.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) {
    if (isInvalidIdError(error)) throw notFound(RESOURCE);
    throw internalError('automation read failed', error);
  }
  if (!data) throw notFound(RESOURCE);
  const steps = await loadSteps(ctx, input.id);
  return { automation: data as AutomationRow, steps };
}

// ------------------------------------------------------------
// Criar
// ------------------------------------------------------------

export async function createAutomation(
  ctx: ServiceCtx,
  input: AutomationCreateInput
): Promise<WriteOutcome<AutomationRow, AutomationCreatePreview>> {
  assertBodyShape(input, { nullActiveAllowed: true });
  let name = input.name;
  let description = input.description;
  let triggerType = input.trigger_type;
  let triggerConfig = input.trigger_config;
  let steps = input.steps as BuilderStepInput[] | undefined;

  // Modelo só preenche quando não vieram passos — e só o que faltou.
  if (
    input.template &&
    (!steps || (steps as unknown as { length?: number }).length === 0)
  ) {
    const t = getTemplate(input.template as string);
    if (t) {
      name = name ?? t.name;
      description = description ?? t.description;
      triggerType = triggerType ?? t.trigger_type;
      triggerConfig = triggerConfig ?? t.trigger_config;
      steps = t.steps as unknown as BuilderStepInput[];
    }
  }

  if (!name || !triggerType) {
    throw badRequestError('name and trigger_type are required');
  }

  // A posse do canal é conferida SEMPRE, inclusive em rascunho: gravar o
  // canal de outra conta é vazamento de tenancy, não problema de ativação.
  const channelId = normalizeChannelId(input.channel_id);
  const lookup = await loadScopedChannel(ctx.db, ctx.accountId, channelId);
  if (!lookup.ok) throw channelLookupError(lookup.reason);

  // Rascunho (inativo) pode estar incompleto; ativo, não.
  if (input.is_active) {
    await assertActivatable(ctx, CREATE_ACTIVATION_MESSAGE, {
      channelId,
      channel: lookup.channel,
      triggerType,
      triggerConfig,
      steps,
    });
  }

  const row = {
    user_id: auditUserIdOf(ctx.actor),
    account_id: ctx.accountId,
    name,
    description: description ?? null,
    trigger_type: triggerType,
    trigger_config: triggerConfig ?? {},
    channel_id: channelId,
    is_active: !!input.is_active,
  };
  const stepList = Array.isArray(steps) ? steps : [];

  return commitWrite(ctx, { automation: row, steps: stepList }, async () => {
    // Com passos, a automação nasce INATIVA e só liga na MESMA transação
    // que grava os passos (RPC da 114): nunca fica ativa sem eles. Se os
    // passos falham, o INSERT é desfeito; se o desfazer também falhar,
    // sobra um rascunho inativo, que não roda.
    const rows = buildStepRows(stepList);
    const activateWithSteps = rows.length > 0 && row.is_active;
    const { data: inserted, error } = await ctx.db
      .from('automations')
      .insert(activateWithSteps ? { ...row, is_active: false } : row)
      .select()
      .single();
    if (error || !inserted) {
      throwIfQuota(error);
      throw internalError('automation insert failed', error);
    }
    let automation = inserted as AutomationRow;

    if (rows.length > 0) {
      try {
        await writeAutomationAtomic(
          ctx,
          automation.id,
          {
            patch: activateWithSteps ? { is_active: true } : null,
            steps: rows,
          },
          'automation steps insert failed'
        );
      } catch (err) {
        await undoAutomationInsert(ctx, automation.id);
        throw err;
      }
      if (activateWithSteps) {
        // A linha como ficou (`is_active` e `updated_at` da RPC). Releitura
        // que falha não vira erro: a escrita deu certo, e o que muda é só
        // `is_active` (o `updated_at` fica o do INSERT).
        const { data: fresh } = await ctx.db
          .from('automations')
          .select('*')
          .eq('id', automation.id)
          .eq('account_id', ctx.accountId)
          .maybeSingle();
        automation = (fresh as AutomationRow | null) ?? {
          ...automation,
          is_active: true,
        };
      }
    }

    await recordActivity(ctx.db, {
      accountId: ctx.accountId,
      resourceType: 'automation',
      action: 'automation.created',
      resourceId: automation.id as string,
      resourceLabel: name as string,
      actor: toActivityActor(ctx.actor),
      channelId,
    });

    return automation as AutomationRow;
  });
}

// ------------------------------------------------------------
// Editar (o `PATCH` inteiro)
// ------------------------------------------------------------

export async function updateAutomation(
  ctx: ServiceCtx,
  input: { id: string; patch: AutomationPatch }
): Promise<WriteOutcome<AutomationUpdateResult, AutomationUpdatePreview>> {
  const { id, patch } = input;
  assertBodyShape(patch, { nullActiveAllowed: false });

  const { data: existing, error: readErr } = await ctx.db
    .from('automations')
    .select(DETAIL_COLUMNS)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (readErr && !isInvalidIdError(readErr)) {
    throw internalError('automation read failed', readErr);
  }
  // A comparação fica mesmo com o `.eq()`: é o cinto e o suspensório de
  // quem escreve com service_role.
  if (!existing || existing.account_id !== ctx.accountId) {
    throw notFound(RESOURCE);
  }

  const update: Record<string, unknown> = {};
  for (const k of PATCHABLE_FIELDS) {
    if (k in patch) update[k] = patch[k];
  }

  // Canal efetivo depois deste PATCH: o do corpo quando veio, senão o
  // gravado. Conferido SEMPRE, e a MESMA variável normalizada vai para o
  // UPDATE (uma `''` crua no Postgres era 22P02/500).
  const existingChannelId =
    (existing.channel_id as string | null | undefined) ?? null;
  const channelInBody = 'channel_id' in patch;
  const channelId = channelInBody
    ? normalizeChannelId(patch.channel_id)
    : existingChannelId;
  const lookup = await loadScopedChannel(ctx.db, ctx.accountId, channelId);
  if (!lookup.ok) throw channelLookupError(lookup.reason);
  if (channelInBody) update.channel_id = channelId;

  // Ativar de propósito OU editar uma já ativa: valida o estado mesclado.
  const willBeActive =
    typeof update.is_active === 'boolean'
      ? update.is_active
      : (existing.is_active as boolean);
  const newSteps = Array.isArray(patch.steps)
    ? (patch.steps as BuilderStepInput[])
    : null;
  if (willBeActive) {
    await assertActivatable(ctx, UPDATE_ACTIVATION_MESSAGE, {
      channelId,
      channel: lookup.channel,
      triggerType: update.trigger_type ?? existing.trigger_type,
      triggerConfig: update.trigger_config ?? existing.trigger_config,
      steps: newSteps ?? (await loadSteps(ctx, id)),
    });
  }

  const preview: AutomationUpdatePreview = {
    id,
    update,
    steps: newSteps,
    will_be_active: !!willBeActive,
  };

  return commitWrite(ctx, preview, async () => {
    // Cabeçalho e passos numa transação só (Q-12): antes eram até quatro
    // chamadas (UPDATE, reativação, DELETE e INSERT dos passos), e uma
    // falha no meio deixava a automação, até ativa, sem passos. A RPC
    // também cuida do gatilho da 075 (canal preenchido → NULL desliga a
    // automação): se ela deve seguir ativa, religa na mesma transação.
    //
    // Q-24: a validação acima leu o estado FORA da trava. A RPC confere,
    // com a linha travada, que ele não mudou: o `is_active` sempre (uma
    // ativação no meio não pode receber passos que ninguém validou) e o
    // `updated_at` quando houve validação (uma troca de passos no meio não
    // pode ficar ativa sem ser validada).
    let waits = { waitsMoved: 0, waitsCancelled: 0 };
    if (Object.keys(update).length > 0 || newSteps) {
      waits = await writeAutomationAtomic(
        ctx,
        id,
        {
          patch: update,
          steps: newSteps ? buildStepRows(newSteps) : null,
          expectedActive: existing.is_active as boolean,
          expectedUpdatedAt: willBeActive
            ? ((existing.updated_at as string | null | undefined) ?? null)
            : null,
        },
        'automation update failed'
      );
    }
    if (waits.waitsCancelled > 0) {
      console.warn(
        '[automations] steps replaced: waiting runs cancelled (resume point removed)',
        {
          automationId: id,
          cancelled: waits.waitsCancelled,
          moved: waits.waitsMoved,
        }
      );
    }

    // `enabled`/`disabled` quando o PATCH muda `is_active` DE PROPÓSITO;
    // `updated` para qualquer outro campo ou para os passos. Podem sair
    // os dois. A reativação do gatilho não conta como `enabled`.
    const actor = toActivityActor(ctx.actor);
    const existingName = (existing.name as string | null) ?? null;
    if ('is_active' in update) {
      await recordActivity(ctx.db, {
        accountId: ctx.accountId,
        resourceType: 'automation',
        action: update.is_active ? 'automation.enabled' : 'automation.disabled',
        resourceId: id,
        resourceLabel: existingName,
        actor,
      });
    }
    const fields = Object.keys(update);
    const otherFieldsChanged = fields.some((k) => k !== 'is_active');
    if (otherFieldsChanged || newSteps) {
      await recordActivity(ctx.db, {
        accountId: ctx.accountId,
        resourceType: 'automation',
        action: 'automation.updated',
        resourceId: id,
        resourceLabel: (update.name as string | null) ?? existingName,
        actor,
        metadata:
          waits.waitsCancelled > 0
            ? { fields, waits_cancelled: waits.waitsCancelled }
            : { fields },
      });
    }

    return { id, fields, steps_replaced: newSteps !== null };
  });
}

/**
 * Ativar ou desativar (`…/activate`, `…/deactivate` da v1): um `PATCH` só
 * de `is_active`, que valida ao ativar. Já no estado pedido = nada a
 * fazer: não grava nem registra atividade (repetir a chamada é seguro).
 */
export async function setAutomationActive(
  ctx: ServiceCtx,
  input: { id: string; active: boolean }
): Promise<WriteOutcome<AutomationUpdateResult, AutomationUpdatePreview>> {
  const { data, error } = await ctx.db
    .from('automations')
    .select('id, is_active')
    .eq('id', input.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) {
    if (isInvalidIdError(error)) throw notFound(RESOURCE);
    throw internalError('automation read failed', error);
  }
  if (!data) throw notFound(RESOURCE);
  if (data.is_active === input.active) {
    const preview: AutomationUpdatePreview = {
      id: input.id,
      update: {},
      steps: null,
      will_be_active: input.active,
    };
    return commitWrite(ctx, preview, async () => ({
      id: input.id,
      fields: [],
      steps_replaced: false,
    }));
  }
  return updateAutomation(ctx, {
    id: input.id,
    patch: { is_active: input.active },
  });
}

// ------------------------------------------------------------
// Duplicar
// ------------------------------------------------------------

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

/**
 * Cópia INATIVA, "<nome> (Copy)", com os passos remapeados e o mesmo
 * `channel_id` do original (SPEC 090 Q-11: antes a cópia valia para todos
 * os canais). O canal já é da conta, porque o original foi lido filtrado.
 */
export async function duplicateAutomation(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<
  WriteOutcome<
    AutomationRow,
    { automation: Record<string, unknown>; steps: number }
  >
> {
  const { data: original, error: origErr } = await ctx.db
    .from('automations')
    .select('*')
    .eq('id', input.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (origErr) {
    if (isInvalidIdError(origErr)) throw notFound(RESOURCE);
    throw internalError('automation read failed', origErr);
  }
  if (!original) throw notFound(RESOURCE);

  // Lidos ANTES de gravar a cópia: falhar aqui não deixa cópia órfã.
  const { data: stepRows, error: stepsErr } = await ctx.db
    .from('automation_steps')
    .select('id, parent_step_id, branch, step_type, step_config, position')
    .eq('automation_id', input.id)
    .order('position', { ascending: true });
  if (stepsErr) throw internalError('automation steps read failed', stepsErr);
  const steps = (stepRows ?? []) as Record<string, unknown>[];

  const row = {
    account_id: ctx.accountId,
    user_id: auditUserIdOf(ctx.actor),
    name: `${original.name} (Copy)`,
    description: original.description,
    trigger_type: original.trigger_type,
    trigger_config: original.trigger_config,
    channel_id: original.channel_id ?? null,
    is_active: false,
  };

  return commitWrite(
    ctx,
    { automation: row, steps: steps.length },
    async () => {
      const { data: copy, error: copyErr } = await ctx.db
        .from('automations')
        .insert(row)
        .select()
        .single();
      if (copyErr || !copy) {
        throwIfQuota(copyErr);
        throw internalError('automation copy insert failed', copyErr);
      }

      if (steps.length > 0) {
        // Mapa velho→novo primeiro, para os pais resolverem num INSERT.
        const idMap = new Map<string, string>();
        for (const s of steps) idMap.set(s.id as string, newId());
        const rows: StepRow[] = steps.map((s) => ({
          id: idMap.get(s.id as string)!,
          parent_step_id: s.parent_step_id
            ? (idMap.get(s.parent_step_id as string) ?? null)
            : null,
          branch: (s.branch as StepRow['branch']) ?? null,
          step_type: s.step_type as string,
          step_config: (s.step_config as Record<string, unknown>) ?? {},
          position: s.position as number,
        }));
        // A cópia nasceu inativa; passos que não entram desfazem a cópia
        // (Q-12: antes sobrava uma cópia sem passos).
        try {
          await writeAutomationAtomic(
            ctx,
            copy.id as string,
            { patch: null, steps: rows },
            'automation steps copy failed'
          );
        } catch (err) {
          await undoAutomationInsert(ctx, copy.id as string);
          throw err;
        }
      }

      // Duplicar É criar: mesmo `action` do POST, com a origem.
      await recordActivity(ctx.db, {
        accountId: ctx.accountId,
        resourceType: 'automation',
        action: 'automation.created',
        resourceId: copy.id as string,
        resourceLabel: copy.name as string,
        actor: toActivityActor(ctx.actor),
        metadata: { duplicated_from: input.id },
      });

      return copy as AutomationRow;
    }
  );
}

// ------------------------------------------------------------
// Excluir
// ------------------------------------------------------------

/** Apaga a automação da conta (os passos vão em cascata). 404 se não há. */
export async function deleteAutomation(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<WriteOutcome<{ id: string }, { id: string; name: string | null }>> {
  // Nome ANTES do DELETE: é a única cópia que sobra para o rótulo do feed.
  const { data: existing, error: readErr } = await ctx.db
    .from('automations')
    .select('id, name')
    .eq('id', input.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (readErr) {
    if (isInvalidIdError(readErr)) throw notFound(RESOURCE);
    throw internalError('automation read failed', readErr);
  }
  if (!existing) throw notFound(RESOURCE);
  const name = (existing.name as string | null) ?? null;

  return commitWrite(ctx, { id: input.id, name }, async () => {
    const { error } = await ctx.db
      .from('automations')
      .delete()
      .eq('id', input.id)
      .eq('account_id', ctx.accountId);
    if (error) throw internalError('automation delete failed', error);

    await recordActivity(ctx.db, {
      accountId: ctx.accountId,
      resourceType: 'automation',
      action: 'automation.deleted',
      resourceId: input.id,
      resourceLabel: name,
      actor: toActivityActor(ctx.actor),
    });

    return { id: input.id };
  });
}
