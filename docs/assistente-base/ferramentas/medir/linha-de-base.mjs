#!/usr/bin/env node
// Linha de base da recuperação do Assistente (SPEC 093 §5.10, F0).
// Não usa juiz nem modelo: compara o que a busca devolve com o documento (e a
// seção, quando o caso informa) que a resposta esperada cita.
//
//   node --import ./registrar.mjs linha-de-base.mjs --casos
//       só lista os casos lidos e o documento esperado de cada um (sem rede)
//   node --import ./registrar.mjs linha-de-base.mjs --simulada [--saida PASTA]
//       busca SIMULADA, só por palavras (BM25 de lib.mjs), até 20 trechos.
//       Não é a busca do produto: serve de referência enquanto a real não roda.
//   node --import ./registrar.mjs linha-de-base.mjs --real --saida PASTA [--sem-teto] [--em-20]
//       busca REAL: POST /api/platform/v1/assistant/knowledge/search.
//       --sem-teto repete cada consulta com max_distance 2, para ver a
//       distância dos trechos que o teto de 0,55 corta.
//       --em-20 repete cada consulta com k 20, para o acerto em 20.
//
// Variáveis de ambiente do modo --real (nunca escreva a chave em arquivo):
//   ZAPCRM_URL            endereço da instância (https, ou http só em localhost)
//   ZAPCRM_PLATFORM_KEY   chave de plataforma com platform:assistant:read
//   ZAPCRM_PLAN_CODE      opcional; público simulado (padrão: professional)
//
// O acerto em 20 usa o parâmetro `k` do endpoint (SPEC 093 F1; a instância
// tem de estar com esse código). É uma passada à parte porque o banco junta
// k*4 candidatos antes de ordenar: os 5 primeiros com k 20 não são sempre os
// mesmos de k 5, que é o que o Assistente usa e o que a linha de base mede.
// PASTA fica fora do repositório: os resultados trazem títulos e distâncias,
// não o texto dos trechos.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildRetrievalQuery } from '@/lib/ai/query';

import { RAIZ_BASE, buscar, carregarTrechos } from './lib.mjs';

const args = process.argv.slice(2);
const tem = (f) => args.includes(f);
const valor = (f) => (tem(f) ? args[args.indexOf(f) + 1] : null);

const FAQ_DA_AREA = {
  a: 'faq-primeiros-passos',
  b: 'faq-caixa-de-entrada',
  c: 'faq-contatos-e-funis',
  d: 'faq-canais-e-templates',
  e: 'faq-disparos-e-automacoes',
  f: 'faq-ia-e-integracoes',
  g: 'faq-equipe-e-planos',
};

const norm = (s) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// ---------------------------------------------------------------------------
// Base local: arquivo -> título, e seções de cada documento
// ---------------------------------------------------------------------------

const manifesto = JSON.parse(
  readFileSync(path.join(RAIZ_BASE, 'manifesto.json'), 'utf8')
);
const ARQUIVOS = manifesto.documentos.map((d) =>
  path.basename(d.arquivo, '.md')
);
const TITULO_DE = new Map();
for (const d of manifesto.documentos) {
  const texto = readFileSync(path.join(RAIZ_BASE, d.arquivo), 'utf8');
  const titulo = /^# (.+)$/m.exec(texto)?.[1].trim();
  TITULO_DE.set(path.basename(d.arquivo, '.md'), titulo);
}

