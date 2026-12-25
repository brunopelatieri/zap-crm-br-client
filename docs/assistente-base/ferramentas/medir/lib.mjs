// Banco de medição do prompt do Assistente (aproximação fora do produto).
// Usa o CÓDIGO REAL do produto para: fatiar a base, montar o prompt do turno,
// embrulhar resultado de ferramenta, travar links e mascarar a resposta.
// O que NÃO é real: a busca (aqui só por palavras, sem embeddings), o estado
// da conta (resultados de diagnóstico vêm do caso) e o modelo que responde.
//
// Rode sempre com:  node --import ./registrar.mjs <script>
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chunkText } from '@/lib/ai/chunk';
import { PLATFORM_KNOWLEDGE_TOP_K } from '@/lib/ai/platform-store';
import { buildLexicalQuery } from '@/lib/ai/query';
import { composePlatformTurn } from '@/lib/platform/assistant/compose';

export const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ_BASE = path.resolve(AQUI, '../..');

/** Texto fixo do widget quando o turno vira encaminhamento (messages/pt-BR.json). */
export function textoEncaminhamento() {
  const m = JSON.parse(
    readFileSync(path.resolve(RAIZ_BASE, '../../messages/pt-BR.json'), 'utf8')
  );
  return m.Assistant.notCovered;
}

function semAcento(s) {
  return s.normalize('NFD').replace(/\p{M}+/gu, '');
}

/** Radical grosseiro: minúsculas, sem acento, sem plural. Aproxima o `portuguese` do Postgres. */
function radical(palavra) {
  let p = semAcento(palavra.toLowerCase());
  if (p.length > 4 && p.endsWith('oes')) p = `${p.slice(0, -3)}ao`;
  else if (p.length > 4 && p.endsWith('es')) p = p.slice(0, -2);
  else if (p.length > 3 && p.endsWith('s')) p = p.slice(0, -1);
  return p;
}

function termos(texto) {
  return (texto.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(radical);
}

let cache = null;

/** Todos os trechos da base, fatiados como o indexador fatia. */
export function carregarTrechos() {
  if (cache) return cache;
  const manifesto = JSON.parse(
    readFileSync(path.join(RAIZ_BASE, 'manifesto.json'), 'utf8')
  );
  const docs = manifesto.documentos ?? manifesto.documents ?? manifesto;
  const trechos = [];
  for (const d of docs) {
    const arquivo = d.arquivo ?? d.file;
    const bruto = readFileSync(path.join(RAIZ_BASE, arquivo), 'utf8');
    // O console usa o `#` da primeira linha como título e indexa o resto.
    const linhas = bruto.replace(/\r\n/g, '\n').split('\n');
    const titulo = (
      d.titulo ??
      d.title ??
      linhas[0].replace(/^#\s*/, '')
    ).trim();
    const corpo = /^#\s/.test(linhas[0]) ? linhas.slice(1).join('\n') : bruto;
    for (const c of chunkText(corpo, { title: titulo })) {
      const t = termos(c.content);
      const freq = new Map();
      for (const x of t) freq.set(x, (freq.get(x) ?? 0) + 1);
      trechos.push({
        arquivo,
        title: titulo,
        heading: c.heading,
        content: c.content,
        tamanho: t.length,
        freq,
      });
    }
  }
  const df = new Map();
  for (const t of trechos)
    for (const k of t.freq.keys()) df.set(k, (df.get(k) ?? 0) + 1);
  const media = trechos.reduce((s, t) => s + t.tamanho, 0) / trechos.length;
  cache = { trechos, df, media };
  return cache;
}

/** Busca só por palavras (BM25) com os termos que o produto extrairia da consulta. */
export function buscar(consulta, k = PLATFORM_KNOWLEDGE_TOP_K) {
  const { trechos, df, media } = carregarTrechos();
  const q = [
    ...new Set(
      buildLexicalQuery(consulta).split(' or ').filter(Boolean).map(radical)
    ),
  ];
  if (q.length === 0) return [];
  const N = trechos.length;
  const pontuados = [];
  for (const t of trechos) {
    let s = 0;
    for (const termo of q) {
      const f = t.freq.get(termo);
      if (!f) continue;
      const idf = Math.log(
        1 + (N - df.get(termo) + 0.5) / (df.get(termo) + 0.5)
      );
      s += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * t.tamanho) / media));
    }
    if (s > 0) pontuados.push({ t, s });
  }
  pontuados.sort((a, b) => b.s - a.s);
  return pontuados.slice(0, k).map(({ t, s }) => ({
    chunkId: `${t.arquivo}#${t.heading}`,
    documentId: t.arquivo,
    title: t.title,
    heading: t.heading,
    content: t.content,
    score: s,
    arquivo: t.arquivo,
  }));
}

/** Store falsa com a mesma interface que `composePlatformTurn` usa. */
export const storeLexica = {
  async search(query, _alvo, opts) {
    return {
      hits: buscar(query, opts?.k ?? PLATFORM_KNOWLEDGE_TOP_K),
      searchFailed: false,
    };
  },
};

/** Monta o prompt do turno com a função do produto. */
export async function montarTurno({
  mensagens,
  contexto,
  promptDono,
  comFerramentas,
  store = storeLexica,
}) {
  return composePlatformTurn({
    messages: mensagens,
    context: {
      planCode: contexto?.plano ?? 'professional',
      role: contexto?.papel ?? 'owner',
      locale: contexto?.idioma ?? 'pt-BR',
    },
    ownerPrompt: promptDono,
    store,
    embeddingsTarget: null,
    toolsEnabled: comFerramentas,
  });
}
