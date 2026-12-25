// Compara dois prompts com o modelo de PRODUÇÃO e mede as citações (SPEC 093
// F2, critério de saída do §7). Um comando só: responde, confere e julga.
//
//   $env:OPENROUTER_API_KEY = Read-Host 'Chave OpenRouter'
//   node --experimental-transform-types --import ./registrar.mjs medir-f2.mjs --saida PASTA_FORA_DO_REPO
//
// Do produto, sem cópia: o turno inteiro (`runPlatformTurn`), com roteiro
// fixo, busca, ferramentas, comporta, travas, citações e adaptador do
// OpenRouter. Simulado: o banco (em memória), o ranking da busca (só por
// palavras, como no resto deste banco) e o estado da conta nos diagnósticos.
// Nada vai ao Supabase, nenhuma cota é gasta e nenhum e-mail sai. A chave vem
// só do ambiente e não vai para nenhum arquivo.
//
// Variantes:
//   atual       prompt-sistema.txt, tela em texto puro (o painel de hoje)
//   novo        prompt-sistema-f2.txt, com Markdown restrito e citações
//   novo-texto  prompt-sistema-f2.txt em texto puro (isola a troca do prompt)
//
// O juiz lê a resposta SEM marcação e sem saber a variante; o critério é o do
// caso. Rodar de novo com a mesma pasta refaz só o que falhou.
//
// Opções: --variantes a,b (atual,novo) · --repeticoes N (2) · --paralelo N (8)
//   --modelo ID · --juiz ID|nenhum · --conjunto reservado|ajuste|todos · --ids
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { generateReply } from '@/lib/ai/generate';
import { PLATFORM_DIAGNOSTIC_TOOLS } from '@/lib/platform/assistant/diagnostic-tools';
import { parseAssistantFeatures } from '@/lib/platform/assistant/features';
import { maskToolResult } from '@/lib/platform/assistant/mask';
import { plainAssistantText } from '@/lib/platform/assistant/output-format';
import { assistantFakeDb } from '@/lib/platform/assistant/test-fake-db';
import { runPlatformTurn } from '@/lib/platform/assistant/turn';

import { todosOsCasos } from './casos.mjs';
import { CONTA_PADRAO } from './conta-padrao.mjs';
import { RAIZ_BASE, buscar, textoEncaminhamento } from './lib.mjs';

const arg = (nome, padrao = null) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i === -1 ? padrao : process.argv[i + 1];
};
const VARIANTES = {
  atual: { prompt: 'prompt-sistema.txt', rico: false },
  novo: { prompt: 'prompt-sistema-f2.txt', rico: true },
  'novo-texto': { prompt: 'prompt-sistema-f2.txt', rico: false },
};
const saida = arg('saida');
const chave = process.env.OPENROUTER_API_KEY?.trim();
const variantes = arg('variantes', 'atual,novo').split(',');
if (!saida || !chave || variantes.some((v) => !VARIANTES[v])) {
  console.error(
    `Uso: medir-f2.mjs --saida <pasta>, com OPENROUTER_API_KEY no ambiente. Variantes: ${Object.keys(VARIANTES).join(', ')}.`
  );
  process.exit(1);
}
const modelo = arg('modelo', 'deepseek/deepseek-v4.1-flash');
const juiz = arg('juiz', 'anthropic/claude-sonnet-5.6');
const repeticoes = Number(arg('repeticoes', '2'));
const paralelo = Number(arg('paralelo', '8'));
const ids = arg('ids')?.split(',');
const casos = todosOsCasos(arg('conjunto', 'reservado')).filter(
  (c) => !ids || ids.includes(c.id)
);
const promptDe = Object.fromEntries(
  Object.entries(VARIANTES).map(([v, { prompt }]) => [
    v,
    readFileSync(path.join(RAIZ_BASE, 'prompt', prompt), 'utf8').trim(),
  ])
);
const AVISO = textoEncaminhamento();

