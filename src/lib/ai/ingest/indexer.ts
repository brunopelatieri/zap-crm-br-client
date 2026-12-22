import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { loadEmbeddingsTarget } from '@/lib/ai/config';
import { ingestDocument } from '@/lib/ai/knowledge';
import type { IngestResult } from '@/lib/ai/knowledge-store';
import type { EmbeddingsTarget } from '@/lib/ai/types';

import {
  INDEXING_STALE_MINUTES,
  MAX_INDEX_ATTEMPTS,
  SWEEP_DOCUMENTS_PER_CYCLE,
} from './limits';

// ============================================================
// Máquina de estados da indexação (SPEC 089 D-9).
//
//   pending ──claim──▶ indexing ──ok──▶ ready
//      ▲                  │
//      └── falha, ainda ──┤
//          há tentativas  └─ esgotou as tentativas ──▶ error
//
// Quem indexa:
//   1. o `after()` da rota que criou/editou/reindexou o documento
//      (`indexPendingDocuments`) — a tentativa 1;
//   2. a fase de varredura do `/api/automations/cron`
//      (`sweepKnowledgeIndexing`) — retoma `pending` e `indexing` parado há
//      mais de 10 minutos (processo reiniciado no meio), com limite de
//      documentos por ciclo.
//
// A reivindicação é um UPDATE condicional (status + nº de tentativas), então
// duas invocações sobrepostas nunca indexam o mesmo documento duas vezes
// pelo mesmo caminho. Roda sempre com o client de service_role e com o
// escopo já validado por quem chama.
//
// Erro de DB/fatiamento nunca sobe daqui: vira estado do documento.
//
// SPEC 091 F1: a máquina é a mesma para a base de uma CONTA
// (`ai_knowledge_documents`, as funções exportadas abaixo, inalteradas) e
// para a base do PRODUTO (`platform_kb_documents`,
// `src/lib/platform/assistant/knowledge-indexing.ts`). O que muda entre as
// duas fica no `IndexBackend`: tabela, colunas, filtro de escopo, chave de
// embeddings e o `ingest` da store do escopo.
// ============================================================

export function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Linha de documento que a máquina lê, nos dois escopos. */
export interface IndexRow {
  id: string;
  /** Só na base de conta; a da plataforma não tem conta. */
  account_id?: string;
  title: string;
  source_type: string;
  content: string;
  /**
   * Hash do texto no momento da reivindicação (SPEC 092 D-10): o fechamento
   * exige o mesmo valor. `undefined` = o backend não seleciona a coluna
   * (base do produto); aí só o título é conferido.
   */
  content_hash?: string | null;
  status: string;
  index_attempts: number;
  index_started_at: string | null;
}

/**
 * `requeued`: o título ou o texto mudou durante a execução; o documento voltou
 * a `pending` para ser indexado de novo (SPEC 092 D-10).
 */
export type IndexOutcome = 'ready' | 'retry' | 'error' | 'skipped' | 'requeued';

export interface EmbeddingsLoad {
  target: EmbeddingsTarget | null;
  corrupt: boolean;
}

/** O que muda entre a base de uma conta e a base do produto. */
export interface IndexBackend {
  documentsTable: string;
  /** Colunas lidas e devolvidas pelo claim (`IndexRow`). */
  rowColumns: string;
  /** Prefixo dos logs. */
  logTag: string;
  /** Chave de cache do alvo de embeddings dentro de um ciclo da varredura. */
  embeddingsKey(row: IndexRow): string;
  loadEmbeddings(row: IndexRow): Promise<EmbeddingsLoad>;
  ingest(row: IndexRow, embeddings: EmbeddingsLoad): Promise<IngestResult>;
}

/** Código curto em `index_error`; a tela o traduz. `<código>:<detalhe>` quando há detalhe seguro. */
function embeddingsErrorCode(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  return /^[a-z_]{3,40}$/.test(code)
    ? `embeddings_failed:${code}`
    : 'embeddings_failed';
}

/**
 * Reivindica o documento (CAS por status e nº de tentativas). `null` =
 * outro processo chegou antes, ou o documento mudou.
 */
