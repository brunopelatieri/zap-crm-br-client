// Regenera os blocos literais dos anexos A e B a partir dos arquivos de
// origem (SPEC 092 D-20). Para cada título "### A.x.y `caminho`" ou
// "### B.x.y `caminho`", troca o bloco cercado seguinte (```ts ou ```sql) pelo
// conteúdo atual do arquivo e atualiza o "(N linhas)" da linha "Cópia
// literal" que vem entre o título e o bloco. O fim de linha é normalizado
// para LF (102 e 111 estão em CRLF na origem), como em `verificar-anexos.mjs`.
//
// Depois de rodar, formate os anexos (`npx prettier --write`) e rode de novo
// com `--check`: o esperado é nenhuma diferença.
//
// uso:
//   node docs/references/agentes-ia/scripts/regenerar-anexos.mjs          (grava)
//   node docs/references/agentes-ia/scripts/regenerar-anexos.mjs --check  (só lista)
//
// Sai com código 1 se algum caminho de origem não existir ou, com --check, se
// algum bloco diferir do arquivo.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ, documento, lerLf } from './comum.mjs';

const ANEXOS = ['agentes-ia-anexo-a-sql.md', 'agentes-ia-anexo-b-codigo.md'];
const soChecar = process.argv.includes('--check');

let problemas = 0;
let diferentes = 0;

for (const anexo of ANEXOS) {
  const caminhoAnexo = documento(anexo);
  const linhas = lerLf(caminhoAnexo).split('\n');
  const saida = [];
  let blocos = 0;
  let mudados = 0;

  for (let i = 0; i < linhas.length; i++) {
    const titulo = /^### \S+ `([^`]+)`$/.exec(linhas[i]);
    if (!titulo) {
      saida.push(linhas[i]);
      continue;
    }
    // O título, o texto até a cerca de abertura e o bloco.
    let j = i + 1;
    while (j < linhas.length && !/^`{3,}(ts|sql)$/.test(linhas[j])) j++;
    const cerca = /^(`{3,})/.exec(linhas[j] ?? '')?.[1];
    if (!cerca) {
      problemas++;
      console.log(`SEM BLOCO depois de ${titulo[1]} (${anexo}:${i + 1})`);
      saida.push(linhas[i]);
      continue;
    }
    let fim = j + 1;
    while (fim < linhas.length && linhas[fim] !== cerca) fim++;

    const origem = join(RAIZ, titulo[1]);
    if (!existsSync(origem)) {
      problemas++;
      console.log(`ORIGEM AUSENTE ${titulo[1]}`);
      saida.push(...linhas.slice(i, fim + 1));
      i = fim;
      continue;
    }
    const fonte = readFileSync(origem, 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/\n+$/, '');
    const novoBloco = fonte.split('\n');
    const antigo = linhas.slice(j + 1, fim).join('\n');
    blocos++;

    // Texto entre o título e a cerca: só o "(N linhas)" é atualizado.
    const meio = linhas
      .slice(i + 1, j)
      .map((l) =>
        l.replace(
          /^(\*\*Cópia literal\*\* \()\d+( linhas?\))/,
          `$1${novoBloco.length}$2`
        )
      );
    const meioAntigo = linhas.slice(i + 1, j);
    const mudou = antigo !== fonte || meio.some((l, k) => l !== meioAntigo[k]);
    if (mudou) {
      mudados++;
      diferentes++;
      console.log(`${soChecar ? 'DIFERE' : 'REGENERADO'} ${titulo[1]}`);
    }

    saida.push(linhas[i], ...meio, linhas[j], ...novoBloco, linhas[fim]);
    i = fim;
  }

  console.log(`${anexo}: ${blocos} blocos, ${mudados} diferentes da origem`);
  if (!soChecar && mudados) writeFileSync(caminhoAnexo, saida.join('\n'));
}

if (soChecar) process.exitCode = problemas || diferentes ? 1 : 0;
else process.exitCode = problemas ? 1 : 0;
