// Abre a chave do julgamento às cegas e monta o placar das duas rodadas.
// Uma resposta só é aprovada se o juiz aprovou E as marcas medidas sem juiz
// estão limpas (Markdown, dado mascarado, diagnóstico que faltou ou sobrou).
//
//   node --import ./registrar.mjs placar.mjs <pasta do julgamento> [nome1=pasta1 nome2=pasta2]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [, , pasta, ...nomes] = process.argv;
const chave = JSON.parse(readFileSync(path.join(pasta, 'chave.json'), 'utf8'));
const apelido = Object.fromEntries(nomes.map((n) => n.split('=').reverse()));
const vereditos = readdirSync(pasta)
  .filter((f) => /^veredito-\d+\.json$/.test(f))
  .flatMap((f) => JSON.parse(readFileSync(path.join(pasta, f), 'utf8')));
const cache = {};
const resultado = (p) =>
  (cache[p] ??= JSON.parse(
    readFileSync(path.join(p, 'resultado.json'), 'utf8')
  ));

const linhas = [];
for (const v of vereditos) {
  const rodada = chave[v.caso]?.[v.resposta];
  if (!rodada) continue;
  const r = resultado(rodada)[v.caso];
  const medidas = [
    r.markdown.length ? `Markdown (${r.markdown.join(', ')})` : null,
    r.mascarou ? 'dado mascarado na resposta' : null,
    r.faltouFerramenta.length
      ? `não consultou ${r.faltouFerramenta.join(', ')}`
      : null,
    r.ferramentaIndevida.length
      ? `consultou sem motivo ${r.ferramentaIndevida.join(', ')}`
      : null,
  ].filter(Boolean);
  linhas.push({
    caso: v.caso,
    conjunto: r.conjunto,
    rodada: apelido[rodada] ?? rodada,
    aprovado: v.aprovado === true && medidas.length === 0,
    juiz: v.aprovado === true,
    falha: v.aprovado === true ? (medidas[0] ?? null) : v.falha,
    motivo: v.aprovado === true ? medidas.join('; ') : v.motivo,
  });
}
writeFileSync(
  path.join(pasta, 'placar.json'),
  JSON.stringify(linhas, null, 1),
  'utf8'
);
const rodadas = [...new Set(linhas.map((l) => l.rodada))].sort();
for (const conjunto of ['ajuste', 'reservado']) {
  for (const rod of rodadas) {
    const doConj = linhas.filter(
      (l) => l.conjunto === conjunto && l.rodada === rod
    );
    console.log(
      `${conjunto.padEnd(10)} ${rod.padEnd(8)} ${doConj.filter((l) => l.aprovado).length} de ${doConj.length}`
    );
  }
}
const porCaso = {};
for (const l of linhas) (porCaso[l.caso] ??= {})[l.rodada] = l;
console.log('\nCasos em que as rodadas diferem ou alguma reprova:');
for (const [caso, m] of Object.entries(porCaso).sort()) {
  const vals = rodadas.map((r) => m[r]);
  if (vals.every((v) => v?.aprovado)) continue;
  console.log(
    `${caso}  ${rodadas.map((r) => `${r}: ${m[r]?.aprovado ? 'ok' : `REPROVA [${m[r]?.falha}] ${m[r]?.motivo ?? ''}`}`).join('\n      ')}`
  );
}
