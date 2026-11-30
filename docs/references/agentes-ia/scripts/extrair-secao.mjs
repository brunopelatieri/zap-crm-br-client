// Extrai uma ou mais subseções do guia para um arquivo de especificação,
// usado na reprodução às cegas (README, "Reprodução às cegas").
//
// uso: node docs/references/agentes-ia/scripts/extrair-secao.mjs <saida.md> <seção> [seção...]
// exemplo: ... extrair-secao.mjs /tmp/spec.md 8.7 8.8
import { writeFileSync } from 'node:fs';
import { documento, lerLf } from './comum.mjs';

const [saida, ...secoes] = process.argv.slice(2);
if (!saida || secoes.length === 0) {
  console.log('uso: extrair-secao.mjs <saida.md> <seção> [seção...]');
  process.exit(1);
}

const linhas = lerLf(documento('agentes-ia-guia-de-reproducao.md')).split('\n');
let cerca = false;
const titulos = [];
linhas.forEach((l, i) => {
  if (/^\s*```/.test(l)) cerca = !cerca;
  if (cerca) return;
  const m = /^(#{2,4}) (\d+(?:\.\d+)?)\.? /.exec(l);
  if (m) titulos.push({ i, nivel: m[1].length, n: m[2] });
});

const partes = [
  '# Especificação (trecho do guia de reprodução de agentes de IA)\n',
];
for (const s of secoes) {
  const t = titulos.find((x) => x.n === s);
  if (!t) {
    console.log(`seção ${s} não encontrada`);
    process.exit(1);
  }
  let fim = linhas.length;
  for (const x of titulos) {
    if (x.i > t.i && x.nivel <= t.nivel) {
      fim = x.i;
      break;
    }
  }
  partes.push(
    linhas
      .slice(t.i, fim)
      .join('\n')
      .replace(/\n---\s*$/, '')
      .trimEnd() + '\n'
  );
}
writeFileSync(saida, partes.join('\n'));
console.log(`${saida}: ${partes.join('\n').split('\n').length} linhas`);
