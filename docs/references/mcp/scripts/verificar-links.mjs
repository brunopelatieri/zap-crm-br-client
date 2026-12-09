// Confere os links dos documentos do conjunto de referência MCP: arquivos
// relativos existem, e âncoras (#…) existem no documento de destino, pelo
// algoritmo de âncora do GitHub. Ignora links http(s) e o conteúdo de
// blocos de código. Sem dependências: só Node (18 ou mais).
//
// uso: node docs/references/mcp/scripts/verificar-links.mjs
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTA = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DOCUMENTOS = [
  'README.md',
  'mcp-referencia.md',
  'mcp-processo-prd-spec.md',
  'mcp-anexo-codigo.md',
];

function lerLf(caminho) {
  return readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
}

/** Linhas fora de blocos cercados (as de dentro viram vazias). */
function semBlocos(texto) {
  const saida = [];
  let cerca = null;
  for (const linha of texto.split('\n')) {
    const m = /^\s*(`{3,}|~{3,})/.exec(linha);
    if (cerca) {
      if (
        m &&
        m[1][0] === cerca[0] &&
        m[1].length >= cerca.length &&
        linha.trim() === m[1]
      )
        cerca = null;
      saida.push('');
    } else if (m) {
      cerca = m[1];
      saida.push('');
    } else {
      saida.push(linha);
    }
  }
  return saida;
}

/** Âncoras de um Markdown, como o GitHub gera (com sufixo -1, -2 para repetidas). */
function ancorasDe(caminho) {
  const vistas = new Map();
  const ancoras = new Set();
  for (const linha of semBlocos(lerLf(caminho))) {
    const t = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(linha);
    if (!t) continue;
    const base = t[1]
      .replace(/<[^>]+>/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-');
    const n = vistas.get(base) ?? 0;
    vistas.set(base, n + 1);
    ancoras.add(n === 0 ? base : `${base}-${n}`);
  }
  return ancoras;
}

const cache = new Map();
function ancoras(caminho) {
  if (!cache.has(caminho)) cache.set(caminho, ancorasDe(caminho));
  return cache.get(caminho);
}

let falhas = 0;
let conferidos = 0;
for (const nome of DOCUMENTOS) {
  const origem = join(PASTA, nome);
  if (!existsSync(origem)) {
    console.log(`AUSENTE: ${nome}`);
    falhas++;
    continue;
  }
  const linhas = semBlocos(lerLf(origem));
  linhas.forEach((linha, i) => {
    // Remove trechos de código em linha antes de procurar links.
    const limpa = linha.replace(/`[^`]*`/g, '');
    for (const m of limpa.matchAll(/\]\(([^)\s]+)\)/g)) {
      const alvo = m[1];
      if (/^[a-z]+:/i.test(alvo)) continue; // http, https, mailto
      conferidos++;
      const [arquivo, ancora] = alvo.split('#');
      const destino = arquivo
        ? resolve(dirname(origem), decodeURI(arquivo))
        : origem;
      if (!existsSync(destino)) {
        console.log(`ARQUIVO INEXISTENTE: ${nome}:${i + 1} → ${alvo}`);
        falhas++;
        continue;
      }
      if (ancora && statSync(destino).isFile() && destino.endsWith('.md')) {
        if (!ancoras(destino).has(decodeURIComponent(ancora))) {
          console.log(`ÂNCORA INEXISTENTE: ${nome}:${i + 1} → ${alvo}`);
          falhas++;
        }
      }
    }
  });
}

if (falhas > 0) {
  console.log(`\n${falhas} problema(s) em ${conferidos} link(s).`);
  process.exit(1);
}
console.log(`OK: ${conferidos} link(s) conferidos.`);
