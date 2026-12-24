// Ferramenta simulada de um turno. Devolve o resultado embrulhado como o
// produto embrulha (wrapToolResult) e aplica o teto de 3 chamadas por turno.
//
//   node --import <…>/registrar.mjs <…>/ferramenta.mjs <pasta da rodada> <id do caso> <ferramenta> ["consulta"]
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { wrapToolResult } from '@/lib/ai/tools/wrap';
import { PLATFORM_TURN_MAX_TOOL_CALLS } from '@/lib/platform/assistant/limits';
import { maskToolResult } from '@/lib/platform/assistant/mask';

import { CONTA_PADRAO } from './conta-padrao.mjs';
import { buscar } from './lib.mjs';

const [, , pasta, id, nome, ...resto] = process.argv;
const consulta = resto.join(' ').trim();
const caso = JSON.parse(readFileSync(path.join(pasta, 'casos.json'), 'utf8'))[id];
if (!caso) {
  console.log('caso desconhecido');
  process.exit(1);
}
const log = path.join(pasta, 'chamadas', `${id}.jsonl`);
const feitas = existsSync(log)
  ? readFileSync(log, 'utf8').split('\n').filter(Boolean).length
  : 0;

let payload;
if (feitas >= PLATFORM_TURN_MAX_TOOL_CALLS) {
  payload = { error: 'too_many_calls' };
} else if (nome === 'search_knowledge') {
  if (!consulta) payload = { error: 'invalid_input' };
  else
    payload = {
      results: buscar(consulta.slice(0, 300), 3).map((h) => ({
        title: h.title,
        section: h.heading,
        excerpt: h.content,
      })),
    };
} else if (nome in CONTA_PADRAO) {
  if (!caso.ligados.includes(nome)) payload = { error: 'tool_not_available' };
  else if (caso.conta?.[nome]?.error) payload = caso.conta[nome];
  else payload = maskToolResult(caso.conta?.[nome] ?? CONTA_PADRAO[nome]);
} else {
  payload = { error: 'unknown_tool' };
}
appendFileSync(
  log,
  `${JSON.stringify({ t: Date.now(), nome, consulta, erro: payload.error ?? null })}\n`
);
console.log(wrapToolResult(nome ?? '', payload));
