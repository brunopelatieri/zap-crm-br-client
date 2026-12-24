// Mostra os trechos que a busca por palavras traria para uma pergunta.
//   node --import ./registrar.mjs espiar.mjs [-n 3] [-c 700] "pergunta" ["outra"]
import { buscar } from './lib.mjs';
const args = process.argv.slice(2);
let n = 3,
  c = 700;
while (args[0]?.startsWith('-')) {
  const f = args.shift();
  if (f === '-n') n = Number(args.shift());
  if (f === '-c') c = Number(args.shift());
}
for (const q of args) {
  console.log(`\n>>> ${q}`);
  for (const h of buscar(q, n)) {
    console.log(`--- [${h.arquivo.replace('base/', '')}] ${h.heading}`);
    console.log(h.content.split('\n\n').slice(1).join('\n').slice(0, c));
  }
}
