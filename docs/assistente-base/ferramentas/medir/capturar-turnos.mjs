// Grava o que o modelo REAL escreve em cada turno do Assistente, fragmento a
// fragmento e com o tempo de cada um, para comparar comportas de stream fora do
// produto (SPEC 093 §5.2). Não usa a cota do Assistente, não grava nada no
// banco e não manda e-mail de encaminhamento.
//
//   $env:OPENROUTER_API_KEY = Read-Host 'Chave OpenRouter'
//   node --experimental-transform-types --import ./registrar.mjs capturar-turnos.mjs --saida PASTA_FORA_DO_REPO
//
// Depois: o mesmo comando com `comportas.mjs PASTA`
//
// Do produto, sem cópia: o prompt do turno, o laço de ferramentas, o adaptador
// do OpenRouter e a definição de `search_knowledge`. Simulado: a busca (só por
// palavras, como no resto deste banco). A chave vem só do ambiente e não vai
// para nenhum arquivo.
//
// Opções:
//   --modelo <id>          padrão deepseek/deepseek-v4.1-flash (o de produção)
//   --variantes a,b        padrão: todas as quatro (abaixo)
//   --repeticoes N         padrão 2
//   --conjunto ajuste|reservado|todos   padrão todos
//   --ids A01,R03          só estes casos
//   --paralelo N           padrão 4
//   --diagnosticos todos   padrão nenhum (como está em produção)
//
//   --busca ARQUIVO        `comparacao.json` de comparar-tecnicas.mjs: os trechos do
//                          prompt vêm da réplica da busca real, não da por palavras
//
// Variantes: `vazio` (produção hoje, sem prompt no console), `prompt` (com o
// prompt medido), e as mesmas duas com o REFORÇO abaixo no roteiro fixo. Só com
// `--busca`: `trechos-5` e `trechos-10` (SPEC 093 F4), com o prompt medido e o
// resultado das variantes `base` e `r3-k10` da réplica.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { generateReply } from '@/lib/ai/generate';
import { PLATFORM_SCAFFOLD } from '@/lib/platform/assistant/compose';
import {
  PLATFORM_TURN_MAX_STEPS,
  PLATFORM_TURN_MAX_TOOL_CALLS,
} from '@/lib/platform/assistant/limits';
import {
  maskAssistantText,
  maskToolResult,
} from '@/lib/platform/assistant/mask';
import { PLATFORM_DIAGNOSTIC_TOOLS } from '@/lib/platform/assistant/diagnostic-tools';
import { buildPlatformTools } from '@/lib/platform/assistant/tools';

import { todosOsCasos } from './casos.mjs';
import { CONTA_PADRAO } from './conta-padrao.mjs';
import { RAIZ_BASE, buscar, montarTurno } from './lib.mjs';
import { lerReplica } from './replica.mjs';

/**
 * Candidato ao roteiro fixo (`compose.ts`). Medido em 2026-12-25 e NÃO
 * adotado: com o prompt e a comporta segurando o começo, mudava 1 caso em 160.
 */
export const REFORCO = [
  'The marker [[HANDOFF]] is only valid as your entire reply. Never write it after or inside an answer: if you have already said anything, finish the answer without it.',
  'When you call a tool, write no text before the call.',
].join('\n');

const VARIANTES = {
  vazio: { prompt: false, reforco: false },
  prompt: { prompt: true, reforco: false },
  'vazio-reforco': { prompt: false, reforco: true },
  'prompt-reforco': { prompt: true, reforco: true },
  'trechos-5': { prompt: true, reforco: false, replica: 'base' },
  'trechos-10': { prompt: true, reforco: false, replica: 'r3-k10' },
};

const arg = (nome, padrao = null) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i === -1 ? padrao : process.argv[i + 1];
};

const saida = arg('saida');
const chave = process.env.OPENROUTER_API_KEY?.trim();
if (!saida || !chave) {
  console.error(
    'Uso: capturar-turnos.mjs --saida <pasta>, com OPENROUTER_API_KEY no ambiente.'
  );
  process.exit(1);
}
const modelo = arg('modelo', 'deepseek/deepseek-v4.1-flash');
const replica = arg('busca') ? lerReplica(arg('busca')) : null;
const variantes = arg(
  'variantes',
  Object.keys(VARIANTES)
    .filter((v) => !!VARIANTES[v].replica === !!replica)
    .join(',')
).split(',');
const repeticoes = Number(arg('repeticoes', '2'));
const paralelo = Number(arg('paralelo', '4'));
const ids = arg('ids')?.split(',');
const ligados =
  arg('diagnosticos') === 'todos' ? [...PLATFORM_DIAGNOSTIC_TOOLS] : [];
const casos = todosOsCasos(arg('conjunto', 'todos')).filter(
  (c) => !ids || ids.includes(c.id)
);
const promptDono = readFileSync(
  path.join(RAIZ_BASE, 'prompt', 'prompt-sistema.txt'),
  'utf8'
).trim();
const desconhecida = variantes.find((v) => !VARIANTES[v]);
if (desconhecida) {
  console.error(`Variante desconhecida: ${desconhecida}`);
  process.exit(1);
}
if (!replica && variantes.some((v) => VARIANTES[v].replica)) {
  console.error('As variantes trechos-* precisam de --busca.');
  process.exit(1);
}

