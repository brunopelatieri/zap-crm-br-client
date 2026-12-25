// As técnicas candidatas da SPEC 093 F4 (§5.10), cada uma como uma variação da
// linha de base. Só para medição: nada daqui roda no produto.
//
// Uma variante diz: como fatiar (`fatias`), que colunas de busca por palavras a
// tabela tem (`colunas`), quantos trechos vão ao prompt (`k`) e o teto de
// distância (`teto`).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { chunkText } from '@/lib/ai/chunk';

import { RAIZ_BASE } from './lib.mjs';

export const hash = (texto) => createHash('sha256').update(texto).digest('hex');

const normalizar = (t) =>
  t
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();

/** Os documentos como `carregar-base.mjs` os grava: texto inteiro, com o `# Título`. */
export function documentos() {
  const m = JSON.parse(
    readFileSync(path.join(RAIZ_BASE, 'manifesto.json'), 'utf8')
  );
  return m.documentos.map((d) => {
    const conteudo = normalizar(
      readFileSync(path.join(RAIZ_BASE, d.arquivo), 'utf8')
    );
    return {
      arquivo: path.basename(d.arquivo, '.md'),
      titulo: /^# (.+)$/m.exec(conteudo)[1].trim(),
      conteudo,
    };
  });
}

/** Linha de base: o fatiador do produto, sem opção nenhuma. */
export function fatiarBase() {
  return documentos().flatMap((d) =>
    chunkText(d.conteudo, { title: d.titulo }).map((c, i) => ({
      arquivo: d.arquivo,
      titulo: d.titulo,
      indice: i,
      heading: c.heading,
      content: c.content,
      secoes: [c.heading],
    }))
  );
}

/**
 * R-1: caminho completo de títulos (`#` › `##` › `###`) no prefixo, em vez de só
 * o último. Reescreve os títulos do documento com o caminho e usa o fatiador
 * do produto, que já põe o título do documento na frente e tira o repetido.
 */
export function fatiarCaminhoCompleto() {
  return documentos().flatMap((d) => {
    const pilha = [];
    let cerca = false;
    const texto = d.conteudo
      .split('\n')
      .map((linha) => {
        if (/^\s*(```|~~~)/.test(linha)) cerca = !cerca;
        const m = cerca ? null : /^(#{1,6}) (.+)$/.exec(linha);
        if (!m) return linha;
        pilha.length = m[1].length - 1;
        pilha[m[1].length - 1] = m[2].trim();
        const caminho = pilha.filter((t) => t && t !== d.titulo);
        return `${m[1]} ${caminho.join(' › ') || d.titulo}`;
      })
      .join('\n');
    return chunkText(texto, { title: d.titulo }).map((c, i) => ({
      arquivo: d.arquivo,
      titulo: d.titulo,
      indice: i,
      heading: c.heading,
      content: c.content,
      secoes: [c.heading],
    }));
  });
}

/**
 * R-2: junta seções vizinhas do mesmo documento enquanto a fatia couber em
 * `alvo` caracteres. A fatia fica com o prefixo da primeira seção; as outras
 * entram com o título delas em linha própria. Seção que não junta sai idêntica.
 */
export function fatiarJuntando(alvo) {
  const saida = [];
  for (const f of fatiarBase()) {
    const ultima = saida.at(-1);
    const prefixo = `${f.titulo} › `;
    const semDocumento = f.heading.startsWith(prefixo)
      ? f.content.slice(prefixo.length)
      : null;
    if (
      ultima?.arquivo === f.arquivo &&
      semDocumento !== null &&
      ultima.content.length + 2 + semDocumento.length <= alvo
    ) {
      ultima.content += `\n\n${semDocumento}`;
      ultima.secoes.push(f.heading);
      continue;
    }
    saida.push({ ...f, secoes: [...f.secoes] });
  }
  return saida;
}

const FTS = `to_tsvector('simple', content)`;
const FTS_PT = `to_tsvector('portuguese', public.ai_unaccent(content))`;
const comPeso = (config, expr, peso) =>
  `setweight(to_tsvector('${config}', ${config === 'simple' ? expr : `public.ai_unaccent(${expr})`}), '${peso}')`;

/** Colunas da R-4: título do documento e seção pesados, além do conteúdo. */
function porCampo(pesoTitulo, pesoSecao) {
  const junta = (config, conteudo) =>
    [
      pesoTitulo && comPeso(config, `coalesce(titulo, '')`, pesoTitulo),
      pesoSecao && comPeso(config, `coalesce(secao, '')`, pesoSecao),
      conteudo,
    ]
      .filter(Boolean)
      .join(' || ');
  return { fts: junta('simple', FTS), fts_pt: junta('portuguese', FTS_PT) };
}

/** Colunas da R-5: as perguntas geradas entram no índice, não no trecho. */
const COM_PERGUNTAS = {
  fts: `${FTS} || to_tsvector('simple', coalesce(perguntas, ''))`,
  fts_pt: `${FTS_PT} || to_tsvector('portuguese', public.ai_unaccent(coalesce(perguntas, '')))`,
};

const BASE = {
  fatias: fatiarBase,
  colunas: { fts: FTS, fts_pt: FTS_PT },
  k: 5,
  teto: 0.55,
};

// O `ts_rank` da RPC usa os pesos padrão do Postgres, {D, C, B, A} = {0,1, 0,2,
// 0,4, 1}. O conteúdo é D, então C = 2×, B = 4× e A = 10× o conteúdo.
export const VARIANTES = {
  base: BASE,
  'r1-caminho-completo': { ...BASE, fatias: fatiarCaminhoCompleto },
  'r2-junta-900': { ...BASE, fatias: () => fatiarJuntando(900) },
  'r2-junta-1200': { ...BASE, fatias: () => fatiarJuntando(1200) },
  'r3-teto-0.45': { ...BASE, teto: 0.45 },
  'r3-teto-0.50': { ...BASE, teto: 0.5 },
  'r3-teto-0.60': { ...BASE, teto: 0.6 },
  'r3-teto-0.65': { ...BASE, teto: 0.65 },
  'r3-sem-teto': { ...BASE, teto: 2 },
  'r3-k6': { ...BASE, k: 6 },
  'r3-k7': { ...BASE, k: 7 },
  'r3-k8': { ...BASE, k: 8 },
  'r3-k10': { ...BASE, k: 10 },
  'r4-secao-2x': { ...BASE, colunas: porCampo(null, 'C') },
  'r4-secao-4x': { ...BASE, colunas: porCampo(null, 'B') },
  'r4-secao-10x': { ...BASE, colunas: porCampo(null, 'A') },
  'r4-titulo-2x-secao-4x': { ...BASE, colunas: porCampo('C', 'B') },
  'r4-titulo-4x-secao-10x': { ...BASE, colunas: porCampo('B', 'A') },
  'r5-perguntas': { ...BASE, colunas: COM_PERGUNTAS, perguntas: true },
  // R-6: os 15 candidatos que `reordenar.mjs` manda ao modelo.
  'r6-candidatos': { ...BASE, k: 15, soDiagnostico: true },
  // R-7: a consulta reescrita por `reordenar.mjs`, nas conversas com histórico.
  'r7-reescrita': { ...BASE, reescrita: true },
  'em-20': { ...BASE, k: 20, soDiagnostico: true },
};