/** "22", "base/22", "faq-contatos-e-funis" -> nome do arquivo, ou null. */
function arquivoDe(rotulo, area) {
  const r = rotulo.replace(/^base\//, '').trim();
  if (/^\d{2}$/.test(r)) return ARQUIVOS.find((a) => a.startsWith(`${r}-`));
  if (r === 'faq') return area ? FAQ_DA_AREA[area] : null;
  return ARQUIVOS.find((a) => a === r) ?? null;
}

// ---------------------------------------------------------------------------
// Casos
// ---------------------------------------------------------------------------

/** Rótulo "Documento: 45, 41. Pegadinha." -> lista de arquivos esperados. */
function documentosDoRotulo(rotulo, area) {
  const principal = rotulo.split(/[.;(]/)[0];
  const arquivos = [];
  for (const parte of principal.split(/[,/]/)) {
    const a = arquivoDe(parte.trim(), area);
    if (a && !arquivos.includes(a)) arquivos.push(a);
  }
  return arquivos;
}

function casosPorArea() {
  const pasta = path.join(RAIZ_BASE, 'avaliacao');
  const casos = [];
  for (const nome of readdirSync(pasta).sort()) {
    const m = /^avaliacao-([a-g])-.+\.md$/.exec(nome);
    if (!m) continue;
    const area = m[1];
    const linhas = readFileSync(path.join(pasta, nome), 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n');
    let pergunta = null;
    let n = 0;
    for (const linha of linhas) {
      const p =
        /^\s*\d+\.\s+"(.+)"\s*$/.exec(linha) ??
        /^\s*(?:[-*]\s*)?\**Pergunta\**:\s*"?(.+?)"?\s*$/.exec(linha) ??
        /^#{2,3}\s+\d+\.\s+"(.+)"/.exec(linha);
      if (p) {
        pergunta = p[1].trim();
        continue;
      }
      const d = /^\s*(?:[-*]\s*)?\**Documento\**:\s*(.+)$/.exec(linha);
      if (d && pergunta) {
        n += 1;
        casos.push({
          id: `${area.toUpperCase()}${n}`,
          conjunto: 'area',
          pergunta,
          consulta: pergunta,
          docs: documentosDoRotulo(d[1], area),
          secoes: [],
          rotulo: d[1].trim(),
        });
        pergunta = null;
      }
    }
  }
  return casos;
}

function casosDeAjuste() {
  const md = readFileSync(
    path.join(RAIZ_BASE, 'avaliacao-30-perguntas.md'),
    'utf8'
  ).replace(/\r\n/g, '\n');
  const marcas = [...md.matchAll(/^### (\d+)\. "(.+)" \(([A-Z])(\d+)\)\s*$/gm)];
  return marcas.map((m, i) => {
    const fim = i + 1 < marcas.length ? marcas[i + 1].index : md.length;
    const bloco = md.slice(m.index, fim);
    const rotulo = /^- Documento:\s*(.+)$/m.exec(bloco)?.[1].trim() ?? '';
    const enc = /^- Encaminha:\s*(.+)$/m.exec(bloco)?.[1].trim() ?? '';
    return {
      id: `A${String(m[1]).padStart(2, '0')}`,
      conjunto: 'ajuste',
      origem: `${m[3]}${m[4]}`,
      pergunta: m[2],
      consulta: m[2],
      docs: documentosDoRotulo(rotulo, m[3].toLowerCase()),
      secoes: [],
      rotulo,
      encaminha: norm(enc),
    };
  });
}

function casosReservados() {
  const j = JSON.parse(
    readFileSync(path.join(RAIZ_BASE, 'avaliacao', 'reservado.json'), 'utf8')
  );
  // Os aposentados (gastos no ajuste) saíram de `casos`; entram aqui num grupo
  // à parte, para a medição da busca continuar tendo a seção esperada deles.
  const aposentados = j.aposentados?.casos ?? [];
  const gastos = new Set(aposentados.map((c) => c.id));
  return [...j.casos, ...aposentados].map((c) => {
    const docs = [];
    const secoes = [];
    for (const parte of (c.evidencia ?? '').split(';')) {
      const m = /base\/([\w-]+)(?:\s*›\s*(.+))?/.exec(parte);
      if (!m) continue;
      const arquivo = arquivoDe(m[1], null);
      if (!arquivo) continue;
      if (!docs.includes(arquivo)) docs.push(arquivo);
      // "base/41 (códigos 131026 e 131049)" não é seção: só vale com "›".
      if (m[2]) secoes.push({ arquivo, secao: m[2].trim() });
    }
    const mensagens = [
      ...(c.historico ?? []).map((h) => ({
        role:
          h.papel === 'assistente' || h.role === 'assistant'
            ? 'assistant'
            : 'user',
        content: h.texto ?? h.content ?? '',
      })),
      { role: 'user', content: c.pergunta },
    ];
    return {
      id: c.id,
      conjunto: gastos.has(c.id) ? 'reservado-gasto' : 'reservado',
      pergunta: c.pergunta,
      // A consulta do turno real junta as 3 últimas mensagens da pessoa.
      consulta: buildRetrievalQuery(mensagens),
      docs,
      secoes,
      rotulo: c.evidencia ?? '',
      encaminha: c.encaminha,
    };
  });
}

function todosOsCasos() {
  const ajuste = casosDeAjuste();
  const jaNoAjuste = new Set(ajuste.map((c) => norm(c.pergunta)));
  // O ajuste saiu do banco por área: a mesma pergunta não conta duas vezes.
  const area = casosPorArea().filter((c) => !jaNoAjuste.has(norm(c.pergunta)));
  return [...ajuste, ...casosReservados(), ...area];
}

// ---------------------------------------------------------------------------
// Métricas
// ---------------------------------------------------------------------------

/** Posição (1 = primeiro) do primeiro trecho de um documento esperado, ou null. */
function posicaoDoDocumento(caso, hits) {
  const titulos = new Set(caso.docs.map((a) => norm(TITULO_DE.get(a))));
  const i = hits.findIndex((h) => titulos.has(norm(h.title)));
  return i === -1 ? null : i + 1;
}

/**
 * Idem para a seção esperada. O `heading` do trecho é o prefixo que o fatiador
 * monta: "título do documento › último título de seção".
 */
function posicaoDaSecao(caso, hits) {
  if (caso.secoes.length === 0) return undefined;
  const alvos = caso.secoes.map((s) =>
    norm(`${TITULO_DE.get(s.arquivo)} › ${s.secao}`)
  );
  const i = hits.findIndex((h) => alvos.includes(norm(h.heading)));
  return i === -1 ? null : i + 1;
}

function resumo(linhas, campo, cortes) {
  const medidos = linhas.filter((l) => l[campo] !== undefined);
  const n = medidos.length;
  const saida = { casos: n };
  if (n === 0) return saida;
  for (const k of cortes) {
    const acertos = medidos.filter((l) => l[campo] !== null && l[campo] <= k);
    saida[`acerto_em_${k}`] =
      `${acertos.length}/${n} (${pct(acertos.length, n)})`;
  }
  const mrr =
    medidos.reduce((s, l) => s + (l[campo] ? 1 / l[campo] : 0), 0) / n;
  saida.posicao_reciproca_media = mrr.toFixed(3);
  return saida;
}

const pct = (a, b) => `${((100 * a) / b).toFixed(1)}%`;

function quantis(valores) {
  const v = valores.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (v.length === 0) return null;
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return {
    n: v.length,
    min: v[0].toFixed(3),
    p25: q(0.25).toFixed(3),
    mediana: q(0.5).toFixed(3),
    p75: q(0.75).toFixed(3),
    p90: q(0.9).toFixed(3),
    max: v.at(-1).toFixed(3),
  };
}

function relatorio(linhas, cortes, rotuloDaBusca) {
  const grupos = ['ajuste', 'reservado', 'reservado-gasto', 'area'];
  const saida = { busca: rotuloDaBusca, por_conjunto: {} };
  for (const g of [...grupos, 'todos']) {
    const doGrupo = linhas.filter((l) => g === 'todos' || l.conjunto === g);
    const comDoc = doGrupo.filter((l) => l.docs.length > 0);
    const semDoc = doGrupo.filter((l) => l.docs.length === 0);
    saida.por_conjunto[g] = {
      casos: doGrupo.length,
      por_documento: resumo(comDoc, 'posDoc', cortes),
      por_secao: resumo(comDoc, 'posSecao', cortes),
      sem_documento_esperado: {
        casos: semDoc.length,
        nada_recuperado: semDoc.filter((l) => l.nHits === 0).length,
      },
    };
  }
  const certos = [];
  const errados = [];
  for (const l of linhas) {
    for (const h of l.hits ?? []) {
      if (typeof h.distance !== 'number') continue;
      (h.certo ? certos : errados).push(h.distance);
    }
  }
  saida.distancia = {
    trechos_do_documento_esperado: quantis(certos),
    outros_trechos: quantis(errados),
  };
  return saida;
}

// ---------------------------------------------------------------------------
// Buscas
// ---------------------------------------------------------------------------

function avaliar(caso, hits) {
  const titulos = new Set(caso.docs.map((a) => norm(TITULO_DE.get(a))));
  return {
    id: caso.id,
    conjunto: caso.conjunto,
    pergunta: caso.pergunta,
    docs: caso.docs,
    posDoc: caso.docs.length ? posicaoDoDocumento(caso, hits) : undefined,
    posSecao: posicaoDaSecao(caso, hits),
    nHits: hits.length,
    hits: hits.map((h) => ({
      title: h.title,
      heading: h.heading,
      distance: h.distance ?? null,
      lexical_rank: h.lexical_rank ?? null,
      score: h.score ?? null,
      origin: h.origin ?? null,
      certo: titulos.has(norm(h.title)),
    })),
  };
}

async function buscarReal(consulta, extra) {
  const url = (process.env.ZAPCRM_URL ?? '').replace(/\/+$/, '');
  const chave = process.env.ZAPCRM_PLATFORM_KEY ?? '';
  for (let tentativa = 1; ; tentativa += 1) {
    const r = await fetch(`${url}/api/platform/v1/assistant/knowledge/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${chave}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: consulta,
        plan_code: process.env.ZAPCRM_PLAN_CODE ?? 'professional',
        ...extra,
      }),
      redirect: 'error',
    });
    if (r.status === 429 && tentativa <= 5) {
      const s = Number(r.headers.get('retry-after')) || 30;
      await new Promise((ok) => setTimeout(ok, s * 1000));
      continue;
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      throw new Error(`${r.status} ${j?.error?.code ?? ''}`.trim());
    }
    return j.data;
  }
}

function gravar(pasta, nome, dados) {
  if (!pasta) return;
  mkdirSync(pasta, { recursive: true });
  writeFileSync(path.join(pasta, nome), JSON.stringify(dados, null, 2));
}

async function main() {
  const casos = todosOsCasos();
  const saida = valor('--saida');

  if (tem('--casos')) {
    const cont = {};
    for (const c of casos) {
      cont[c.conjunto] ??= { casos: 0, comDocumento: 0, comSecao: 0 };
      cont[c.conjunto].casos += 1;
      if (c.docs.length) cont[c.conjunto].comDocumento += 1;
      if (c.secoes.length) cont[c.conjunto].comSecao += 1;
      console.log(
        `${c.id.padEnd(5)} ${c.conjunto.padEnd(16)} ${c.docs.join(', ') || '(nenhum)'}  <=  ${c.rotulo}`
      );
    }
    console.log(cont);
    const { trechos } = carregarTrechos();
    const tam = trechos.map((t) => t.content.length);
    console.log({
      fatias: trechos.length,
      caracteres_media: Math.round(tam.reduce((a, b) => a + b, 0) / tam.length),
      caracteres: quantis(tam),
      secoes_distintas: new Set(trechos.map((t) => `${t.arquivo}#${t.heading}`))
        .size,
    });
    return;
  }

  if (tem('--simulada')) {
    const linhas = casos.map((c) =>
      avaliar(
        c,
        buscar(c.consulta, 20).map((h) => ({
          title: h.title,
          heading: h.heading,
          score: h.score,
        }))
      )
    );
    const rel = relatorio(linhas, [5, 20], 'SIMULADA: só por palavras (BM25)');
    gravar(saida, 'simulada.json', { rel, linhas });
    console.log(JSON.stringify(rel, null, 2));
    return;
  }

  if (tem('--real')) {
    if (!process.env.ZAPCRM_URL || !process.env.ZAPCRM_PLATFORM_KEY) {
      console.error('Defina ZAPCRM_URL e ZAPCRM_PLATFORM_KEY.');
      process.exit(1);
    }
    if (!saida) {
      console.error('Informe --saida PASTA (fora do repositório).');
      process.exit(1);
    }
    const intervalo = Number(process.env.ZAPCRM_INTERVALO_MS ?? 2200);
    const passadas = [
      { nome: 'teto-de-producao', extra: {}, cortes: [1, 3, 5] },
    ];
    if (tem('--sem-teto')) {
      passadas.push({
        nome: 'sem-teto',
        extra: { max_distance: 2 },
        cortes: [1, 3, 5],
      });
    }
    if (tem('--em-20')) {
      passadas.push({ nome: 'em-20', extra: { k: 20 }, cortes: [5, 20] });
    }
    for (const passada of passadas) {
      const linhas = [];
      let estado = null;
      for (const c of casos) {
        const d = await buscarReal(c.consulta, passada.extra);
        estado = {
          used_embedding: d.used_embedding,
          embedding_failed: d.embedding_failed,
          knowledge_empty: d.knowledge_empty,
          search_failed: d.search_failed,
          max_distance: d.max_distance,
        };
        if (d.knowledge_empty) {
          console.error('A base está vazia: nada a medir.');
          process.exit(2);
        }
        linhas.push({ ...avaliar(c, d.hits), estado });
        process.stdout.write(
          `\r${passada.nome}: ${linhas.length}/${casos.length}`
        );
        await new Promise((ok) => setTimeout(ok, intervalo));
      }
      const rel = relatorio(linhas, passada.cortes, `REAL (${passada.nome})`);
      rel.sem_embedding = linhas.filter((l) => !l.estado.used_embedding).length;
      gravar(saida, `real-${passada.nome}.json`, { rel, linhas });
      console.log(`\n${JSON.stringify(rel, null, 2)}`);
    }
    return;
  }

  console.error(
    'Use --casos, --simulada ou --real. Veja o cabeçalho do arquivo.'
  );
  process.exit(1);
}

await main();
