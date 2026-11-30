// Confere os links dos cinco documentos: âncoras internas, links para os
// outros documentos do conjunto (com âncora), links relativos para fora da
// pasta, e as referências em texto "guia, seção N" e "seção N".
//
// uso: node docs/references/agentes-ia/scripts/verificar-links.mjs
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  DOCUMENTOS,
  PASTA,
  ancora,
  documento,
  lerLf,
  semBlocos,
} from './comum.mjs';

// Os cinco documentos e o README da pasta.
const ARQUIVOS = [...DOCUMENTOS, 'README.md'];

const info = {};
for (const nome of ARQUIVOS) {
  const linhas = semBlocos(lerLf(documento(nome)));
  const titulos = linhas
    .filter((l) => /^#{1,6} /.test(l))
    .map((l) => l.replace(/^#+ /, ''));
  const ancoras = new Set();
  for (const t of titulos) {
    let a = ancora(t);
    let n = 1;
    while (ancoras.has(a)) a = `${ancora(t)}-${n++}`;
    ancoras.add(a);
  }
  const numeros = new Set(
    titulos.map((t) => /^(\d+(?:\.\d+)*)\.? /.exec(t)?.[1]).filter(Boolean)
  );
  info[nome] = { linhas, ancoras, numeros };
}

let links = 0;
let problemas = 0;
const erro = (msg) => {
  problemas++;
  console.log(msg);
};

for (const nome of ARQUIVOS) {
  info[nome].linhas.forEach((linhaOriginal, i) => {
    // Código inline pode conter `](` sem ser link (expressões regulares).
    const linha = linhaOriginal.replace(/`[^`]*`/g, '');
    for (const m of linha.matchAll(/\]\(([^)\s]+)\)/g)) {
      const alvo = m[1];
      if (/^[a-z]+:/i.test(alvo)) continue; // http(s), mailto
      links++;
      const [arquivo, ancoraAlvo] = alvo.split('#');
      if (!arquivo) {
        if (!info[nome].ancoras.has(decodeURIComponent(ancoraAlvo)))
          erro(`${nome}:${i + 1} âncora inexistente #${ancoraAlvo}`);
        continue;
      }
      const caminho = resolve(PASTA, arquivo);
      if (!existsSync(caminho)) {
        erro(`${nome}:${i + 1} arquivo inexistente ${alvo}`);
        continue;
      }
      const doConjunto =
        dirname(caminho) === PASTA && info[arquivo.replace(/^\.\//, '')];
      if (
        ancoraAlvo &&
        doConjunto &&
        !doConjunto.ancoras.has(decodeURIComponent(ancoraAlvo))
      )
        erro(
          `${nome}:${i + 1} âncora inexistente em ${arquivo}: #${ancoraAlvo}`
        );
    }
  });
}

// Referências em texto na referência principal.
const ref = info['agentes-ia-referencia.md'];
const guia = info['agentes-ia-guia-de-reproducao.md'];
ref.linhas.forEach((linha, i) => {
  for (const m of linha.matchAll(
    /[Gg]uia,? (?:seç(?:ão|ões) )?(\d+(?:\.\d+)?)/g
  ))
    if (!guia.numeros.has(m[1]))
      erro(`referência:${i + 1} guia ${m[1]} não existe`);
  const semGuia = linha.replace(/[Gg]uia,? (?:seç(?:ão|ões) )?[\d., e]+/g, '');
  for (const m of semGuia.matchAll(/seç(?:ão|ões) (\d+(?:\.\d+)?)/g))
    if (!ref.numeros.has(m[1]))
      erro(`referência:${i + 1} seção ${m[1]} não existe`);
});
// Nos outros documentos: "referência, seção N".
for (const nome of DOCUMENTOS) {
  if (nome === 'agentes-ia-referencia.md') continue;
  info[nome].linhas.forEach((linha, i) => {
    for (const m of linha.matchAll(/referência, seção ([\d.]+)/g)) {
      const n = m[1].replace(/\.$/, '');
      if (!ref.numeros.has(n))
        erro(`${nome}:${i + 1} referência, seção ${n} não existe`);
    }
  });
}

console.log(`links conferidos: ${links}; problemas: ${problemas}`);
process.exitCode = problemas ? 1 : 0;
