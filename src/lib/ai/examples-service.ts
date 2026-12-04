// ============================================================
// Serviço dos exemplos do agente (ajuste, SPEC 089 F7) pela API pública
// (SPEC 090 F3, §4.2). A regra mora em `tuning/examples.ts`; aqui só o
// `ServiceCtx`, os erros estáveis e a atividade.
//
//   * Criar pela API grava CANDIDATO (M-4): nada escrito por uma chave
//     entra num prompt sem aprovação. Aprovar é `PATCH status=approved`.
//   * Todo texto passa por `maskPersonalData` (no `tuning/examples.ts`).
//   * Exemplo não tem nome: atividade sem rótulo, e texto livre nunca vai
//     para `metadata`.
// ============================================================

import { recordActivity } from '@/lib/activity/record';
import { keysetFilter, type Cursor } from '@/lib/api/v1/pagination';
import { isUuid } from '@/lib/api/uuid';
import { auditUserIdOf, toActivityActor } from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  invalidState,
  notFound,
} from '@/lib/service/errors';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import { loadEmbeddingsTarget } from './config';
import {
  createManualExample,
  deleteExample,
  mapExampleRow,
  updateExample,
} from './tuning/examples';
import {
  EXAMPLE_SOURCES,
  EXAMPLE_STATUSES,
  TuningError,
  type ExampleRow,
  type ExampleSource,
  type ExampleStatus,
} from './tuning/types';

export interface AgentExample {
  id: string;
  customer_message: string;
  ideal_response: string;
  ai_draft: string | null;
  tags: string[];
  status: ExampleStatus;
  source: ExampleSource;
  conversation_id: string | null;
  /** Aprovado e com vetor do modelo atual: pode entrar num prompt. */
  embedded: boolean;
  created_at: string;
  updated_at: string;
  reviewed_at: string | null;
}

export function serializeExample(row: ExampleRow): AgentExample {
  return {
    id: row.id,
    customer_message: row.customerMessage,
    ideal_response: row.idealResponse,
    ai_draft: row.aiDraft,
    tags: row.tags,
    status: row.status,
    source: row.source,
    conversation_id: row.conversationId,
    embedded: row.embedded,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    reviewed_at: row.reviewedAt,
  };
}

/** `TuningError` → `ServiceError` com os códigos da §4.8. */
export function fromTuningError(err: TuningError): ServiceError {
  switch (err.code) {
    case 'not_found':
      return notFound('Example');
    case 'limit_reached':
      return invalidState(err.message, { reason: 'limit_reached' });
    case 'database_error':
      return internalError('examples database error');
    default:
      return new ServiceError('bad_request', err.message, 400, {
        reason: err.code,
      });
  }
}

async function guardTuning<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof TuningError) throw fromTuningError(err);
    throw err;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

const COLUMNS =
  'id, customer_message, ideal_response, ai_draft, tags, status, source, ' +
  'conversation_id, embedding_model, created_at, updated_at, reviewed_at';

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

export function parseExampleFilters(url: URL): {
  status?: ExampleStatus;
  source?: ExampleSource;
} {
  const status = url.searchParams.get('status');
  const source = url.searchParams.get('source');
  if (status && !(EXAMPLE_STATUSES as readonly string[]).includes(status)) {
    throw badRequestError(
      `'status' must be one of: ${EXAMPLE_STATUSES.join(', ')}`
    );
  }
  if (source && !(EXAMPLE_SOURCES as readonly string[]).includes(source)) {
    throw badRequestError(
      `'source' must be one of: ${EXAMPLE_SOURCES.join(', ')}`
    );
  }
  return {
    ...(status ? { status: status as ExampleStatus } : {}),
    ...(source ? { source: source as ExampleSource } : {}),
  };
}

