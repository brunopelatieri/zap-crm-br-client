#!/usr/bin/env node
// Captura o stream REAL do OpenRouter para virar fixture (SPEC 093 §5.2, F0).
// Nenhuma fixture é escrita a partir de documentação: o arquivo `.sse` é o
// corpo da resposta, byte a byte.
//
//   node capturar-stream-openrouter.mjs [--saida PASTA] [--modelo ID]
//
// Variável de ambiente (nunca escreva a chave em arquivo nem em chat):
//   OPENROUTER_API_KEY
//
// A requisição espelha a do Assistente da plataforma
// (src/lib/ai/providers/openrouter.ts): mesmos cabeçalhos, `max_tokens`,
// `provider.data_collection = deny`, `reasoning.enabled = false`,
// `tool_choice = auto`. Só `stream: true` é novo.
//
// Para cada cenário grava:
//   <cenario>.sse         corpo cru da resposta
//   <cenario>.meta.json   corpo enviado (sem a chave), status, cabeçalhos de
//                         resposta úteis e o instante de chegada de cada pedaço

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (nome, padrao) =>
  args.includes(nome) ? args[args.indexOf(nome) + 1] : padrao;

const SAIDA = path.resolve(
  opt('--saida', path.join(AQUI, '../../../spec-093-f0-fixtures'))
);
const MODELO = opt('--modelo', 'anthropic/claude-haiku-5.5');
const CHAVE = process.env.OPENROUTER_API_KEY ?? '';
const URL_CHAT = 'https://openrouter.ai/api/v1/chat/completions';

if (!CHAVE) {
  console.error('Defina OPENROUTER_API_KEY no ambiente.');
  process.exit(1);
}

const SISTEMA =
  'You are the help assistant of a CRM product. Answer in Brazilian Portuguese, plain text, at most three short lines.';

const FERRAMENTA = {
  type: 'function',
  function: {
    name: 'search_knowledge',
    description: 'Search the product guides. Returns excerpts.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look for' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
};

const base = (extra) => ({
  model: MODELO,
  max_tokens: 400,
  provider: { data_collection: 'deny' },
  reasoning: { enabled: false },
  stream: true,
  ...extra,
});

const usuario = (texto) => [
  { role: 'system', content: SISTEMA },
  { role: 'user', content: texto },
];

/** Lê a resposta crua e devolve bytes, status, cabeçalhos e a linha do tempo. */
async function chamar(corpo) {
  const inicio = Date.now();
  const res = await fetch(URL_CHAT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${CHAVE}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://github.com/brunopelatieri/zap-crm-br',
      'X-OpenRouter-Title': 'ZAP CRM BR',
    },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(60_000),
  });
  const pedacos = [];
  const tempos = [];
  if (res.body) {
    for await (const p of res.body) {
      pedacos.push(Buffer.from(p));
      tempos.push({ ms: Date.now() - inicio, bytes: p.length });
    }
  }
  const cabecalhos = {};
  for (const h of ['content-type', 'cache-control', 'transfer-encoding']) {
    if (res.headers.get(h)) cabecalhos[h] = res.headers.get(h);
  }
  return {
    status: res.status,
    cabecalhos,
    bruto: Buffer.concat(pedacos),
    tempos,
    total_ms: Date.now() - inicio,
  };
}

/** Junta os `tool_calls` espalhados pelos eventos, para o cenário seguinte. */
function chamadasDeFerramenta(bruto) {
  const porIndice = new Map();
  let texto = '';
  for (const linha of bruto.toString('utf8').split('\n')) {
    if (!linha.startsWith('data: ') || linha === 'data: [DONE]') continue;
    let evento;
    try {
      evento = JSON.parse(linha.slice(6));
    } catch {
      continue;
    }
    const delta = evento.choices?.[0]?.delta;
    if (typeof delta?.content === 'string') texto += delta.content;
    for (const tc of delta?.tool_calls ?? []) {
      const atual = porIndice.get(tc.index) ?? {
        id: '',
        type: 'function',
        function: { name: '', arguments: '' },
      };
      if (tc.id) atual.id = tc.id;
      if (tc.function?.name) atual.function.name += tc.function.name;
      if (tc.function?.arguments)
        atual.function.arguments += tc.function.arguments;
      porIndice.set(tc.index, atual);
    }
  }
  return { texto, toolCalls: [...porIndice.values()] };
}

