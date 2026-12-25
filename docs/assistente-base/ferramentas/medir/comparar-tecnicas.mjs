// Compara as técnicas candidatas da SPEC 093 F4 (§5.10) com a linha de base,
// fora de produção: um Postgres local com pgvector roda o TEXTO REAL da RPC
// `match_platform_kb_hybrid` (tirado da migração 115) sobre fatias e vetores
// preparados por `preparar-vetores.mjs`.
//
//   docker run -d --name spec093-f4-pg -e POSTGRES_HOST_AUTH_METHOD=trust pgvector/pgvector:pg17 -c shared_buffers=2GB -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_wal_size=4GB
//   node --import ./registrar.mjs comparar-tecnicas.mjs --vetores PASTA [--variantes base,r2-junta-900] [--saida PASTA]
//   ... --so-palavras    sem vetores: só a metade por palavras (não é a busca do produto)
//   ... --conferir       compara a variante `base` com a linha de base medida em produção
//
// O contêiner não publica porta e não guarda nada que precise ficar: apague com
// `docker rm -f spec093-f4-pg`. Diferenças para a produção: a busca vetorial é
// exata (sem o índice HNSW) e o id das fatias é outro, o que só decide empate.
// Por isso cada variante roda com três sorteios de id (`EMPATES`).
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildLexicalQuery } from '@/lib/ai/query';

import {
  avaliar,
  norm,
  relatorio,
  todosOsCasos,
} from './casos-recuperacao.mjs';
import { RAIZ_BASE } from './lib.mjs';
import {
  ARQUIVO_PERGUNTAS,
  ARQUIVO_REESCRITAS,
  ARQUIVO_VETORES,
  lerLinhas,
} from './preparar-vetores.mjs';
import { VARIANTES, hash } from './variantes.mjs';

const CONTEINER = 'spec093-f4-pg';
const EMPATES = [1, 2, 3];
/** Bancos ao mesmo tempo; cada um ocupa um núcleo. */
const PARALELO = 12;
const MODELO = 'text-embedding-3-small';
/** `EXCERPT_MAX` de compose.ts: o que passa disso não chega ao prompt. */
const TETO_DO_TRECHO = 1200;
const MIGRACOES = path.resolve(RAIZ_BASE, '../../supabase/migrations');

const args = process.argv.slice(2);
const tem = (f) => args.includes(f);
const valor = (f) => (tem(f) ? args[args.indexOf(f) + 1] : null);

function trecho(arquivo, inicio, fim) {
  const sql = readFileSync(path.join(MIGRACOES, arquivo), 'utf8').replace(
    /\r\n/g,
    '\n'
  );
  const a = sql.indexOf(inicio);
  const b = sql.indexOf(fim, a);
  if (a === -1 || b === -1)
    throw new Error(`${arquivo}: "${inicio}" não achado`);
  return sql.slice(a, b + fim.length);
}

const UNACCENT = trecho(
  '104_ai_knowledge_hybrid.sql',
  'CREATE OR REPLACE FUNCTION public.ai_unaccent',
  '$$;'
);
const RPC = trecho(
  '115_platform_assistant.sql',
  'CREATE OR REPLACE FUNCTION public.match_platform_kb_hybrid',
  '\n$$;'
);

function psql(banco, sql) {
  return new Promise((ok, falha) => {
    const p = spawn('docker', [
      'exec',
      '-i',
      CONTEINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      banco,
      '-X',
      '-q',
      '-A',
      '-t',
      '-v',
      'ON_ERROR_STOP=1',
    ]);
    const saida = [];
    let erro = '';
    p.stdout.on('data', (d) => saida.push(d));
    p.stderr.on('data', (d) => (erro += d));
    p.on('error', falha);
    p.on('close', (c) =>
      c === 0
        ? ok(Buffer.concat(saida).toString('utf8'))
        : falha(new Error(erro.slice(0, 2000)))
    );
    p.stdin.on('error', () => {});
    p.stdin.end(sql);
  });
}

const copia = (v) =>
  v === null || v === undefined
    ? '\\N'
    : String(v)
        .replace(/\\/g, '\\\\')
        .replace(/\t/g, '\\t')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r');

function literal({ v }) {
  const b = Buffer.from(v, 'base64');
  return `[${new Float32Array(b.buffer, b.byteOffset, b.length / 4).join(',')}]`;
}

/** Hash do texto, que é a chave do vetor; nulo na medida só por palavras. */
function chaveDoVetor(vetores, texto) {
  if (tem('--so-palavras')) return null;
  const id = hash(texto);
  if (!vetores.has(id)) {
    throw new Error('falta vetor: rode preparar-vetores.mjs de novo');
  }
  return id;
}