/** Mais novos primeiro, por cursor `(created_at, id)`. */
export async function listExamplesPage(
  ctx: ServiceCtx,
  input: {
    limit: number;
    cursor: Cursor | null;
    status?: ExampleStatus;
    source?: ExampleSource;
  }
): Promise<{ items: AgentExample[]; hasMore: boolean }> {
  let query = ctx.db
    .from('ai_examples')
    .select(COLUMNS)
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  if (input.status) query = query.eq('status', input.status);
  if (input.source) query = query.eq('source', input.source);
  const filter = keysetFilter(input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('examples list failed', error);
  const { target } = await loadEmbeddingsTarget(ctx.db, ctx.accountId);
  const rows = (data ?? []) as unknown as Parameters<typeof mapExampleRow>[0][];
  return {
    items: rows
      .slice(0, input.limit)
      .map((r) => serializeExample(mapExampleRow(r, target))),
    hasMore: rows.length > input.limit,
  };
}

// ------------------------------------------------------------
// Escrita
// ------------------------------------------------------------

export interface ExampleCreateInput {
  customer_message: string;
  ideal_response: string;
  tags?: string[];
}

function parseTags(v: unknown, at: string): string[] {
  if (!Array.isArray(v) || v.some((t) => typeof t !== 'string')) {
    throw badRequestError(`'${at}' must be an array of strings`);
  }
  return v as string[];
}

export function parseExampleCreate(body: unknown): ExampleCreateInput {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key === 'status') {
      throw badRequestError(
        "'status' is not accepted: examples are created as candidates; approve with PATCH /api/v1/agent/examples/{id}"
      );
    }
    if (!['customer_message', 'ideal_response', 'tags'].includes(key)) {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  if (typeof body.customer_message !== 'string') {
    throw badRequestError("'customer_message' must be a string");
  }
  if (typeof body.ideal_response !== 'string') {
    throw badRequestError("'ideal_response' must be a string");
  }
  return {
    customer_message: body.customer_message,
    ideal_response: body.ideal_response,
    ...(body.tags !== undefined ? { tags: parseTags(body.tags, 'tags') } : {}),
  };
}

/** Grava como candidato (M-4). Devolve o exemplo como ficou (mascarado). */
export async function createExample(
  ctx: ServiceCtx,
  input: ExampleCreateInput
): Promise<AgentExample> {
  const row = await guardTuning(() =>
    createManualExample(
      ctx.db,
      {
        accountId: ctx.accountId,
        userId: auditUserIdOf(ctx.actor),
        embeddingsTarget: null,
      },
      {
        customerMessage: input.customer_message,
        idealResponse: input.ideal_response,
        tags: input.tags,
      },
      { status: 'candidate' }
    )
  );
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.example_created',
    resourceType: 'ai',
    resourceId: row.id,
    actor: toActivityActor(ctx.actor),
    metadata: { status: row.status },
  });
  return serializeExample(row);
}

export interface ExamplePatchInput {
  status?: ExampleStatus;
  customer_message?: string;
  ideal_response?: string;
  tags?: string[];
}

export function parseExamplePatch(body: unknown): ExamplePatchInput {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  const allowed = ['status', 'customer_message', 'ideal_response', 'tags'];
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  if (Object.keys(body).length === 0) {
    throw badRequestError(
      `Nothing to update: send at least one of ${allowed.join(', ')}`
    );
  }
  const out: ExamplePatchInput = {};
  if (body.status !== undefined) {
    if (
      typeof body.status !== 'string' ||
      !(EXAMPLE_STATUSES as readonly string[]).includes(body.status)
    ) {
      throw badRequestError(
        `'status' must be one of: ${EXAMPLE_STATUSES.join(', ')}`
      );
    }
    out.status = body.status as ExampleStatus;
  }
  for (const key of ['customer_message', 'ideal_response'] as const) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'string') {
        throw badRequestError(`'${key}' must be a string`);
      }
      out[key] = body[key] as string;
    }
  }
  if (body.tags !== undefined) out.tags = parseTags(body.tags, 'tags');
  return out;
}

/**
 * Edita e/ou revisa. Aprovar embute a mensagem do cliente (melhor esforço:
 * `embedded: false` = aprovado mas ainda fora da busca); rejeitar ou
 * reabrir tira o vetor. Teto de aprovados → 409 `invalid_state`.
 */
export async function updateAgentExample(
  ctx: ServiceCtx,
  input: { id: string; patch: ExamplePatchInput }
): Promise<AgentExample> {
  if (!isUuid(input.id)) throw notFound('Example');
  const { target } = await loadEmbeddingsTarget(ctx.db, ctx.accountId);
  const beforeStatus = await guardTuning(async () => {
    const { data, error } = await ctx.db
      .from('ai_examples')
      .select('id, status')
      .eq('id', input.id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (error) throw internalError('example load failed', error);
    if (!data) throw notFound('Example');
    return (data as { status: ExampleStatus }).status;
  });
  const row = await guardTuning(() =>
    updateExample(
      ctx.db,
      {
        accountId: ctx.accountId,
        userId: auditUserIdOf(ctx.actor),
        embeddingsTarget: target,
      },
      input.id,
      {
        status: input.patch.status,
        customerMessage: input.patch.customer_message,
        idealResponse: input.patch.ideal_response,
        tags: input.patch.tags,
      }
    )
  );
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.example_updated',
    resourceType: 'ai',
    resourceId: row.id,
    actor: toActivityActor(ctx.actor),
    metadata: {
      fields: Object.keys(input.patch),
      ...(row.status !== beforeStatus
        ? { from_status: beforeStatus, status: row.status }
        : {}),
    },
  });
  return serializeExample(row);
}

export async function deleteAgentExample(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<{ id: string; deleted: true }> {
  if (!isUuid(input.id)) throw notFound('Example');
  await guardTuning(() => deleteExample(ctx.db, ctx.accountId, input.id));
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.example_deleted',
    resourceType: 'ai',
    resourceId: input.id,
    actor: toActivityActor(ctx.actor),
  });
  return { id: input.id, deleted: true };
}
