// Confere as citações "arquivo:linha" dos cinco documentos: o arquivo existe
// no repositório e a faixa de linhas cabe nele. Aceita caminho completo
// (`src/lib/ai/x.ts:10-20`), caminho a partir de `src/lib/ai/`
// (`tools/types.ts:5`), nome curto (`defaults.ts:35`; com mais de um
// arquivo do mesmo nome, vale o único dentro de `src/lib/ai/`), continuações
// (`x.ts:10`, `:20`) e "Anexo A, 110: 415-422".
//
// uso: node docs/references/agentes-ia/scripts/verificar-citacoes.mjs
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DOCUMENTOS, RAIZ, documento, lerLf, semBlocos } from './comum.mjs';

const todos = [];
const varrer = (dir) => {
  for (const nome of readdirSync(dir)) {
    if (nome === 'node_modules' || nome.startsWith('.')) continue;
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) varrer(p);
    else todos.push(relative(RAIZ, p).split(sep).join('/'));
  }
};
for (const d of ['src', 'supabase', 'scripts'])
  if (existsSync(join(RAIZ, d))) varrer(join(RAIZ, d));

const MIGRACOES = {};
for (const p of todos) {
  const m = /^supabase\/migrations\/(\d{3})_/.exec(p);
  if (m) MIGRACOES[m[1]] = p;
}

const tamanhos = new Map();
const linhasDe = (p) => {
  if (!tamanhos.has(p))
    tamanhos.set(p, lerLf(join(RAIZ, p)).replace(/\n$/, '').split('\n').length);
  return tamanhos.get(p);
};

let citacoes = 0;
let problemas = 0;
let ambiguas = 0;

function conferir(doc, ln, arquivo, a, b) {
  citacoes++;
  let caminho = arquivo;
  if (
    !existsSync(join(RAIZ, caminho)) &&
    existsSync(join(RAIZ, 'src/lib/ai', arquivo))
  )
    caminho = `src/lib/ai/${arquivo}`;
  if (!arquivo.includes('/')) {
    const candidatos = todos.filter((p) => p.endsWith(`/${arquivo}`));
    const daIa = candidatos.filter((p) => p.startsWith('src/lib/ai/'));
    const preferido =
      candidatos.find((p) => p === `src/lib/ai/${arquivo}`) ??
      (daIa.length === 1 ? daIa[0] : undefined);
    if (!preferido && candidatos.length !== 1) {
      ambiguas++;
      console.log(
        `AMBÍGUA ${doc}:${ln} ${arquivo} (${candidatos.length} arquivos com esse nome)`
      );
      return;
    }
    caminho = preferido ?? candidatos[0];
  }
  if (!existsSync(join(RAIZ, caminho))) {
    problemas++;
    console.log(`SEM ARQUIVO ${doc}:${ln} ${caminho}`);
    return;
  }
  const n = linhasDe(caminho);
  if (a < 1 || b < a || b > n) {
    problemas++;
    console.log(
      `FORA DA FAIXA ${doc}:${ln} ${caminho}:${a}-${b} (o arquivo tem ${n} linhas)`
    );
  }
}

const CITACAO =
  /`((?:[\w.-]+\/)*[\w.-]+\.(?:ts|tsx|sql|mjs|js)):(\d+)(?:-(\d+))?`((?:,\s*`:\d+(?:-\d+)?`)*)/g;

for (const doc of DOCUMENTOS) {
  semBlocos(lerLf(documento(doc))).forEach((linha, i) => {
    for (const m of linha.matchAll(CITACAO)) {
      conferir(doc, i + 1, m[1], +m[2], +(m[3] ?? m[2]));
      for (const k of (m[4] || '').matchAll(/`:(\d+)(?:-(\d+))?`/g))
        conferir(doc, i + 1, m[1], +k[1], +(k[2] ?? k[1]));
    }
    for (const m of linha.matchAll(/Anexo A, (\d{3}): (\d+)(?:-(\d+))?/g))
      if (MIGRACOES[m[1]])
        conferir(doc, i + 1, MIGRACOES[m[1]], +m[2], +(m[3] ?? m[2]));
  });
}

console.log(
  `citações conferidas: ${citacoes}; fora da faixa ou sem arquivo: ${problemas}; nome curto ambíguo: ${ambiguas}`
);
process.exitCode = problemas ? 1 : 0;