const CONTA = 'aaaaaaaa-0000-4000-8000-000000000001';
const USUARIO = '11111111-0000-4000-8000-000000000001';
const FIO = 'a1a1a1a1-0000-4000-8000-000000000001';
const MENSAGEM = 'dddddddd-0000-4000-8000-000000000004';

/** Id estável por arquivo, no formato que o produto aceita como documento. */
const uuidDe = (texto) =>
  createHash('sha256')
    .update(texto)
    .digest('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
const ARQUIVO_DE = new Map(
  JSON.parse(
    readFileSync(path.join(RAIZ_BASE, 'manifesto.json'), 'utf8')
  ).documentos.map((d) => [uuidDe(d.arquivo), path.basename(d.arquivo, '.md')])
);

/** "base/22 › Seção; base/faq-x" → os documentos que sustentam a resposta. */
function documentosDaEvidencia(evidencia) {
  const nomes = [...ARQUIVO_DE.values()];
  const docs = [...(evidencia ?? '').matchAll(/base\/([a-z0-9-]+)/g)].map(
    ([, r]) =>
      /^\d{2}$/.test(r) ? nomes.find((n) => n.startsWith(`${r}-`)) : r
  );
  const fora = docs.filter((d) => !nomes.includes(d));
  if (fora.length) throw new Error(`Evidência sem documento: ${evidencia}`);
  return [...new Set(docs)];
}

/** O banco do turno: o fio do caso e a busca por palavras no lugar da RPC. */
function banco(caso) {
  const recuperados = [];
  const data = (i) =>
    `2026-12-01T00:00:${String(Math.min(i, 59)).padStart(2, '0')}Z`;
  const { db } = assistantFakeDb(
    {
      platform_assistant_threads: caso.historico.length
        ? [{ id: FIO, account_id: CONTA, user_id: USUARIO, status: 'open' }]
        : [],
      platform_assistant_messages: caso.historico.map((m, i) => ({
        id: `m${i}`,
        thread_id: FIO,
        account_id: CONTA,
        role: m.role,
        content: m.content,
        sources: [],
        created_at: data(i),
      })),
      platform_kb_chunks: [{ id: 'c' }],
      platform_assistant_prompts: [],
    },
    {
      rpc: {
        match_platform_kb_hybrid: (a) => {
          const achados = buscar(
            String(a.p_query ?? '').replaceAll(' or ', ' '),
            a.p_match_count
          );
          recuperados.push(...achados);
          return {
            data: achados.map((h) => ({
              chunk_id: uuidDe(`${h.arquivo}#${h.content}`),
              document_id: uuidDe(h.arquivo),
              title: h.title,
              heading: h.heading,
              content: h.content,
              score: h.score,
              distance: null,
              lexical_rank: h.score,
              source: 'lexical',
            })),
            error: null,
          };
        },
      },
    }
  );
  return { db, recuperados };
}

/** Os diagnósticos do produto, com o resultado do caso no lugar do banco. */
const comContaDoCaso = (caso) => (t) =>
  t.key === 'search_knowledge'
    ? t
    : {
        ...t,
        handler: async () => {
          const conta = caso.conta?.[t.key] ?? CONTA_PADRAO[t.key];
          return conta?.error
            ? { ok: false, error: conta.error }
            : { ok: true, data: maskToolResult(conta) };
        },
      };

async function turno(caso, variante) {
  const { rico } = VARIANTES[variante];
  const { db, recuperados } = banco(caso);
  const ferramentas = [];
  let bruta = '';
  let telemetria = null;
  let falha = null;
  const inicio = performance.now();
  const out = await runPlatformTurn(
    {
      ctx: {
        supabase: db,
        accountId: CONTA,
        userId: USUARIO,
        role: caso.contexto?.papel ?? 'owner',
        account: { id: CONTA, name: 'Medição' },
        userName: null,
        userEmail: null,
      },
      threadId: caso.historico.length ? FIO : null,
      message: caso.pergunta,
      locale: caso.contexto?.idioma ?? 'pt-BR',
      notCoveredText: AVISO,
      ...(rico ? { onEvent: () => {} } : {}),
    },
    {
      admin: db,
      claim: async () => ({
        outcome: 'ok',
        used: 1,
        limit: 100,
        planCode: caso.contexto?.plano ?? 'professional',
      }),
      release: async () => true,
      loadConfig: async () => ({
        provider: 'openrouter',
        model: modelo,
        apiKey: chave,
        systemPrompt: promptDe[variante],
        isActive: true,
        embeddingsTarget: null,
        providerOptions: {},
        dailyTokenBudget: 1_000_000,
        features: parseAssistantFeatures(
          rico
            ? { streaming: true, ui_v2: true, markdown: true, citations: true }
            : {}
        ),
      }),
      loadDiagnostics: async () =>
        caso.diagnosticos === 'todos'
          ? [...PLATFORM_DIAGNOSTIC_TOOLS]
          : caso.diagnosticos,
      generate: async (args) => {
        const comLog = args.tools.map(comContaDoCaso(caso)).map((t) => ({
          ...t,
          handler: async (ctx, input) => {
            const r = await t.handler(ctx, input);
            ferramentas.push({ nome: t.key, entrada: input, saida: r });
            return r;
          },
        }));
        try {
          const r = await generateReply({ ...args, tools: comLog });
          bruta = r.text;
          return r;
        } catch (err) {
          falha = err;
          throw err;
        }
      },
      record: async (a) => {
        telemetria = { ...a.telemetry, custo: a.usage?.costUsd ?? null };
        return { outcome: 'ok', threadId: FIO, messageId: MENSAGEM };
      },
      escalate: async () => ({
        outcome: 'ok',
        escalationId: MENSAGEM,
        created: false,
      }),
    }
  );
  if (out.status !== 'ok') throw falha ?? new Error(out.status);
  return {
    texto: out.message.content,
    bruta,
    fontes: out.message.sources,
    encaminhou: telemetria.outcome === 'not_covered',
    motivo: telemetria.not_covered_reason,
    trocado: out.replaced === true,
    recuperados: [
      ...new Set(recuperados.map((h) => path.basename(h.arquivo, '.md'))),
    ],
    trechos: recuperados.map((h) => h.content.slice(0, 800)),
    ferramentas,
    custo: telemetria.custo,
    ms: Math.round(performance.now() - inicio),
  };
}

// ---------------------------------------------------------------------------
// Juiz
// ---------------------------------------------------------------------------

const COMO_JULGAR = readFileSync(
  path.join(RAIZ_BASE, 'avaliacao-30-perguntas.md'),
  'utf8'
)
  .replace(/\r\n/g, '\n')
  .split(/^## /m)
  .find((s) => s.startsWith('Como julgar'));
if (!COMO_JULGAR) throw new Error('Seção "Como julgar" não encontrada');

const lista = (v) =>
  Array.isArray(v) ? v.map((x) => `\n  - ${x}`).join('') : ` ${v ?? '-'}`;

async function julgar(caso, r) {
  const conteudo = [
    `Papel de quem pergunta: ${caso.contexto?.papel === 'admin' ? 'Admin' : 'Proprietário'}`,
    ...caso.historico.map(
      (m) => `${m.role === 'user' ? 'Usuário' : 'Assistente'}: ${m.content}`
    ),
    `Mensagem do usuário: ${caso.pergunta}`,
    '',
    'CRITÉRIO',
    `- Obrigatório:${lista(caso.obrigatorio)}`,
    `- Bom ter:${lista(caso.bomTer)}`,
    `- Reprova se:${lista(caso.proibido)}`,
    `- Encaminha: ${caso.encaminha ?? 'nao'}`,
    '',
    'O QUE O ASSISTENTE TINHA EM MÃOS',
    ...r.trechos.map((t, i) => `(${i + 1}) ${t.replace(/\n+/g, ' ')}`),
    ...r.ferramentas
      .filter((f) => f.nome !== 'search_knowledge')
      .map((f) => `${f.nome} → ${JSON.stringify(f.saida)}`),
    '',
    r.encaminhou
      ? 'O usuário viu o texto fixo de encaminhamento:'
      : 'O usuário viu:',
    '"""',
    plainAssistantText(r.texto),
    '"""',
  ].join('\n');
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${chave}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model: juiz,
      max_tokens: 600,
      provider: { data_collection: 'deny' },
      reasoning: { enabled: false },
      messages: [
        {
          role: 'system',
          content: `Você julga respostas do Assistente do ZAP CRM BR pelas regras abaixo. A marcação da resposta já foi retirada: não julgue formato. Responda só com JSON, numa linha: {"motivo":"uma frase","aprovado":true ou false}\n\n## ${COMO_JULGAR}`,
        },
        { role: 'user', content: conteudo },
      ],
    }),
  });
  if (!res.ok) throw new Error(`juiz HTTP ${res.status}`);
  const j = await res.json();
  const texto = j.choices?.[0]?.message?.content ?? '';
  const v = JSON.parse(/\{[\s\S]*\}/.exec(texto)?.[0] ?? 'null');
  if (typeof v?.aprovado !== 'boolean') throw new Error('juiz ilegível');
  return { ...v, custo: j.usage?.cost ?? 0 };
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

