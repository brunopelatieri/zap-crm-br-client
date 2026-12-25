// Lê a saída de comparar-tecnicas.mjs (`comparacao.json`) e devolve os trechos
// que a réplica da busca real achou para cada caso, com o texto de cada um.
// Vale para as variantes que usam a fatia de produção (base, r3-*, em-20...).
import { readFileSync } from 'node:fs';

import { fatiarBase } from './variantes.mjs';

export function lerReplica(arquivo) {
  const { detalhe } = JSON.parse(readFileSync(arquivo, 'utf8'));
  const fatias = new Map(
    fatiarBase().map((f) => [`${f.arquivo}#${f.indice}`, f])
  );
  const linhas = (variante) => {
    if (!detalhe[variante])
      throw new Error(`a comparação não tem a variante ${variante}`);
    return new Map(
      detalhe[variante].linhas.map((l) => [`${l.conjunto}:${l.id}`, l])
    );
  };
  const trechos = (variante, chave) => {
    const linha = linhas(variante).get(chave);
    if (!linha) throw new Error(`a comparação não tem o caso ${chave}`);
    return linha.hits.map((h) => {
      const f = fatias.get(h.fatia);
      if (f?.heading !== h.heading)
        throw new Error(
          `a base mudou depois da comparação (${h.heading}): rode comparar-tecnicas.mjs de novo`
        );
      return {
        chunkId: h.fatia,
        documentId: f.arquivo,
        title: h.title,
        heading: h.heading,
        content: f.content,
        score: h.score,
        distance: h.distance,
        origin: h.origin,
      };
    });
  };
  return {
    linhas,
    trechos,
    /** A mesma interface que `composePlatformTurn` usa. */
    store: (variante, chave) => ({
      search: async () => ({
        hits: trechos(variante, chave),
        searchFailed: false,
      }),
    }),
  };
}