/** O id sozinho repete: `A10` existe no ajuste e nos casos da área A. */
const chaveDe = (c) => `${c.conjunto}:${c.id}`;

const uuid = (texto) => `md5('${texto}')::uuid`;

/** Banco modelo: extensões e todos os vetores, carregados uma vez só. */
function sqlDoModelo(vetores) {
  return `
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE TABLE vetores (id text PRIMARY KEY, v vector(1536));
COPY vetores FROM stdin;
${[...vetores.values()].map((j) => `${j.id}\t${literal(j)}\n`).join('')}\\.
ANALYZE;
`;
}

function sqlDoBanco(fatias, colunas, vetores, perguntas, casos) {
  const docs = [...new Map(fatias.map((f) => [f.arquivo, f.titulo]))];
  const linhas = fatias.map((f) =>
    [
      f.arquivo,
      f.indice,
      f.content,
      f.heading,
      f.titulo,
      f.heading.startsWith(`${f.titulo} › `)
        ? f.heading.slice(f.titulo.length + 3)
        : null,
      perguntas?.get(hash(f.content))?.perguntas ?? null,
      chaveDoVetor(vetores, f.content),
    ]
      .map(copia)
      .join('\t')
  );
  const consultas = casos.map((c) => {
    const q = c.consulta.trim();
    return [chaveDe(c), buildLexicalQuery(q), chaveDoVetor(vetores, q)]
      .map(copia)
      .join('\t');
  });
  return `
${UNACCENT}
CREATE TABLE platform_kb_documents (
  id uuid PRIMARY KEY, title text, is_enabled boolean DEFAULT true,
  status text DEFAULT 'ready', audience text[] DEFAULT '{all}');
CREATE TABLE platform_kb_chunks (
  id uuid, arquivo text, chunk_index integer, content text, heading text,
  titulo text, secao text, perguntas text, embedding vector(1536),
  embedding_model text DEFAULT '${MODELO}', document_id uuid,
  fts tsvector GENERATED ALWAYS AS (${colunas.fts}) STORED,
  fts_pt tsvector GENERATED ALWAYS AS (${colunas.fts_pt}) STORED);
-- Vetor na própria página: sem descompactar 950 vetores a cada consulta.
ALTER TABLE platform_kb_chunks ALTER COLUMN embedding SET STORAGE PLAIN;
CREATE TABLE lidas (arquivo text, chunk_index integer, content text, heading text,
  titulo text, secao text, perguntas text, vetor text);
CREATE TABLE consultas (id text, palavras text, vetor text);
${RPC}
COPY lidas FROM stdin;
${linhas.join('\n')}
\\.
COPY consultas FROM stdin;
${consultas.join('\n')}
\\.
INSERT INTO platform_kb_documents (id, title) VALUES
${docs.map(([a, t]) => `(${uuid(a)}, '${t.replace(/'/g, "''")}')`).join(',\n')};
INSERT INTO platform_kb_chunks (arquivo, chunk_index, content, heading, titulo, secao, perguntas, embedding, document_id)
SELECT arquivo, chunk_index, content, heading, titulo, secao, perguntas, v.v, md5(arquivo)::uuid
  FROM lidas LEFT JOIN vetores v ON v.id = lidas.vetor;
UPDATE consultas c SET vetor = v.v::text FROM vetores v WHERE v.id = c.vetor;
-- Só velocidade: sem isto o planejador erra a conta do filtro por modelo e cai
-- em laço aninhado com ordenação em disco (0,2 s por consulta).
CREATE STATISTICS por_modelo ON (regexp_replace(COALESCE(embedding_model, ''), '^openai/', '')), (embedding_model || '') FROM platform_kb_chunks;
SET work_mem = '64MB';
ANALYZE;
`;
}

function sqlDaBusca(nome, v) {
  return EMPATES.map(
    (s) => `
