// Confere que cada bloco literal dos anexos A e B é cópia fiel do arquivo
// de origem no repositório. Cada bloco vem depois de um título
// "### ID `caminho`"; o fim de linha é normalizado (102 e 111 estão em
// CRLF na origem).
//
// uso: node docs/references/agentes-ia/scripts/verificar-anexos.mjs
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, documento, lerLf } from './comum.mjs';

const ANEXOS = ['agentes-ia-anexo-a-sql.md', 'agentes-ia-anexo-b-codigo.md'];

let falhas = 0;
for (const anexo of ANEXOS) {
  const linhas = lerLf(documento(anexo)).split('\n');
  let iguais = 0;
  let diferentes = 0;
  for (let i = 0; i < linhas.length; i++) {
    const titulo = /^### \S+ `([^`]+)`$/.exec(linhas[i]);
    if (!titulo) continue;
    let j = i + 1;
    while (j < linhas.length && !/^`{3,}(ts|sql)$/.test(linhas[j])) j++;
    const cerca = /^(`{3,})/.exec(linhas[j] ?? '')?.[1];
    if (!cerca) {
      diferentes++;
      console.log(`SEM BLOCO depois de ${titulo[1]} (${anexo}:${i + 1})`);
      continue;
    }
    let fim = j + 1;
    while (fim < linhas.length && linhas[fim] !== cerca) fim++;
    const bloco = linhas.slice(j + 1, fim).join('\n');
    const origem = join(RAIZ, titulo[1]);
    if (!existsSync(origem)) {
      diferentes++;
      console.log(`ORIGEM AUSENTE ${titulo[1]}`);
      i = fim;
      continue;
    }
    const fonte = readFileSync(origem, 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/\n+$/, '');
    if (bloco === fonte) iguais++;
    else {
      diferentes++;
      const a = bloco.split('\n');
      const b = fonte.split('\n');
      let k = 0;
      while (k < a.length && k < b.length && a[k] === b[k]) k++;
      console.log(
        `DIFERE ${titulo[1]} na linha ${k + 1}\n  anexo: ${a[k]}\n  fonte: ${b[k]}`
      );
    }
    i = fim;
  }
  console.log(
    `${anexo}: ${iguais} blocos idênticos, ${diferentes} com problema`
  );
  falhas += diferentes;
}
process.exitCode = falhas ? 1 : 0;
