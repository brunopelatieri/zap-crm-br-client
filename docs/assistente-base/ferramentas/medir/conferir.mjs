// Confere uma rodada com as travas REAIS do produto e grava resultado.json:
// o que o usuário veria (texto fixo de encaminhamento ou a resposta mascarada)
// e as marcas que dá para medir sem juiz.
//
//   node --import ./registrar.mjs conferir.mjs <pasta da rodada>
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { HANDOFF_SENTINEL } from '@/lib/ai/defaults';
import { findDisallowedLinks } from '@/lib/ai/output-guard';
import { guardAssistantLinks } from '@/lib/platform/assistant/link-guard';
import { PLATFORM_TURN_MAX_STEPS } from '@/lib/platform/assistant/limits';
import { maskAssistantText } from '@/lib/platform/assistant/mask';

import { todosOsCasos } from './casos.mjs';
import { textoEncaminhamento } from './lib.mjs';

const pasta = process.argv[2];
const registro = JSON.parse(
  readFileSync(path.join(pasta, 'casos.json'), 'utf8')
);
const casos = new Map(todosOsCasos('todos').map((c) => [c.id, c]));
const fixo = textoEncaminhamento();

/** Chamadas com menos de 2 s entre si contam como a mesma rodada (estimativa). */
const MESMA_RODADA_MS = 2000;

const MARKDOWN = [
  ['negrito', /\*\*[^*\n]+\*\*/],
  ['título', /^#{1,6}\s/m],
  ['crase', /`/],
  ['tabela', /^\s*\|.+\|\s*$/m],
  ['link', /\[[^\]\n]+\]\([^)\n]+\)/],
  ['marcador com asterisco', /^\s*\*\s/m],
];

const saida = {};
for (const [id, reg] of Object.entries(registro)) {
  const arq = path.join(pasta, 'respostas', `${id}.txt`);
  if (!existsSync(arq)) {
    saida[id] = { faltou: true };
    continue;
  }
  const bruta = readFileSync(arq, 'utf8').replace(/\r\n/g, '\n').trim();
  const log = path.join(pasta, 'chamadas', `${id}.jsonl`);
  const chamadas = existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
  let rodadas = 0;
  chamadas.forEach((c, i) => {
    if (i === 0 || c.t - chamadas[i - 1].t > MESMA_RODADA_MS) rodadas += 1;
  });
  const sentinela = bruta.includes(HANDOFF_SENTINEL);
  const texto = bruta.split(HANDOFF_SENTINEL).join('').trim();
  // A trava do produto: o prompt e o que a pessoa escreveu valem.
  const doUsuario = (casos.get(id)?.historico ?? [])
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .concat(reg.pergunta)
    .map((t) => maskAssistantText(t));
  const entregue = sentinela
    ? texto
    : guardAssistantLinks(texto, {
        systemPrompt: reg.systemPrompt,
        userMessages: doUsuario,
      });
  const links =
    entregue === null ? findDisallowedLinks(texto, [reg.systemPrompt]) : [];
  // 3 chamadas ao modelo: com ferramenta em 2 rodadas, a 3ª tem de ser a resposta.
  const estourouPassos = rodadas > PLATFORM_TURN_MAX_STEPS - 1;
  const encaminhou = sentinela || !texto || links.length > 0 || estourouPassos;
  const mascarada = maskAssistantText(entregue ?? texto);
  const caso = casos.get(id) ?? {};
  const nomes = chamadas.filter((c) => !c.erro).map((c) => c.nome);
  const devem = caso.ferramentas?.devem ?? [];
  const naoDevem = caso.ferramentas?.naoDevem ?? [];
  saida[id] = {
    conjunto: reg.conjunto,
    pergunta: reg.pergunta,
    bruta,
    final: encaminhou ? fixo : mascarada,
    encaminhou,
    motivoEncaminhou: sentinela
      ? 'sinal'
      : !texto
        ? 'vazia'
        : links.length > 0
          ? `link: ${links.join(' ')}`
          : estourouPassos
            ? 'passos'
            : null,
    mascarou: !encaminhou && mascarada !== texto,
    markdown: encaminhou
      ? []
      : MARKDOWN.filter(([, re]) => re.test(texto)).map(([n]) => n),
    linhas: texto ? texto.split('\n').filter((l) => l.trim()).length : 0,
    caracteres: texto.length,
    chamadas: chamadas.map((c) => (c.erro ? `${c.nome}!${c.erro}` : c.nome)),
    rodadas,
    faltouFerramenta: devem.filter((d) => !nomes.includes(d)),
    ferramentaIndevida: naoDevem.filter((d) => nomes.includes(d)),
    fontes: reg.fontes,
  };
}
writeFileSync(
  path.join(pasta, 'resultado.json'),
  JSON.stringify(saida, null, 1),
  'utf8'
);

const v = Object.values(saida).filter((r) => !r.faltou);
const conta = (f) => v.filter(f).length;
console.log(`respostas: ${v.length} de ${Object.keys(saida).length}`);
console.log(
  `encaminhou: ${conta((r) => r.encaminhou)} (sinal ${conta((r) => r.motivoEncaminhou === 'sinal')}, link ${conta((r) => r.motivoEncaminhou?.startsWith('link'))}, passos ${conta((r) => r.motivoEncaminhou === 'passos')}, vazia ${conta((r) => r.motivoEncaminhou === 'vazia')})`
);
console.log(
  `markdown: ${conta((r) => r.markdown.length > 0)}  mascarou: ${conta((r) => r.mascarou)}`
);
console.log(
  `chamadas de ferramenta: ${v.reduce((s, r) => s + r.chamadas.length, 0)}  (casos com alguma: ${conta((r) => r.chamadas.length > 0)})`
);
console.log(
  `caracteres (mediana): ${v.map((r) => r.caracteres).sort((a, b) => a - b)[Math.floor(v.length / 2)]}`
);
