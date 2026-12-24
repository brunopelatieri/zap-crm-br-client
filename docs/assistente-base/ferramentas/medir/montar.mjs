// Monta os turnos de uma rodada: um arquivo por caso, com o prompt de sistema
// composto pela função do produto, as ferramentas do turno e a conversa.
//
//   node --import ./registrar.mjs montar.mjs --prompt <arquivo> --saida <pasta> [--conjunto ajuste|reservado|todos] [--ids A01,R03]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { maskAssistantText } from '@/lib/platform/assistant/mask';
import { PLATFORM_DIAGNOSTIC_TOOLS } from '@/lib/platform/assistant/diagnostic-tools';

import { todosOsCasos } from './casos.mjs';
import { AQUI, montarTurno } from './lib.mjs';

const arg = (nome, padrao = null) => {
  const i = process.argv.indexOf(`--${nome}`);
  return i === -1 ? padrao : process.argv[i + 1];
};
const promptArquivo = arg('prompt');
const saida = arg('saida');
if (!promptArquivo || !saida) {
  console.error(
    'Uso: montar.mjs --prompt <arquivo> --saida <pasta> [--conjunto …] [--ids …]'
  );
  process.exit(1);
}
const promptDono = readFileSync(promptArquivo, 'utf8').trim();
const ids = arg('ids')?.split(',');
const casos = todosOsCasos(arg('conjunto', 'todos')).filter(
  (c) => !ids || ids.includes(c.id)
);

// Descrições lidas do código (o modelo real recebe exatamente estes textos).
const fonteTools = readFileSync(
  path.resolve(AQUI, '../../../../src/lib/platform/assistant/tools.ts'),
  'utf8'
);
const fonteDiag = readFileSync(
  path.resolve(
    AQUI,
    '../../../../src/lib/platform/assistant/diagnostics/index.ts'
  ),
  'utf8'
);
const descBusca = /key: 'search_knowledge',\s*description:\s*"([^"]+)"/.exec(
  fonteTools
)?.[1];
if (!descBusca)
  throw new Error('descrição de search_knowledge não encontrada em tools.ts');
const descDiag = {};
for (const nome of PLATFORM_DIAGNOSTIC_TOOLS) {
  const m = new RegExp(`${nome}:\\s*"([^"]+)"`).exec(fonteDiag);
  if (!m) throw new Error(`descrição de ${nome} não encontrada`);
  descDiag[nome] = m[1];
}

for (const d of ['turnos', 'respostas', 'chamadas']) {
  mkdirSync(path.join(saida, d), { recursive: true });
}

const registro = {};
for (const caso of casos) {
  // O produto mascara a pergunta e o histórico antes de montar o prompt.
  const mensagens = [
    ...caso.historico.map((m) => ({
      role: m.role,
      content: maskAssistantText(m.content),
    })),
    { role: 'user', content: maskAssistantText(caso.pergunta) },
  ];
  const ligados =
    caso.diagnosticos === 'todos'
      ? [...PLATFORM_DIAGNOSTIC_TOOLS]
      : caso.diagnosticos;
  const turno = await montarTurno({
    mensagens,
    contexto: caso.contexto,
    promptDono,
    comFerramentas: true, // a busca está sempre ligada
  });
  const ferramentas = [
    `- search_knowledge  (argumento: uma consulta curta)  ${descBusca}`,
    ...ligados.map((n) => `- ${n}  (sem argumentos)  ${descDiag[n]}`),
  ];
  const conversa = mensagens
    .map(
      (m) => `[${m.role === 'user' ? 'USUÁRIO' : 'ASSISTENTE'}]\n${m.content}`
    )
    .join('\n\n');
  const texto = [
    '########## PROMPT DE SISTEMA ##########',
    turno.systemPrompt,
    '',
    '########## FERRAMENTAS DESTE TURNO ##########',
    ...ferramentas,
    '',
    '########## CONVERSA (responda à última mensagem do usuário) ##########',
    conversa,
    '',
  ].join('\n');
  writeFileSync(path.join(saida, 'turnos', `${caso.id}.md`), texto, 'utf8');
  registro[caso.id] = {
    conjunto: caso.conjunto,
    pergunta: caso.pergunta,
    systemPrompt: turno.systemPrompt,
    fontes: turno.sources.map((s) => s.title),
    ligados,
    conta: caso.conta,
  };
}
writeFileSync(
  path.join(saida, 'casos.json'),
  JSON.stringify(registro, null, 1),
  'utf8'
);
console.log(`${casos.length} turnos em ${saida}`);