/**
 * O corpo de erro do OpenRouter traz o `user_id` da conta dona da chave. É a
 * única troca feita no corpo cru: zeros no lugar, com o mesmo tamanho.
 */
function semIdDeConta(bruto) {
  return Buffer.from(
    bruto
      .toString('latin1')
      .replace(
        /"user_id":"user_([A-Za-z0-9]+)"/g,
        (_, id) => `"user_id":"user_${'0'.repeat(id.length)}"`
      ),
    'latin1'
  );
}

function gravar(nome, corpo, r) {
  writeFileSync(path.join(SAIDA, `${nome}.sse`), semIdDeConta(r.bruto));
  writeFileSync(
    path.join(SAIDA, `${nome}.meta.json`),
    `${JSON.stringify(
      {
        capturado_em: new Date().toISOString(),
        requisicao: corpo,
        status: r.status,
        cabecalhos: r.cabecalhos,
        total_ms: r.total_ms,
        pedacos: r.tempos,
      },
      null,
      2
    )}\n`
  );
  console.log(
    `${nome.padEnd(28)} HTTP ${r.status}  ${r.bruto.length} bytes em ${r.tempos.length} pedaços, ${r.total_ms} ms`
  );
}

async function main() {
  mkdirSync(SAIDA, { recursive: true });

  // 1. Só texto, sem pedir uso: o uso vem assim mesmo?
  let corpo = base({
    messages: usuario('Como eu convido um colega para a equipe?'),
  });
  gravar('texto', corpo, await chamar(corpo));

  // 2. Texto com `usage.include` (forma do OpenRouter).
  corpo = base({
    messages: usuario('Como eu convido um colega para a equipe?'),
    usage: { include: true },
  });
  gravar('texto-usage-include', corpo, await chamar(corpo));

  // 3. Texto com `stream_options.include_usage` (forma da OpenAI).
  corpo = base({
    messages: usuario('Como eu convido um colega para a equipe?'),
    stream_options: { include_usage: true },
  });
  gravar('texto-stream-options', corpo, await chamar(corpo));

  // 4. Chamada de ferramenta sem texto.
  corpo = base({
    messages: usuario(
      'Use the search_knowledge tool to look up "template rejeitado" before answering. Do not write anything before calling it.'
    ),
    tools: [FERRAMENTA],
    tool_choice: 'auto',
    usage: { include: true },
  });
  const passoFerramenta = await chamar(corpo);
  gravar('ferramenta', corpo, passoFerramenta);

  // 5. Texto e ferramenta no MESMO passo (o caso do evento `reset`).
  const corpoMisto = base({
    messages: usuario(
      'First write one short sentence saying you will check the guides. Then, in the same turn, call search_knowledge with the query "disparo agendado não saiu".'
    ),
    tools: [FERRAMENTA],
    tool_choice: 'auto',
    usage: { include: true },
  });
  gravar('texto-e-ferramenta', corpoMisto, await chamar(corpoMisto));

  // 6. Resposta final depois do resultado da ferramenta.
  const { texto, toolCalls } = chamadasDeFerramenta(passoFerramenta.bruto);
  if (toolCalls.length > 0) {
    corpo = base({
      messages: [
        ...corpo.messages,
        { role: 'assistant', content: texto || null, tool_calls: toolCalls },
        ...toolCalls.map((tc) => ({
          role: 'tool',
          tool_call_id: tc.id,
          content:
            '<knowledge_excerpt title="Templates">Template rejeitado: clique em "Reenviar", ajuste o texto e use "Salvar e reenviar".</knowledge_excerpt>',
        })),
      ],
      tools: [FERRAMENTA],
      tool_choice: 'auto',
      usage: { include: true },
    });
    gravar('pos-ferramenta', corpo, await chamar(corpo));
  } else {
    console.log('pos-ferramenta: pulado (o passo 4 não chamou ferramenta).');
  }

  // 7. Erro antes do stream: modelo que não existe.
  corpo = {
    ...base({ messages: usuario('oi') }),
    model: 'zapcrm/modelo-que-nao-existe',
  };
  gravar('erro-modelo-invalido', corpo, await chamar(corpo));

  console.log(`\nGravado em ${SAIDA}`);
  console.log(
    'Leia os .sse antes de commitar: não devem trazer nada além do stream.'
  );
}

await main();