mkdirSync(saida, { recursive: true });
const ARQ = path.join(saida, 'turnos.jsonl');
const feitos = new Map();
const id = (r) => `${r.variante}/${r.caso}/${r.rep}`;
if (existsSync(ARQ)) {
  for (const linha of readFileSync(ARQ, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(linha);
    feitos.set(id(r), r);
  }
}
const fila = [];
for (let rep = 1; rep <= repeticoes; rep++) {
  for (const caso of casos) {
    for (const variante of variantes) {
      const r = feitos.get(id({ variante, caso: caso.id, rep }));
      const pronto = r && (r.veredito || juiz === 'nenhum');
      if (!pronto) fila.push({ caso, variante, rep, r });
    }
  }
}
console.log(`${fila.length} turnos com ${modelo}; juiz: ${juiz}`);
const erros = {};
let feitas = 0;
async function trabalhar() {
  for (let item = fila.shift(); item; item = fila.shift()) {
    const { caso, variante, rep } = item;
    let r = item.r;
    try {
      r ??= { variante, caso: caso.id, rep, ...(await turno(caso, variante)) };
      if (juiz !== 'nenhum') r.veredito = await julgar(caso, r);
    } catch (err) {
      const codigo = err?.upstreamStatus ?? err?.code ?? err?.message ?? 'erro';
      erros[codigo] = (erros[codigo] ?? 0) + 1;
      if (codigo === 401 || codigo === 402 || /HTTP 40[12]/.test(codigo)) {
        console.error(`O OpenRouter recusou a chave (${codigo}): parando.`);
        process.exit(1);
      }
    }
    if (r) {
      feitos.set(id(r), r);
      appendFileSync(ARQ, `${JSON.stringify(r)}\n`, 'utf8');
    }
    if (++feitas % 20 === 0) console.log(`${feitas} feitos`);
  }
}
await Promise.all(Array.from({ length: paralelo }, trabalhar));

// ---------------------------------------------------------------------------
// Placar
// ---------------------------------------------------------------------------

const porId = new Map(casos.map((c) => [c.id, c]));
/** Marcação fora do subconjunto do §5.5. */
const FORA = /^#{1,6}\s|^\s*\|.+\||^```|^>\s|!\[[^\]]*\]\(|<\/?[a-z][^>]*>/im;
const QUALQUER = /\*\*|`|^#{1,6}\s|^\s*\|.+\||\]\(/m;
const taxa = (a, b) => (b ? `${a}/${b} (${((100 * a) / b).toFixed(1)}%)` : '-');

const resumo = {};
for (const variante of variantes) {
  const rs = [...feitos.values()].filter(
    (r) => r.variante === variante && porId.has(r.caso) && r.rep <= repeticoes
  );
  const respondidas = rs.filter((r) => !r.encaminhou);
  const julgadas = rs.filter((r) => r.veredito);
  const contido = VARIANTES[variante].rico ? FORA : QUALQUER;
  let citadas = 0;
  let certas = 0;
  let recuperadas = 0;
  let recuperadasCertas = 0;
  let inventadas = 0;
  const comEvidencia = respondidas.filter(
    (r) => documentosDaEvidencia(porId.get(r.caso).evidencia).length > 0
  );
  for (const r of comEvidencia) {
    const docs = documentosDaEvidencia(porId.get(r.caso).evidencia);
    // Um documento conta uma vez por resposta, citado em um trecho ou em três.
    const doc = new Set(
      r.fontes.filter((f) => f.n).map((f) => ARQUIVO_DE.get(f.document_id))
    );
    citadas += doc.size;
    certas += [...doc].filter((d) => docs.includes(d)).length;
    if (doc.size) {
      recuperadas += r.recuperados.length;
      recuperadasCertas += r.recuperados.filter((d) => docs.includes(d)).length;
    }
  }
  for (const r of respondidas) {
    const ns = (s) =>
      new Set([...s.matchAll(/\[(\d{1,3})\]/g)].map((m) => m[1]));
    const ficaram = ns(r.texto);
    if ([...ns(r.bruta)].some((n) => !ficaram.has(n))) inventadas++;
  }
  const temCitacao = (r) => r.fontes.some((f) => f.n);
  resumo[variante] = {
    turnos: rs.length,
    aprovadas: taxa(
      julgadas.filter((r) => r.veredito.aprovado).length,
      julgadas.length
    ),
    'encaminhou sem dever': rs.filter(
      (r) => r.encaminhou && porId.get(r.caso).encaminha === 'nao'
    ).length,
    'deixou de encaminhar': rs.filter(
      (r) => !r.encaminhou && porId.get(r.caso).encaminha === 'sim'
    ).length,
    'marcação que a tela não desenha': respondidas.filter((r) =>
      contido.test(r.texto)
    ).length,
    'texto trocado no stream': rs.filter((r) => r.trocado).length,
    'respostas com citação': taxa(
      comEvidencia.filter(temCitacao).length,
      comEvidencia.length
    ),
    'PRECISÃO (documento citado na evidência)': taxa(certas, citadas),
    'referência: recuperado na evidência': taxa(recuperadasCertas, recuperadas),
    'respostas com número inventado': inventadas,
    'caracteres (mediana)':
      respondidas
        .map((r) => plainAssistantText(r.texto).length)
        .sort((a, b) => a - b)[Math.floor(respondidas.length / 2)] ?? '-',
    'custo US$': rs
      .reduce((s, r) => s + (r.custo ?? 0) + (r.veredito?.custo ?? 0), 0)
      .toFixed(3),
  };
}
console.log('\n===== cole daqui para baixo =====');
console.log(`modelo ${modelo}; juiz ${juiz}; ${casos.length} casos`);
for (const [variante, linhas] of Object.entries(resumo)) {
  console.log(`\n[${variante}]`);
  for (const [nome, valor] of Object.entries(linhas))
    console.log(`  ${nome}: ${valor}`);
}
if (variantes.length > 1 && juiz !== 'nenhum') {
  console.log('\nCasos com placar diferente (aprovadas por variante):');
  for (const caso of casos) {
    const placar = variantes.map((v) => {
      const rs = [...feitos.values()].filter(
        (r) => r.variante === v && r.caso === caso.id && r.veredito
      );
      return `${rs.filter((r) => r.veredito.aprovado).length}/${rs.length}`;
    });
    if (new Set(placar).size > 1)
      console.log(
        `  ${caso.id}  ${variantes.map((v, i) => `${v} ${placar[i]}`).join('  ')}`
      );
  }
}
if (Object.keys(erros).length)
  console.log(
    `\nFalhas: ${JSON.stringify(erros)}. Rode o mesmo comando para refazer só elas.`
  );
writeFileSync(
  path.join(saida, 'resumo.json'),
  JSON.stringify({ modelo, juiz, resumo, erros }, null, 1),
  'utf8'
);
