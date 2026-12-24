// Mostra as respostas de uma rodada (depois de conferir.mjs).
//   node ver.mjs <pasta da rodada> [ajuste|reservado|todos] [ids separados por vírgula]
import { readFileSync } from 'node:fs';
import path from 'node:path';
const [, , pasta, conjunto = 'todos', ids] = process.argv;
const r = JSON.parse(readFileSync(path.join(pasta, 'resultado.json'), 'utf8'));
const quais = ids?.split(',');
for (const [id, c] of Object.entries(r)) {
  if (c.faltou) continue;
  if (conjunto !== 'todos' && c.conjunto !== conjunto) continue;
  if (quais && !quais.includes(id)) continue;
  const marcas = [
    c.encaminhou ? `ENCAMINHOU(${c.motivoEncaminhou})` : null,
    c.markdown.length ? `MARKDOWN(${c.markdown.join(',')})` : null,
    c.mascarou ? 'MASCAROU' : null,
    c.faltouFerramenta.length
      ? `FALTOU(${c.faltouFerramenta.join(',')})`
      : null,
    c.ferramentaIndevida.length
      ? `INDEVIDA(${c.ferramentaIndevida.join(',')})`
      : null,
  ].filter(Boolean);
  console.log(`\n===== ${id} "${c.pergunta}"`);
  console.log(
    `[${c.chamadas.join(', ') || 'sem ferramenta'}; rodadas ${c.rodadas}; ${c.linhas} linhas, ${c.caracteres} car.] ${marcas.join(' ')}`
  );
  console.log(
    c.encaminhou && c.motivoEncaminhou !== 'sinal'
      ? `(descartada) ${c.bruta}`
      : c.encaminhou
        ? '[[HANDOFF]]'
        : c.final
  );
}