async function claim(
  db: SupabaseClient,
  backend: IndexBackend,
  row: Pick<IndexRow, 'id' | 'status' | 'index_attempts'>,
  now: Date,
  staleCutoff: Date
): Promise<IndexRow | null> {
  let q = db
    .from(backend.documentsTable)
    .update({
      status: 'indexing',
      index_started_at: now.toISOString(),
      index_attempts: row.index_attempts + 1,
    })
    .eq('id', row.id)
    .eq('index_attempts', row.index_attempts);

  q =
    row.status === 'pending'
      ? q.eq('status', 'pending')
      : q
          .eq('status', 'indexing')
          .lt('index_started_at', staleCutoff.toISOString());

  const { data, error } = await q.select(backend.rowColumns).maybeSingle();
  if (error || !data) return null;
  return data as unknown as IndexRow;
}

/**
 * Grava o estado final. Devolve `false` quando o documento NÃO casou mais com
 * a reivindicação (mudou de dono, voltou a `pending`, ou o título/texto foi
 * trocado enquanto indexávamos); erro do banco só vai ao log e devolve `true`
 * (nada a requeue: o documento fica `indexing` e a varredura o retoma).
 */
async function finish(
  db: SupabaseClient,
  backend: IndexBackend,
  doc: IndexRow,
  patch: Record<string, unknown>
): Promise<boolean> {
  // Só escreve se o documento continua do MESMO claim: um PATCH que voltou
  // o documento a `pending` enquanto indexávamos não é sobrescrito. A
  // guarda é o nº de tentativas (inteiro, cada claim o incrementa), e não o
  // timestamp: igualdade de timestamptz depende do formato que o banco
  // devolve e do arredondamento, e um empate falho deixaria o documento
  // em `indexing` até a varredura.
  //
  // SPEC 092 D-10: o PATCH também pode trocar título e texto SEM voltar o
  // documento a `pending` (a execução em curso "vê a troca"); então o
  // fechamento exige o mesmo título e o mesmo hash da reivindicação. Sem isso
  // o documento ficaria `ready` com fatias do texto antigo.
  let q = db
    .from(backend.documentsTable)
    .update(patch)
    .eq('id', doc.id)
    .eq('status', 'indexing')
    .eq('index_attempts', doc.index_attempts)
    .eq('title', doc.title);
  if (doc.content_hash !== undefined) {
    q =
      doc.content_hash === null
        ? q.is('content_hash', null)
        : q.eq('content_hash', doc.content_hash);
  }
  const { data, error } = await q.select('id').maybeSingle();
  if (error) {
    console.error(`${backend.logTag} could not record indexing state:`, error);
    return true;
  }
  return data !== null && data !== undefined;
}

/**
 * O fechamento não casou: se o documento ainda é desta execução (continua
 * `indexing` com a mesma contagem de tentativas), devolve-o a `pending` com a
 * conta zerada para ser indexado de novo com o texto atual. Se não é mais
 * (outra execução ou um reindex é dono), `skipped`.
 */
async function requeueChanged(
  db: SupabaseClient,
  backend: IndexBackend,
  doc: IndexRow
): Promise<IndexOutcome> {
  const { data, error } = await db
    .from(backend.documentsTable)
    .update({
      status: 'pending',
      index_attempts: 0,
      index_error: null,
      index_started_at: null,
    })
    .eq('id', doc.id)
    .eq('status', 'indexing')
    .eq('index_attempts', doc.index_attempts)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error(`${backend.logTag} could not requeue document:`, error);
    return 'skipped';
  }
  if (!data) return 'skipped';
  console.log(`${backend.logTag} document changed during indexing, requeued`, {
    documentId: doc.id,
  });
  return 'requeued';
}

