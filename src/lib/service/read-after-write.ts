// ============================================================
// Camada de serviço — releitura depois de gravar (SPEC 090 Q-22).
//
// Regra: depois que a escrita foi confirmada, nada que possa falhar
// transforma o resultado num 5xx. A releitura (o recurso "como ficou",
// com ids novos, contagens e etiquetas) é o melhor esforço: se falhar, a
// resposta de sucesso sai com o que a escrita devolveu — o `id` — e o
// cliente busca o resto com `GET`.
//
// Por que não um 503 (que liberaria a `Idempotency-Key`): a repetição
// rodaria a escrita outra vez — segunda automação (ativa, se o corpo
// pedia), segundo rascunho. O 500 gravado (o comportamento antigo)
// devolvia erro por 24 h para um recurso que existe. Um 2xx com o `id`
// é verdadeiro, é gravado pela idempotência e a repetição devolve o mesmo
// `id`: nenhuma escrita em dobro.
// ============================================================

/**
 * O que a escrita devolve quando a releitura falhou: só o `id`. Classe (e
 * não objeto solto) para o chamador distinguir do recurso completo com
 * `instanceof`; na resposta JSON vira `{ "id": "…" }`.
 */
export class WrittenRef {
  constructor(public readonly id: string) {}
}

export function isWrittenRef(value: unknown): value is WrittenRef {
  return value instanceof WrittenRef;
}

/**
 * Roda `read` (a releitura de um recurso JÁ gravado). Qualquer falha —
 * erro do banco, linha sumida — vira `WrittenRef(id)` em vez de lançar.
 * Só para depois do commit: antes dele, o erro tem de subir.
 */
export async function readAfterWrite<T>(
  what: string,
  id: string,
  read: () => Promise<T>
): Promise<T | WrittenRef> {
  try {
    return await read();
  } catch (err) {
    console.error(
      `[service] ${what} written, re-read failed; answering its id only:`,
      (err as { code?: string } | null)?.code ?? 'unknown'
    );
    return new WrittenRef(id);
  }
}

/** Serializa o recurso relido, ou deixa o `WrittenRef` como está. */
export function serializeUnlessRef<T, R>(
  value: T | WrittenRef,
  serialize: (value: T) => R
): R | WrittenRef {
  return isWrittenRef(value) ? value : serialize(value);
}
