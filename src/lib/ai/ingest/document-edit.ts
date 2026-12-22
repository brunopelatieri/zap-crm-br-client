import type { SupabaseClient } from '@supabase/supabase-js';

import { INDEXING_STALE_MINUTES } from './limits';

// ============================================================
// Gravação de uma edição de documento da base (SPEC 092 D-10).
//
// Editar título/texto de um documento que está sendo indexado AGORA não pode
// devolvê-lo a `pending`: o `after()` da rota criaria uma segunda execução
// sobre o mesmo documento e as duas intercalariam o DELETE/INSERT das
// fatias. Então:
//
//   1. documento fora de `indexing` (ou `indexing` parado há mais de
//      INDEXING_STALE_MINUTES): grava tudo e volta a `pending`;
//   2. documento `indexing` recente: grava só o conteúdo, sem mexer em
//      status nem tentativas; a execução em curso confere título e hash ao
//      fechar (`indexer.ts`) e, se mudaram, devolve o documento a `pending`;
//   3. a execução terminou entre 1 e 2: repete o passo 1 uma vez; ainda sem
//      linha: 404 (sumiu) ou `busy` (outra execução começou).
//
// `db` é o cliente da sessão (RLS), como o resto da rota.
// ============================================================

export type DocumentEditResult =
  | { kind: 'requeue' } // voltou a `pending`: o chamador agenda a indexação
  | { kind: 'saved' } // gravado enquanto indexa: a execução em curso vê a troca
  | { kind: 'not_found' }
  | { kind: 'busy' }
  | { kind: 'error' };

const TABLE = 'ai_knowledge_documents';

/**
 * @param contentPatch campos de conteúdo e extras (título, texto, hash, tags,
 *   interruptor) — o que vale nos passos 1 e 2.
 */
export async function saveDocumentEdit(
  db: SupabaseClient,
  accountId: string,
  id: string,
  contentPatch: Record<string, unknown>,
  now: Date = new Date()
): Promise<DocumentEditResult> {
  const cutoff = new Date(
    now.getTime() - INDEXING_STALE_MINUTES * 60_000
  ).toISOString();

  // Mesmo filtro de `knowledge/reindex/route.ts`: o que não está indexando
  // agora, ou está parado (órfão).
  const requeue = async (): Promise<boolean | 'error'> => {
    const { data, error } = await db
      .from(TABLE)
      .update({
        ...contentPatch,
        status: 'pending',
        index_attempts: 0,
        index_error: null,
        index_started_at: null,
      })
      .eq('account_id', accountId)
      .eq('id', id)
      .or(`status.neq.indexing,index_started_at.lt.${cutoff}`)
      .select('id')
      .maybeSingle();
    if (error) {
      console.error('[ai/knowledge/[id] PATCH] error:', error);
      return 'error';
    }
    return Boolean(data);
  };

  const first = await requeue();
  if (first === 'error') return { kind: 'error' };
  if (first) return { kind: 'requeue' };

  const { data: inPlace, error: inPlaceErr } = await db
    .from(TABLE)
    .update(contentPatch)
    .eq('account_id', accountId)
    .eq('id', id)
    .eq('status', 'indexing')
    .gte('index_started_at', cutoff)
    .select('id')
    .maybeSingle();
  if (inPlaceErr) {
    console.error('[ai/knowledge/[id] PATCH] error:', inPlaceErr);
    return { kind: 'error' };
  }
  if (inPlace) return { kind: 'saved' };

  // A execução terminou entre os dois passos.
  const second = await requeue();
  if (second === 'error') return { kind: 'error' };
  if (second) return { kind: 'requeue' };

  const { data: still, error: readErr } = await db
    .from(TABLE)
    .select('id')
    .eq('account_id', accountId)
    .eq('id', id)
    .maybeSingle();
  if (readErr) {
    console.error('[ai/knowledge/[id] PATCH] error:', readErr);
    return { kind: 'error' };
  }
  return still ? { kind: 'busy' } : { kind: 'not_found' };
}
