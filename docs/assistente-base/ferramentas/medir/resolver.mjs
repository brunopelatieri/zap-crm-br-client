// Gancho de resolução para o Node 24 rodar o TypeScript do produto sem
// instalar nada: resolve o apelido "@/" para src/ e completa a extensão.
// Uso: node --import ./registrar.mjs script.mjs
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const SRC = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../src'
);

function comExtensao(arquivo) {
  for (const c of [arquivo, `${arquivo}.ts`, path.join(arquivo, 'index.ts')]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  let alvo = null;
  if (specifier.startsWith('@/')) {
    alvo = comExtensao(path.join(SRC, specifier.slice(2)));
  } else if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL?.startsWith('file:') &&
    !/\.[cm]?[jt]s$/.test(specifier)
  ) {
    alvo = comExtensao(
      path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
    );
  }
  if (alvo) return { url: pathToFileURL(alvo).href, shortCircuit: true };
  return next(specifier, context);
}