UPDATE platform_kb_chunks SET id = md5('${s}' || arquivo || chunk_index)::uuid;
SELECT json_build_object('v', '${nome}', 's', ${s}, 'q', q.id, 'h', (
  SELECT COALESCE(json_agg(json_build_object('a', c.arquivo, 'i', c.chunk_index,
           'd', r.distance, 'l', r.lexical_rank, 'p', r.score, 'o', r.source)
           ORDER BY r.score DESC, r.distance ASC NULLS LAST, r.chunk_id), '[]')
    FROM match_platform_kb_hybrid(q.palavras, q.vetor, '${MODELO}', ${v.k}, ${v.teto}, 'professional') r
    JOIN platform_kb_chunks c ON c.id = r.chunk_id))
  FROM consultas q;`
  ).join('\n');
}

const media = (ns) => ns.reduce((a, b) => a + b, 0) / ns.length;
const taxa = (linhas, campo, k) => {
  const m = linhas.filter((l) => l[campo] !== undefined);
  return { n: m.length, ok: m.filter((l) => l[campo] && l[campo] <= k).length };
};

/** As linhas de uma variante num sorteio, no formato de `avaliar`. */
function pontuar(fatias, porCaso, casos) {
  const de = new Map(fatias.map((f) => [`${f.arquivo}#${f.indice}`, f]));
  return casos.map((caso) => {
    const hits = porCaso.get(chaveDe(caso)).map((h) => {
      const f = de.get(`${h.a}#${h.i}`);
      return {
        fatia: `${h.a}#${h.i}`,
        title: f.titulo,
        heading: f.heading,
        distance: h.d,
        lexical_rank: h.l,
        score: h.p,
        origin: h.o,
        secoes: f.secoes,
        tamanho: Math.min(f.content.length, TETO_DO_TRECHO),
      };
    });
    const linha = avaliar(caso, hits);
    // O título da seção não basta: seção longa vira mais de uma fatia.
    linha.hits.forEach((h, n) => (h.fatia = hits[n].fatia));
    if (caso.secoes.length > 0) {
      // Fatia juntada traz mais de uma seção: vale qualquer uma delas.
      const alvos = caso.secoes.map((s) => norm(s.secao));
      const i = hits.findIndex(
        (h, n) =>
          linha.hits[n].certo &&
          h.secoes.some((s) =>
            alvos.includes(norm(s.slice(h.title.length + 3)))
          )
      );
      linha.posSecao = i === -1 ? null : i + 1;
    }
    linha.caracteres = hits.reduce((s, h) => s + h.tamanho, 0);
    return linha;
  });
}

