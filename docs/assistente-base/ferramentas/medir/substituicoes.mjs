// Quantas respostas de uma rodada teriam o texto TROCADO no fim do stream
// (SPEC 093 §5.2). Passa cada resposta pela comporta real do produto, cortada
// em pedaços como os do provedor, e compara o que a pessoa teria visto com o
// texto gravado. Critério: até 5% dos turnos.
//
//   node --import ./registrar.mjs substituicoes.mjs RODADA [RODADA2 ...]
//
// RODADA é a pasta do passo a passo do README (casos.json e respostas/).
// Só lê. Não mostra pergunta nem resposta, só o id do caso.
//
// O que NÃO mede: texto escrito antes de uma chamada de ferramenta (evento
// `reset`), porque a rodada guarda só a resposta final, e o modelo de
// produção. Para isso, conte `replaced` em `platform_assistant_usage`
// (docs/spec-093-teste-manual.md).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { ASSISTANT_STREAM_MIN_FIRST_CHARS } from '@/lib/platform/assistant/limits';
import { maskAssistantText } from '@/lib/platform/assistant/mask';
import {
  assistantFinalizer,
  createStreamGate,
} from '@/lib/platform/assistant/stream-gate';

import { todosOsCasos } from './casos.mjs';

/** O tamanho não muda o resultado (a comporta anda por linha); é realismo. */
const PEDACO = 12;
const LIMITE = 0.05;

const pastas = process.argv.slice(2);
if (pastas.length === 0) {
  console.error('Uso: node --import ./registrar.mjs substituicoes.mjs RODADA');
  process.exit(1);
}
const casos = new Map(todosOsCasos('todos').map((c) => [c.id, c]));

function passar(bruta, confiavel) {
  const finalizar = assistantFinalizer(confiavel, {});
  let visto = '';
  const comporta = createStreamGate({
    finalize: finalizar,
    minFirstChars: ASSISTANT_STREAM_MIN_FIRST_CHARS,
    onText: (d) => {
      visto += d;
    },
    onReset: () => {
      visto = '';
    },
  });
  for (let i = 0; i < bruta.length; i += PEDACO) {
    comporta.push(bruta.slice(i, i + PEDACO));
  }
  const final = finalizar(bruta);
  const { replaced } = comporta.finish(final);
  return { replaced, final, visto };
}

for (const pasta of pastas) {
  const registro = JSON.parse(
    readFileSync(path.join(pasta, 'casos.json'), 'utf8')
  );
  let total = 0;
  let encaminhadas = 0;
  let comLinhas = 0;
  const trocadas = [];
  for (const [id, reg] of Object.entries(registro)) {
    const arq = path.join(pasta, 'respostas', `${id}.txt`);
    if (!existsSync(arq)) continue;
    const bruta = readFileSync(arq, 'utf8').replace(/\r\n/g, '\n').trim();
    const r = passar(bruta, {
      systemPrompt: reg.systemPrompt,
      userMessages: (casos.get(id)?.historico ?? [])
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .concat(reg.pergunta)
        .map((t) => maskAssistantText(t)),
    });
    total += 1;
    if (r.final === null) encaminhadas += 1;
    if (bruta.includes('\n')) comLinhas += 1;
    if (r.replaced) trocadas.push(id);
    else if (r.final !== null && r.visto !== r.final) {
      throw new Error(`${id}: o texto visto não é o gravado`);
    }
  }
  const taxa = total ? trocadas.length / total : 0;
  console.log(
    JSON.stringify({
      rodada: path.basename(path.resolve(pasta)),
      respostas: total,
      com_mais_de_uma_linha: comLinhas,
      encaminhadas,
      trocadas: trocadas.length,
      taxa: `${(taxa * 100).toFixed(1)}%`,
      dentro_do_criterio: total > 0 && taxa <= LIMITE,
      casos: trocadas,
    })
  );
}