/** Indexa um documento JÁ reivindicado e grava o estado final. */
async function runClaimed(
  db: SupabaseClient,
  backend: IndexBackend,
  doc: IndexRow,
  embeddings: EmbeddingsLoad
): Promise<IndexOutcome> {
  const exhausted = doc.index_attempts >= MAX_INDEX_ATTEMPTS;
  // `null` = o fechamento casou; senão, o documento mudou: `requeued`/`skipped`.
  const settle = async (
    patch: Record<string, unknown>
  ): Promise<IndexOutcome | null> =>
    (await finish(db, backend, doc, patch))
      ? null
      : requeueChanged(db, backend, doc);
  const failure = async (code: string): Promise<IndexOutcome> =>
    (await settle(
      exhausted
        ? { status: 'error', index_error: code, index_started_at: null }
        : { status: 'pending', index_error: code, index_started_at: null }
    )) ?? (exhausted ? 'error' : 'retry');

  try {
    const result = await backend.ingest(doc, embeddings);

    if (result.chunkCount === 0) {
      // Sem fatia não há o que tentar de novo.
      return (
        (await settle({
          status: 'error',
          index_error: 'empty_text',
          chunk_count: 0,
          index_started_at: null,
        })) ?? 'error'
      );
    }

    if (result.embedError) {
      console.error(
        `${backend.logTag} embeddings failed for document ${doc.id} (attempt ${doc.index_attempts}):`,
        result.embedError instanceof Error
          ? result.embedError.message
          : result.embedError
      );
      // As fatias léxicas ficaram gravadas: a busca por palavra já funciona.
      const changed = await settle({ chunk_count: result.chunkCount });
      if (changed) return changed;
      return failure(embeddingsErrorCode(result.embedError));
    }

    return (
      (await settle({
        status: 'ready',
        // Chave de embeddings ilegível: indexou só por palavras e diz isso.
        index_error: embeddings.corrupt ? 'embeddings_key_unreadable' : null,
        index_attempts: 0,
        index_started_at: null,
        chunk_count: result.chunkCount,
        indexed_at: new Date().toISOString(),
      })) ?? 'ready'
    );
  } catch (err) {
    console.error(
      `${backend.logTag} indexing failed for document ${doc.id} (attempt ${doc.index_attempts}):`,
      err instanceof Error ? err.message : err
    );
    return failure('indexing_failed');
  }
}

function emptyCounts(): Record<IndexOutcome, number> {
  return { ready: 0, retry: 0, error: 0, skipped: 0, requeued: 0 };
}

/**
 * Núcleo do caminho do `after()`: indexa os documentos `pending` pedidos,
 * um de cada vez (cada um reivindicado só na sua vez, para o resto não
 * parecer "indexando" enquanto espera). `scope` restringe a leitura ao
 * escopo de quem chamou (conta: `account_id = <conta da sessão>`; plataforma:
 * nenhum, a tabela inteira é o escopo). O alvo de embeddings é carregado uma
 * vez: por `preload`, antes do laço, ou com a primeira linha reivindicada.
 * Nunca lança.
 */
export async function indexPendingWith(
  db: SupabaseClient,
  backend: IndexBackend,
  documentIds: string[],
  scope: { column: string; value: string } | null,
  preload?: () => Promise<EmbeddingsLoad>
): Promise<Record<IndexOutcome, number>> {
  const counts = emptyCounts();
  try {
    let embeddings: EmbeddingsLoad | null = preload ? await preload() : null;
    const processOne = async (id: string): Promise<IndexOutcome> => {
      let q = db
        .from(backend.documentsTable)
        .select(backend.rowColumns)
        .eq('id', id);
      if (scope) q = q.eq(scope.column, scope.value);
      const { data } = await q.eq('status', 'pending').maybeSingle();
      const row = data as unknown as IndexRow | null;
      const now = new Date();
      const claimed = row
        ? await claim(db, backend, row, now, new Date(now.getTime()))
        : null;
      if (!claimed) return 'skipped';
      embeddings ??= await backend.loadEmbeddings(claimed);
      return runClaimed(db, backend, claimed, embeddings);
    };
    for (const id of documentIds) {
      const outcome = await processOne(id);
      counts[outcome]++;
      // O texto mudou no meio: indexa de novo, UMA vez, nesta mesma chamada
      // (SPEC 092 D-10). Se mudar outra vez, o próximo ciclo da varredura pega.
      if (outcome === 'requeued') counts[await processOne(id)]++;
    }
  } catch (err) {
    console.error(`${backend.logTag} indexing batch failed:`, err);
  }
  return counts;
}

export interface SweepResult {
  candidates: number;
  claimed: number;
  ready: number;
  retried: number;
  failed: number;
}

/** `pending` precisa estar parado antes de a varredura pegar: dá tempo ao `after()` da rota. */
const PENDING_GRACE_MINUTES = 2;

/**
 * Núcleo da fase de varredura (D-9): retoma `pending` e `indexing` parado há
 * mais de `INDEXING_STALE_MINUTES`, no máximo `limit` documentos por ciclo,
 * na tabela do backend. Nunca lança (ninguém lê a exceção no cron).
 */
