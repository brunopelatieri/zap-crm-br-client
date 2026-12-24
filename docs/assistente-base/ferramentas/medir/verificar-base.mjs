// Verifica os documentos de base/ contra as regras mecânicas de
// fontes/como-escrever.md, usando o fatiador e as travas do produto.
//
//   node --import ./registrar.mjs verificar-base.mjs [arquivo.md ...]
//
// Sem argumentos, verifica a base inteira. Sai com código 1 se houver problema.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chunkText } = await import('@/lib/ai/chunk');
const { extractLinks } = await import('@/lib/ai/output-guard');
const { maskPersonalData } = await import('@/lib/ai/tuning/mask');

const RAIZ = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const manifesto = JSON.parse(
  readFileSync(path.join(RAIZ, 'manifesto.json'), 'utf8')
);
const noManifesto = new Set(
  manifesto.documentos.map((d) => d.arquivo.replace(/^base\//, ''))
);
const naPasta = readdirSync(path.join(RAIZ, 'base')).filter((f) =>
  f.endsWith('.md')
);
const pedidos = process.argv.slice(2).map((a) => path.basename(a));
const arquivos = pedidos.length ? pedidos : naPasta;

const problemas = [];
const anotar = (arquivo, texto) => problemas.push(`${arquivo}: ${texto}`);
for (const f of naPasta)
  if (!noManifesto.has(f)) anotar(f, 'fora do manifesto');
for (const f of noManifesto)
  if (!naPasta.includes(f)) anotar(f, 'no manifesto, mas não existe');

let trechos = 0;
let maior = 0;
for (const arquivo of arquivos) {
  const texto = readFileSync(path.join(RAIZ, 'base', arquivo), 'utf8').replace(
    /\r\n?/g,
    '\n'
  );
  const linhas = texto.split('\n');
  const titulo = /^# (.+)$/.exec(linhas[0] ?? '');
  if (!titulo) anotar(arquivo, 'primeira linha não é "# Título"');
  else if (titulo[1].length > 60)
    anotar(arquivo, `título com ${titulo[1].length} caracteres (máx. 60)`);
  if (/\[VERIFICAR\]/.test(texto)) anotar(arquivo, 'contém [VERIFICAR]');
  if (/\*\*|__|`|^\s*\|.*\|\s*$|!\[|\]\(/m.test(texto))
    anotar(arquivo, 'contém Markdown além de cabeçalho e lista');
  if (/^#{3,} /m.test(texto)) anotar(arquivo, 'usa cabeçalho ### ou menor');
  const links = extractLinks(texto);
  if (links.length)
    anotar(arquivo, `parece link: ${links.slice(0, 5).join(', ')}`);
  if (maskPersonalData(texto) !== texto) {
    const mascarado = maskPersonalData(texto).split('\n');
    const onde = linhas.findIndex((l, i) => l !== mascarado[i]);
    anotar(
      arquivo,
      `dado que seria mascarado na linha ${onde + 1}: ${mascarado[onde]?.slice(0, 120)}`
    );
  }
  const vistos = new Set();
  let atual = null;
  let corpo = 0;
  const fechar = () => {
    if (atual !== null && corpo > 850)
      anotar(arquivo, `seção "${atual}" com ${corpo} caracteres (máx. 850)`);
  };
  for (const linha of linhas.slice(1)) {
    const h = /^## (.+)$/.exec(linha);
    if (h) {
      fechar();
      atual = h[1];
      corpo = 0;
      if (atual.length > 80)
        anotar(
          arquivo,
          `cabeçalho com ${atual.length} caracteres (máx. 80): ${atual}`
        );
      if (vistos.has(atual)) anotar(arquivo, `cabeçalho repetido: ${atual}`);
      vistos.add(atual);
    } else {
      corpo += linha.length + 1;
    }
  }
  fechar();
  const fatias = chunkText(texto);
  trechos += fatias.length;
  for (const c of fatias) {
    const tamanho = (c.content ?? c).length;
    maior = Math.max(maior, tamanho);
    if (tamanho > 1200)
      anotar(arquivo, `trecho com ${tamanho} caracteres (máx. 1.200)`);
  }
}
console.log(
  `${arquivos.length} arquivo(s), ${trechos} trechos, maior trecho com ${maior} caracteres`
);
if (problemas.length) {
  console.log(`${problemas.length} problema(s):`);
  for (const p of problemas) console.log(`- ${p}`);
  process.exit(1);
}
console.log('sem problemas');
