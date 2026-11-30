// Utilidades compartilhadas pelos scripts de conferência do conjunto de
// referência de Agentes de IA. Sem dependências: só Node (18 ou mais).
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Pasta do conjunto (`docs/references/agentes-ia`). */
export const PASTA = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Raiz do repositório de origem (três níveis acima da pasta do conjunto). */
export const RAIZ = resolve(PASTA, '..', '..', '..');

/** Os cinco documentos do conjunto, na ordem de leitura. */
export const DOCUMENTOS = [
  'agentes-ia-referencia.md',
  'agentes-ia-guia-de-reproducao.md',
  'agentes-ia-anexo-a-sql.md',
  'agentes-ia-anexo-b-codigo.md',
  'agents-ai-components-architecture.md',
];

/** Texto do arquivo com fim de linha normalizado para LF. */
export function lerLf(caminho) {
  return readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
}

/** Caminho de um documento do conjunto. */
export function documento(nome) {
  return join(PASTA, nome);
}

/**
 * Linhas do Markdown com o conteúdo dos blocos cercados apagado (a linha
 * fica vazia, para a numeração continuar batendo com o arquivo).
 */
export function semBlocos(texto) {
  const saida = [];
  let cerca = null;
  for (const linha of texto.split('\n')) {
    const m = /^\s*(`{3,}|~{3,})/.exec(linha);
    if (m) {
      if (!cerca) cerca = m[1];
      else if (linha.trim().startsWith(cerca)) cerca = null;
      saida.push('');
      continue;
    }
    saida.push(cerca ? '' : linha);
  }
  return saida;
}

/** Âncora de um título, na regra do GitHub (mantém `_` e `-`). */
export function ancora(titulo) {
  return titulo
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}