export async function sweepWith(
  db: SupabaseClient,
  backend: IndexBackend,
  now: Date,
  opts: { limit?: number } = {}
): Promise<SweepResult> {
  const result: SweepResult = {
    candidates: 0,
    claimed: 0,
    ready: 0,
    retried: 0,
    failed: 0,
  };
  const limit = opts.limit ?? SWEEP_DOCUMENTS_PER_CYCLE;
  try {
    const staleCutoff = new Date(
      now.getTime() - INDEXING_STALE_MINUTES * 60_000
    );
    const pendingCutoff = new Date(
      now.getTime() - PENDING_GRACE_MINUTES * 60_000
    );

    const { data, error } = await db
      .from(backend.documentsTable)
      .select(backend.rowColumns)
      .or(
        `and(status.eq.pending,updated_at.lt.${pendingCutoff.toISOString()}),` +
          `and(status.eq.indexing,index_started_at.lt.${staleCutoff.toISOString()})`
      )
      .order('created_at', { ascending: true })
      .limit(limit);
    if (error) {
      console.error(`${backend.logTag} sweep query failed:`, error.message);
      return result;
    }

    const rows = (data ?? []) as unknown as IndexRow[];
    result.candidates = rows.length;
    const targets = new Map<string, EmbeddingsLoad>();

    for (const row of rows) {
      // Tentativas esgotadas (ex.: o processo morre sempre no mesmo
      // documento): para de tentar e deixa o botão de reindexar.
      if (row.index_attempts >= MAX_INDEX_ATTEMPTS) {
        const claimedForError = await claim(db, backend, row, now, staleCutoff);
        if (claimedForError) {
          await finish(db, backend, claimedForError, {
            status: 'error',
            index_error: 'indexing_stalled',
            index_started_at: null,
          });
          result.failed++;
        }
        continue;
      }

      const claimed = await claim(db, backend, row, now, staleCutoff);
      if (!claimed) continue;
      result.claimed++;

      const key = backend.embeddingsKey(claimed);
      let embeddings = targets.get(key);
      if (!embeddings) {
        embeddings = await backend.loadEmbeddings(claimed);
        targets.set(key, embeddings);
      }
      const outcome = await runClaimed(db, backend, claimed, embeddings);
      if (outcome === 'ready') result.ready++;
      else if (outcome === 'retry' || outcome === 'requeued') result.retried++;
      else result.failed++;
    }
  } catch (err) {
    console.error(`${backend.logTag} sweep failed:`, err);
  }
  return result;
}

// ------------------------------------------------------------
// Base de conhecimento de CONTA (SPEC 089) — API inalterada.
// ------------------------------------------------------------

function accountIndexBackend(db: SupabaseClient): IndexBackend {
  return {
    documentsTable: 'ai_knowledge_documents',
    rowColumns:
      'id, account_id, title, source_type, content, content_hash, status, index_attempts, index_started_at',
    logTag: '[ai knowledge]',
    embeddingsKey: (row) => row.account_id ?? '',
    loadEmbeddings: (row) => loadEmbeddingsTarget(db, row.account_id ?? ''),
    ingest: (row, embeddings) =>
      ingestDocument(
        db,
        row.account_id ?? '',
        { embeddingsTarget: embeddings.target },
        {
          id: row.id,
          title: row.title,
          sourceType: row.source_type,
          content: row.content,
        }
      ),
  };
}

/**
 * Caminho do `after()` das rotas da conta: indexa os documentos `pending`
 * pedidos, só da conta `accountId`. Nunca lança.
 */
export async function indexPendingDocuments(
  db: SupabaseClient,
  accountId: string,
  documentIds: string[]
): Promise<Record<IndexOutcome, number>> {
  return indexPendingWith(
    db,
    accountIndexBackend(db),
    documentIds,
    { column: 'account_id', value: accountId },
    // O alvo é da conta pedida (não da linha): carregado antes do laço, como
    // sempre foi, então uma falha aqui vira "nada indexado", sem lançar.
    () => loadEmbeddingsTarget(db, accountId)
  );
}

/**
 * Fase do `/api/automations/cron` (D-9) para as bases de conta. Nunca lança.
 */
export async function sweepKnowledgeIndexing(
  db: SupabaseClient,
  now: Date,
  opts: { limit?: number } = {}
): Promise<SweepResult> {
  return sweepWith(db, accountIndexBackend(db), now, opts);
}