/** As ferramentas do produto, com o resultado vindo do banco de medição. */
function ferramentas(caso) {
  return buildPlatformTools({
    admin: {},
    planCode: caso.contexto?.plano ?? 'professional',
    embeddingsTarget: null,
    enabledDiagnostics: ligados,
  }).map((t) => ({
    ...t,
    handler: async (_ctx, input) => {
      if (t.key === 'search_knowledge') {
        const hits = buscar(input.query, 3);
        return {
          ok: true,
          data: {
            results: hits.map((h) => ({
              title: h.title,
              section: h.heading,
              excerpt: h.content,
            })),
          },
          sources: [],
        };
      }
      const conta = caso.conta?.[t.key] ?? CONTA_PADRAO[t.key];
      return conta?.error
        ? { ok: false, error: conta.error }
        : { ok: true, data: maskToolResult(conta) };
    },
  }));
}

async function turno(caso, variante) {
  const v = VARIANTES[variante];
  const mensagens = [
    ...caso.historico.map((m) => ({
      role: m.role,
      content: maskAssistantText(m.content),
    })),
    { role: 'user', content: maskAssistantText(caso.pergunta) },
  ];
  const inicio = performance.now();
  const agora = () => Math.round(performance.now() - inicio);
  const composto = await montarTurno({
    mensagens,
    contexto: caso.contexto,
    promptDono: v.prompt ? promptDono : null,
    comFerramentas: true,
    ...(v.replica
      ? { store: replica.store(v.replica, `${caso.conjunto}:${caso.id}`) }
      : {}),
  });
  const reforcar = (s) =>
    v.reforco
      ? s.replace(PLATFORM_SCAFFOLD, `${PLATFORM_SCAFFOLD}\n${REFORCO}`)
      : s;
  const systemPrompt = reforcar(composto.systemPrompt);
  const eventos = [];
  const resultado = await generateReply({
    config: {
      provider: 'openrouter',
      model: modelo,
      apiKey: chave,
      providerOptions: { disableReasoning: true },
    },
    systemPrompt,
    fallbackSystemPrompt: reforcar(composto.fallbackSystemPrompt),
    messages: mensagens,
    tools: ferramentas(caso),
    toolContext: {
      db: {},
      accountId: 'medicao',
      conversationId: null,
      contactId: null,
      mode: 'draft',
      dryRun: true,
      toolsConfig: {},
      aiConfig: { embeddingsTarget: null },
      turnId: `${caso.id}-${variante}`,
      turnState: {},
    },
    limits: {
      maxSteps: PLATFORM_TURN_MAX_STEPS,
      maxCallsPerTurn: PLATFORM_TURN_MAX_TOOL_CALLS,
    },
    onDelta: (texto) => eventos.push([agora(), 'd', texto]),
    onProgress: {
      onStep: () => eventos.push([agora(), 's']),
      onToolCall: (nome) => eventos.push([agora(), 't', nome]),
    },
  });
  return {
    systemPrompt,
    userMessages: mensagens
      .filter((m) => m.role === 'user')
      .map((m) => m.content),
    eventos,
    totalMs: agora(),
    texto: resultado.text,
    handoff: resultado.handoff,
    stopReason: resultado.stopReason ?? null,
    uso: resultado.usage,
  };
}

mkdirSync(saida, { recursive: true });
const feitos = new Set();
const arquivo = (v) => path.join(saida, `${v}.jsonl`);
for (const v of variantes) {
  if (!existsSync(arquivo(v))) continue;
  for (const linha of readFileSync(arquivo(v), 'utf8').split('\n')) {
    if (!linha) continue;
    const r = JSON.parse(linha);
    if (!r.erro) feitos.add(`${v}/${r.id}/${r.rep}`);
  }
}

// Alterna as variantes para nenhuma ficar presa a um horário do provedor.
const fila = [];
for (let rep = 1; rep <= repeticoes; rep++) {
  for (const caso of casos) {
    for (const v of variantes) {
      if (!feitos.has(`${v}/${caso.id}/${rep}`)) fila.push({ caso, v, rep });
    }
  }
}
console.log(`${fila.length} turnos a gravar com ${modelo} em ${saida}`);

let feitas = 0;
let falhas = 0;
let custo = 0;
async function trabalhar() {
  for (let item = fila.shift(); item; item = fila.shift()) {
    const { caso, v, rep } = item;
    const base = {
      id: caso.id,
      rep,
      conjunto: caso.conjunto,
      encaminha: caso.encaminha ?? null,
      modelo,
    };
    let registro;
    try {
      registro = { ...base, ...(await turno(caso, v)) };
      custo += registro.uso?.costUsd ?? registro.uso?.cost ?? 0;
    } catch (err) {
      falhas++;
      registro = { ...base, erro: err?.code ?? err?.name ?? 'desconhecido' };
      if (err?.upstreamStatus === 401 || err?.upstreamStatus === 402) {
        console.error(
          `O OpenRouter recusou a chave (${err.upstreamStatus}): parando.`
        );
        process.exit(1);
      }
    }
    appendFileSync(arquivo(v), `${JSON.stringify(registro)}\n`, 'utf8');
    feitas++;
    if (feitas % 20 === 0) console.log(`${feitas} feitos, ${falhas} falhas`);
  }
}
await Promise.all(Array.from({ length: paralelo }, trabalhar));
console.log(
  `Fim: ${feitas} turnos, ${falhas} falhas, custo informado US$ ${custo.toFixed(3)}. ` +
    'Rodar de novo refaz só o que falhou.'
);
