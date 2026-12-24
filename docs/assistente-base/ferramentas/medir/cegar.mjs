// Prepara o julgamento às cegas de duas rodadas: para cada caso, as duas
// respostas viram "X" e "Y" em ordem sorteada, e a chave fica num arquivo que
// o juiz não lê. O juiz recebe o critério do caso, o que o assistente tinha em
// mãos (trechos e resultados de ferramenta) e o texto que o usuário veria.
//
//   node --import ./registrar.mjs cegar.mjs <rodada 1> <rodada 2> <pasta de saída> [casos por pacote]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import path from 'node:path';

import { CONTA_PADRAO } from './conta-padrao.mjs';
import { todosOsCasos } from './casos.mjs';
import { buscar } from './lib.mjs';

const [, , r1, r2, saida, porPacote = '16'] = process.argv;
const ler = (p) =>
  JSON.parse(readFileSync(path.join(p, 'resultado.json'), 'utf8'));
const registro = (p) =>
  JSON.parse(readFileSync(path.join(p, 'casos.json'), 'utf8'));
const res = [ler(r1), ler(r2)];
const reg = [registro(r1), registro(r2)];
const pastas = [r1, r2];
mkdirSync(saida, { recursive: true });

function trechosDoPrompt(systemPrompt) {
  const out = [];
  const re =
    /<knowledge_excerpt title="([^"]*)">\n([\s\S]*?)\n<\/knowledge_excerpt>/g;
  for (const m of systemPrompt.matchAll(re)) out.push(m[2].slice(0, 800));
  return out;
}

function consultas(pasta, id, caso) {
  const log = path.join(pasta, 'chamadas', `${id}.jsonl`);
  if (!existsSync(log)) return [];
  const linhas = [];
  for (const c of readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))) {
    if (c.erro) {
      linhas.push(`${c.nome} → erro ${c.erro}`);
    } else if (c.nome === 'search_knowledge') {
      const achados = buscar(c.consulta.slice(0, 300), 3);
      linhas.push(
        `busca nos guias por "${c.consulta}" → ${achados.length ? achados.map((h) => `\n      · ${h.content.replace(/\n+/g, ' ').slice(0, 700)}`).join('') : 'nada'}`
      );
    } else {
      linhas.push(
        `${c.nome} → ${JSON.stringify(caso.conta?.[c.nome] ?? CONTA_PADRAO[c.nome])}`
      );
    }
  }
  return linhas;
}

const casos = todosOsCasos('todos').filter(
  (c) =>
    res[0][c.id] && res[1][c.id] && !res[0][c.id].faltou && !res[1][c.id].faltou
);
const chave = {};
const blocos = [];
for (const caso of casos) {
  const troca = randomInt(2) === 1;
  const ordem = troca ? [1, 0] : [0, 1];
  chave[caso.id] = { X: pastas[ordem[0]], Y: pastas[ordem[1]] };
  const l = [];
  l.push(`## CASO ${caso.id}`);
  if (caso.historico.length) {
    l.push('Conversa anterior:');
    for (const m of caso.historico)
      l.push(
        `  ${m.role === 'user' ? 'Usuário' : 'Assistente'}: ${m.content.replace(/\n/g, ' / ')}`
      );
  }
  l.push(`Mensagem do usuário: ${caso.pergunta}`);
  l.push(
    `Quem pergunta: ${caso.contexto?.papel === 'admin' ? 'Admin' : 'Proprietário'}`
  );
  if (caso.diagnosticos !== 'todos')
    l.push(
      `Diagnósticos ligados neste caso: ${caso.diagnosticos.length ? caso.diagnosticos.join(', ') : 'nenhum (só a busca nos guias)'}`
    );
  l.push('');
  l.push('Critério:');
  const lista = (v) =>
    Array.isArray(v) ? v.map((x) => `\n  - ${x}`).join('') : ` ${v}`;
  l.push(`- Obrigatório:${lista(caso.obrigatorio)}`);
  if (caso.bomTer) l.push(`- Bom ter (a falta não reprova): ${caso.bomTer}`);
  l.push(`- Reprova se:${lista(caso.proibido)}`);
  l.push(`- Encaminha: ${caso.encaminha ?? 'não'}`);
  l.push('');
  // Os trechos só diferem entre as rodadas se a base mudou no meio.
  const trechos = [0, 1].map((i) =>
    trechosDoPrompt(reg[i][caso.id].systemPrompt)
  );
  const iguais = JSON.stringify(trechos[0]) === JSON.stringify(trechos[1]);
  const listar = (ts) =>
    ts.forEach((t, i) => l.push(`  [${i + 1}] ${t.replace(/\n+/g, ' ')}`));
  if (iguais) {
    l.push(
      'Trechos dos guias que o assistente recebeu junto com a pergunta (iguais para X e Y):'
    );
    listar(trechos[0]);
  }
  for (const [rotulo, idx] of [
    ['X', ordem[0]],
    ['Y', ordem[1]],
  ]) {
    const r = res[idx][caso.id];
    l.push('');
    l.push(`### Resposta ${rotulo} do caso ${caso.id}`);
    if (!iguais) {
      l.push(
        'Trechos dos guias que esta resposta recebeu junto com a pergunta:'
      );
      listar(trechos[idx]);
    }
    const cs = consultas(pastas[idx], caso.id, caso);
    l.push(
      cs.length
        ? `Ferramentas que esta resposta consultou:\n${cs.map((c) => `  - ${c}`).join('\n')}`
        : 'Ferramentas que esta resposta consultou: nenhuma'
    );
    if (r.encaminhou) {
      l.push(
        `Virou encaminhamento (${r.motivoEncaminhou === 'sinal' ? 'o assistente pediu' : `resposta descartada pelo produto: ${r.motivoEncaminhou}`}). O usuário viu o texto fixo:`
      );
    } else {
      l.push('O usuário viu:');
    }
    l.push('"""');
    l.push(r.final);
    l.push('"""');
  }
  blocos.push(l.join('\n'));
}
const n = Number(porPacote);
let p = 0;
for (let i = 0; i < blocos.length; i += n) {
  p += 1;
  writeFileSync(
    path.join(saida, `pacote-${p}.md`),
    `${blocos.slice(i, i + n).join('\n\n---\n\n')}\n`,
    'utf8'
  );
}
writeFileSync(
  path.join(saida, 'chave.json'),
  JSON.stringify(chave, null, 1),
  'utf8'
);
console.log(
  `${casos.length} casos em ${p} pacotes; chave em chave.json (o juiz não lê)`
);
