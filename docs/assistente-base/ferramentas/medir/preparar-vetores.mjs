// Prepara o que a réplica local da busca precisa da rede (SPEC 093 F4): os
// vetores das fatias de todas as variantes, os das consultas, e as perguntas
// geradas da R-5. Não lê nem grava nada no produto nem no banco.
//
//   $env:OPENROUTER_API_KEY = Read-Host 'Chave OpenRouter'      (ou OPENAI_API_KEY)
//   node --import ./registrar.mjs preparar-vetores.mjs --saida PASTA_FORA_DO_REPO
//   ... --perguntas         gera também as perguntas da R-5 (só com OpenRouter)
//   ... --modelo <id>       modelo das perguntas (padrão: o de produção)
//   ... --estimar           só conta o que falta e estima os tokens, sem rede
//
// O embedding é o do produto (`embedTexts`, text-embedding-3-small). Tudo fica
// em arquivos `.jsonl` chaveados pelo hash do texto: rodar de novo só pede o que
// falta. A chave vem só do ambiente e não vai para arquivo nenhum.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { embedTexts } from '@/lib/ai/embeddings';
import {
  OPENROUTER_CHAT_URL,
  openRouterHeaders,
} from '@/lib/ai/providers/openrouter';

import { todosOsCasos } from './casos-recuperacao.mjs';
import { VARIANTES, fatiarBase, hash } from './variantes.mjs';

export const ARQUIVO_VETORES = 'vetores.jsonl';
export const ARQUIVO_PERGUNTAS = 'perguntas.jsonl';
/** Gravado por `reordenar.mjs` (R-7). */
export const ARQUIVO_REESCRITAS = 'reescritas.jsonl';

/** Só o trecho entra: nenhum caso de avaliação, para não medir a própria cola. */
const INSTRUCAO = [
  'Você recebe um trecho do guia de um CRM para WhatsApp usado por pequenas empresas no Brasil.',
  'Escreva 4 perguntas curtas que um cliente faria no chat de ajuda e que este trecho responde.',
  'Use o jeito de falar de quem não conhece os nomes do sistema: linguagem do dia a dia, sinônimos e o problema como a pessoa o descreve, em vez das palavras do trecho.',
  'Não escreva pergunta que o trecho não responde. Uma pergunta por linha, sem número, sem marcador e sem mais nada.',
].join('\n');

export function lerLinhas(arquivo) {
  const mapa = new Map();
  if (!existsSync(arquivo)) return mapa;
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    if (!linha.trim()) continue;
    try {
      const j = JSON.parse(linha);
      mapa.set(j.id, j);
    } catch {
      // Linha cortada por uma interrupção: é pedida de novo.
    }
  }
  return mapa;
}

export function linhaDoVetor(id, vetor) {
  const v = Buffer.from(Float32Array.from(vetor).buffer);
  return `${JSON.stringify({ id, v: v.toString('base64') })}\n`;
}