function conferir(linhas) {
  const real = new Map(
    JSON.parse(
      readFileSync(
        path.join(RAIZ_BASE, 'avaliacao', 'linha-de-base-2026-12-24.json'),
        'utf8'
      )
    ).casos.map((c) => [chaveDe(c), c])
  );
  let iguais = 0;
  const difs = [];
  for (const l of linhas) {
    const r = real.get(chaveDe(l))?.teto;
    if (!r) continue;
    const doc = l.posDoc ?? null;
    const ok = doc === r.documento && l.nHits === r.trechos;
    if (ok) iguais += 1;
    else difs.push(`${chaveDe(l)}: réplica ${doc}, produção ${r.documento}`);
  }
  console.log(
    `\nréplica × produção (documento): ${iguais}/${linhas.length} casos na mesma posição`
  );
  if (difs.length) console.log(difs.join('\n'));
}
async function main() {
  const pasta = valor('--vetores');
  if (!pasta && !tem('--so-palavras')) {
    console.error(
      'Informe --vetores PASTA (de preparar-vetores.mjs) ou --so-palavras.'
    );
    process.exit(1);
  }
  const vetores = pasta
    ? lerLinhas(path.join(pasta, ARQUIVO_VETORES))
    : new Map();
  const perguntas = pasta
    ? lerLinhas(path.join(pasta, ARQUIVO_PERGUNTAS))
    : new Map();
  const reescritas = pasta
    ? lerLinhas(path.join(pasta, ARQUIVO_REESCRITAS))
    : new Map();
  const nomes = (
    valor('--variantes') ?? Object.keys(VARIANTES).join(',')
  ).split(',');
  if (!nomes.includes('base')) nomes.unshift('base');
  const casos = todosOsCasos();

  const prontas = new Map();
  const respostas = new Map();
  const fila = [];
  for (const nome of nomes) {
    const v = VARIANTES[nome];
    if (!v) throw new Error(`variante desconhecida: ${nome}`);
    const fatias = v.fatias();
    const sem = v.perguntas
      ? fatias.filter((f) => !perguntas.has(hash(f.content))).length
      : 0;
    if (sem > 0) {
      console.log(`${nome}: pulada, faltam perguntas de ${sem} fatias`);
      continue;
    }
    if (v.reescrita && reescritas.size === 0) {
      console.log(`${nome}: pulada, rode reordenar.mjs antes`);
      continue;
    }
    prontas.set(nome, fatias);
    fila.push(nome);
  }

  const modelo = `m_${process.pid}_modelo`;
  await psql('postgres', `CREATE DATABASE ${modelo};`);
  await psql(modelo, sqlDoModelo(vetores));

  // Um banco por variante: rodam em paralelo sem dividir os ids sorteados.
  const operario = async () => {
    for (let nome = fila.shift(); nome; nome = fila.shift()) {
      const v = VARIANTES[nome];
      const banco = `m_${process.pid}_${nome.replace(/\W/g, '_')}`;
      await psql(
        'postgres',
        `CREATE DATABASE ${banco} TEMPLATE ${modelo} STRATEGY file_copy;`
      );
      try {
        const sql =
          sqlDoBanco(
            prontas.get(nome),
            v.colunas,
            vetores,
            v.perguntas ? perguntas : null,
            v.reescrita
              ? casos.map((c) => ({
                  ...c,
                  consulta: reescritas.get(chaveDe(c))?.consulta ?? c.consulta,
                }))
              : casos
          ) + sqlDaBusca(nome, v);
        for (const linha of (await psql(banco, sql)).split('\n')) {
          if (!linha.startsWith('{')) continue;
          const j = JSON.parse(linha);
          const id = `${j.v}|${j.s}`;
          if (!respostas.has(id)) respostas.set(id, new Map());
          respostas.get(id).set(j.q, j.h);
        }
      } finally {
        await psql('postgres', `DROP DATABASE ${banco} WITH (FORCE);`);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: PARALELO }, operario));
  } finally {
    await psql('postgres', `DROP DATABASE ${modelo} WITH (FORCE);`);
  }

  const medidas = new Map();
  for (const nome of nomes) {
    if (!respostas.has(`${nome}|1`)) continue;
    medidas.set(
      nome,
      EMPATES.map((s) =>
        pontuar(prontas.get(nome), respostas.get(`${nome}|${s}`), casos)
      )
    );
  }

  const base = medidas.get('base');
  const tabela = [];
  for (const [nome, sorteios] of medidas) {
    const v = VARIANTES[nome];
    const linhas = sorteios[0];
    const grupo = (g) => (l) =>
      l.docs.length > 0 &&
      (g === 'resto' ? l.conjunto !== 'reservado' : l.conjunto === g);
    const faixa = (filtro, campo, k) => {
      const oks = sorteios.map((ls) => taxa(ls.filter(filtro), campo, k));
      const a = Math.min(...oks.map((o) => o.ok));
      const b = Math.max(...oks.map((o) => o.ok));
      return `${a === b ? a : `${a}–${b}`}/${oks[0].n}`;
    };
    const comDoc = linhas.filter((l) => l.docs.length > 0);
    const semDoc = linhas.filter((l) => l.docs.length === 0);
    const antes = new Map(base[0].map((l) => [chaveDe(l), l]));
    const mudou = (de, para) =>
      comDoc
        .filter(
          (l) => !!antes.get(chaveDe(l)).posDoc === de && !!l.posDoc === para
        )
        .map(chaveDe);
    tabela.push({
      variante: nome,
      'reservado doc': faixa(grupo('reservado'), 'posDoc', v.k),
      'reservado seção': faixa(grupo('reservado'), 'posSecao', v.k),
      'demais doc': faixa(grupo('resto'), 'posDoc', v.k),
      'todos doc': faixa((l) => l.docs.length > 0, 'posDoc', v.k),
      MRR: media(comDoc.map((l) => (l.posDoc ? 1 / l.posDoc : 0))).toFixed(3),
      'sem doc: vazios': `${semDoc.filter((l) => l.nHits === 0).length}/${semDoc.length}`,
      'caract./turno': Math.round(media(linhas.map((l) => l.caracteres))),
      fatias: prontas.get(nome).length,
    });
    if (nome !== 'base') {
      const ganhos = mudou(false, true);
      const perdas = mudou(true, false);
      console.log(
        `${nome}: ganha ${ganhos.length} [${ganhos}], perde ${perdas.length} [${perdas}]`
      );
    }
  }
  console.table(tabela);
  if (tem('--conferir')) conferir(base[0]);

  const saida = valor('--saida');
  if (saida) {
    mkdirSync(saida, { recursive: true });
    writeFileSync(
      path.join(saida, 'comparacao.json'),
      JSON.stringify(
        {
          tabela,
          detalhe: Object.fromEntries(
            [...medidas].map(([n, s]) => [
              n,
              {
                resumo: relatorio(
                  s[0],
                  [1, 3, 5, VARIANTES[n].k],
                  `RÉPLICA (${n})`
                ),
                linhas: s[0],
              },
            ])
          ),
        },
        null,
        1
      )
    );
  }
}

await main();
