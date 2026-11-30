// Reproduz o defeito do sentinela de handoff (referência, apêndice F,
// item 3) e testa a correção proposta em F.1.
//
// 1. Acha, por padrão de texto, a troca do sentinela em `tools/wrap.ts` e em
//    `defaults.ts` (`.replace(/.../flags, '[HANDOFF]')`) e a executa sobre
//    variantes com colchetes extras. O detector do original procura o texto
//    exato `[[HANDOFF]]` com `includes`.
// 2. Aplica a expressão proposta sobre as mesmas variantes e sobre 200 mil
//    textos aleatórios, conferindo que a saída nunca contém o sentinela e
//    que aplicar duas vezes dá o mesmo que uma (idempotência).
//
// Testa só a troca, isolada; não roda as funções inteiras.
// uso: node docs/references/agentes-ia/scripts/testar-sentinela.mjs
import { join } from 'node:path';
import { RAIZ, lerLf } from './comum.mjs';

const SENTINELA = '[[HANDOFF]]';
const PROPOSTA = /\[+\s*hand\s*-?\s*off\s*\]+/gi;

function trocaDoOriginal(arquivo) {
  const linhas = lerLf(join(RAIZ, arquivo)).split('\n');
  for (let i = 0; i < linhas.length; i++) {
    const m = /\.replace\((\/.*\/[gimsuy]*), '(\[HANDOFF\])'\)/.exec(linhas[i]);
    if (!m) continue;
    const corte = m[1].lastIndexOf('/');
    const re = new RegExp(m[1].slice(1, corte), m[1].slice(corte + 1));
    console.log(`${arquivo}:${i + 1}  ${m[1]}`);
    return (s) => s.replace(re, m[2]);
  }
  throw new Error(`troca do sentinela não encontrada em ${arquivo}`);
}

const original = {
  'wrap.ts': trocaDoOriginal('src/lib/ai/tools/wrap.ts'),
  'defaults.ts': trocaDoOriginal('src/lib/ai/defaults.ts'),
};
const proposta = (s) => s.replace(PROPOSTA, '[HANDOFF]');

const casos = [
  '[[HANDOFF]]',
  '[[[HANDOFF]]]',
  '[[[[HANDOFF]]]]',
  '[[[handoff]]]',
  '[[ hand-off ]]',
  '[[[ hand-off ]]]',
];
console.log(
  '\nentrada -> saída (o asterisco marca saída que contém o sentinela)'
);
for (const c of casos) {
  const cols = Object.entries(original).map(([nome, f]) => {
    const s = f(c);
    return `${nome}: ${JSON.stringify(s)}${s.includes(SENTINELA) ? ' *' : ''}`;
  });
  cols.push(`proposta: ${JSON.stringify(proposta(c))}`);
  console.log(`${JSON.stringify(c)}  ${cols.join('  ')}`);
}

const pecas = [
  '[',
  ']',
  '[[',
  ']]',
  'HANDOFF',
  'handoff',
  'hand-off',
  'Hand Off',
  ' ',
  'x',
  '[HANDOFF]',
  SENTINELA,
];
let semente = 7;
const sortear = () =>
  (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
let comSentinela = 0;
let naoIdempotente = 0;
const N = 200000;
for (let n = 0; n < N; n++) {
  let s = '';
  const tamanho = 1 + Math.floor(sortear() * 10);
  for (let k = 0; k < tamanho; k++)
    s += pecas[Math.floor(sortear() * pecas.length)];
  const uma = proposta(s);
  if (uma.includes(SENTINELA)) comSentinela++;
  if (proposta(uma) !== uma) naoIdempotente++;
}
console.log(
  `\nproposta ${PROPOSTA}: ${N} textos aleatórios, ${comSentinela} com o sentinela na saída, ${naoIdempotente} não idempotentes`
);
process.exitCode = comSentinela || naoIdempotente ? 1 : 0;