async function gerarPerguntas(chave, modelo, texto) {
  for (let tentativa = 1; ; tentativa += 1) {
    const r = await fetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers: openRouterHeaders(chave),
      body: JSON.stringify({
        model: modelo,
        temperature: 0,
        max_tokens: 300,
        reasoning: { enabled: false },
        messages: [
          { role: 'system', content: INSTRUCAO },
          { role: 'user', content: texto },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    const j = await r?.json().catch(() => null);
    const saida = j?.choices?.[0]?.message?.content?.trim();
    if (r?.ok && saida) return { saida, uso: j.usage ?? {} };
    // Chave recusada ou sem saldo não melhora com nova tentativa.
    if (r && [401, 402, 403].includes(r.status)) {
      throw new Error(`OpenRouter respondeu ${r.status}`);
    }
    if (tentativa >= 4)
      throw new Error(`sem resposta (${r?.status ?? 'rede'})`);
    await new Promise((ok) => setTimeout(ok, tentativa * 2000));
  }
}

const limpar = (saida) =>
  saida
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 4)
    .join('\n');

async function main() {
  const args = process.argv.slice(2);
  const valor = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : null);
  const saida = valor('--saida');
  const openrouter = process.env.OPENROUTER_API_KEY?.trim();
  const openai = process.env.OPENAI_API_KEY?.trim();
  const estimar = args.includes('--estimar');
  if (!saida || (!estimar && !openrouter && !openai)) {
    console.error(
      'Uso: preparar-vetores.mjs --saida PASTA, com OPENROUTER_API_KEY ou OPENAI_API_KEY no ambiente.'
    );
    process.exit(1);
  }
  mkdirSync(saida, { recursive: true });

  const textos = new Map();
  for (const c of todosOsCasos())
    textos.set(hash(c.consulta.trim()), c.consulta.trim());
  for (const v of Object.values(VARIANTES)) {
    for (const f of v.fatias()) textos.set(hash(f.content), f.content);
  }
  const arqVetores = path.join(saida, ARQUIVO_VETORES);
  const prontos = lerLinhas(arqVetores);
  const faltam = [...textos].filter(([id]) => !prontos.has(id));
  const tokens = faltam.reduce((s, [, t]) => s + t.length / 3.5, 0);
  console.log(
    `vetores: ${textos.size} textos, faltam ${faltam.length} (cerca de ${Math.round(tokens)} tokens)`
  );

  const arqPerguntas = path.join(saida, ARQUIVO_PERGUNTAS);
  const feitas = lerLinhas(arqPerguntas);
  const semPergunta = args.includes('--perguntas')
    ? fatiarBase().filter((f) => !feitas.has(hash(f.content)))
    : [];
  if (args.includes('--perguntas')) {
    console.log(`perguntas: faltam ${semPergunta.length} chamadas ao modelo`);
  }
  if (estimar) return;

  const alvo = openrouter
    ? { provider: 'openrouter', apiKey: openrouter }
    : { provider: 'openai', apiKey: openai };
  for (let i = 0; i < faltam.length; i += 96) {
    const lote = faltam.slice(i, i + 96);
    const vetores = await embedTexts(
      alvo,
      lote.map(([, t]) => t)
    );
    appendFileSync(
      arqVetores,
      lote.map(([id], n) => linhaDoVetor(id, vetores[n])).join('')
    );
    console.log(`vetores: ${Math.min(i + 96, faltam.length)}/${faltam.length}`);
  }

  if (semPergunta.length > 0) {
    if (!openrouter)
      throw new Error('--perguntas precisa de OPENROUTER_API_KEY');
    const modelo = valor('--modelo') ?? 'deepseek/deepseek-v4.1-flash';
    const fila = [...semPergunta];
    let n = 0;
    let falhas = 0;
    const operario = async () => {
      for (let f = fila.shift(); f; f = fila.shift()) {
        try {
          const { saida: texto, uso } = await gerarPerguntas(
            openrouter,
            modelo,
            f.content
          );
          appendFileSync(
            arqPerguntas,
            `${JSON.stringify({ id: hash(f.content), heading: f.heading, perguntas: limpar(texto), uso: { entrada: uso.prompt_tokens, saida: uso.completion_tokens, custo: uso.cost } })}\n`
          );
        } catch (e) {
          if (/respondeu/.test(e.message)) throw e;
          falhas += 1;
        }
        n += 1;
        if (n % 50 === 0) console.log(`perguntas: ${n}/${semPergunta.length}`);
      }
    };
    await Promise.all(Array.from({ length: 6 }, operario));
    const usos = [...lerLinhas(arqPerguntas).values()].map((p) => p.uso);
    const soma = (c) => usos.reduce((s, u) => s + (u[c] ?? 0), 0);
    console.log({
      modelo,
      perguntas_prontas: usos.length,
      falhas,
      tokens_entrada: soma('entrada'),
      tokens_saida: soma('saida'),
      custo_usd: Number(soma('custo').toFixed(4)),
    });
    if (falhas > 0)
      console.log('Rode de novo o mesmo comando: ele só pede o que faltou.');
  }
  console.log('Pronto.');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  await main();
}
