// Gera e confere o anexo de código literal do conjunto de referência MCP
// (`mcp-anexo-codigo.md`). Sem dependências: só Node (18 ou mais).
//
//   node docs/references/mcp/scripts/anexo.mjs gerar     reescreve o anexo
//   node docs/references/mcp/scripts/anexo.mjs conferir  sai com 1 se o
//                                                        anexo divergir
//
// Só faz sentido DENTRO do repositório de origem (ZAP CRM BR): compara o
// anexo com os arquivos de `mcp-server/`, `src/`, `supabase/` e
// `scripts/`. Num projeto que copiou esta pasta, os arquivos de origem não
// existem e o `conferir` falha por isso, como esperado.
//
// O anexo é GERADO: não o edite à mão. Para incluir ou tirar um arquivo,
// mude a lista PARTES abaixo, rode `gerar` e depois o Prettier do
// repositório (`npx prettier --write docs/references/mcp/`). Cada bloco leva
// `<!-- prettier-ignore -->`; o Prettier só realinha o texto em volta, por
// isso o `conferir` compara bloco a bloco, não o arquivo inteiro.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTA = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(PASTA, '..', '..', '..');
const ANEXO = join(PASTA, 'mcp-anexo-codigo.md');

/** Partes do anexo, na ordem de leitura recomendada. */
const PARTES = [
  {
    titulo: 'Parte A — Servidor MCP (pacote `mcp-server/`)',
    texto:
      'O servidor inteiro, menos as ferramentas de cada recurso (só `automations.ts` entra, como exemplo completo de um conjunto). Ordem: entrada, configuração, conjuntos e categorias, cliente HTTP, definição declarativa, portões de confirmação, tratamento de erro, registro.',
    arquivos: [
      ['A-1', 'mcp-server/src/index.ts', 'Entrada: stdio, log só em stderr'],
      ['A-2', 'mcp-server/src/version.ts', 'Versão lida do package.json'],
      [
        'A-3',
        'mcp-server/src/config.ts',
        'Variáveis de ambiente, sinônimos, tempo limite',
      ],
      ['A-4', 'mcp-server/src/toolsets.ts', 'Conjuntos, categorias e travas'],
      [
        'A-5',
        'mcp-server/src/client.ts',
        'Cliente HTTP: envelope, erros, Idempotency-Key, repetição',
      ],
      [
        'A-6',
        'mcp-server/src/tools/define.ts',
        'defineTool: invariantes impostas no carregamento',
      ],
      [
        'A-7',
        'mcp-server/src/tools/confirm.ts',
        'Portões: confirm, expected_name, edição em produção, quoted()',
      ],
      [
        'A-8',
        'mcp-server/src/tools/shared.ts',
        'Resultado JSON, erro com details e dica do próximo passo',
      ],
      [
        'A-9',
        'mcp-server/src/tools/index.ts',
        'Registro filtrado por conjunto × trava',
      ],
      [
        'A-10',
        'mcp-server/src/tools/automations.ts',
        'Exemplo completo de conjunto: leitura, criação, edição em produção, ativação, exclusão, resource',
      ],
    ],
  },
  {
    titulo: 'Parte B — Empacotamento e distribuição',
    texto:
      'Manifesto da extensão `.mcpb` (Claude Desktop), metadados do registro MCP, `package.json` e o script que confere versões e empacota.',
    arquivos: [
      ['B-1', 'mcp-server/package.json', 'bin, files, engines, prepublishOnly'],
      [
        'B-2',
        'mcp-server/manifest.json',
        'Manifesto .mcpb: user_config, campo sensível, mcp_config',
      ],
      [
        'B-3',
        'mcp-server/server.json',
        'Registro MCP: pacote npm, transporte stdio, variáveis',
      ],
      [
        'B-4',
        'mcp-server/scripts/pack-mcpb.mjs',
        'Confere versões, builda, empacota com a CLI oficial',
      ],
      ['B-5', 'mcp-server/tsconfig.json', 'TypeScript (NodeNext)'],
      ['B-6', 'mcp-server/tsconfig.build.json', 'Build só de src/ sem testes'],
    ],
  },
  {
    titulo: 'Parte C — Testes de aceite do servidor MCP',
    texto:
      'Os três testes que fixam o contrato do servidor: configuração, portões de confirmação e o registro (que ferramenta existe em cada combinação de conjunto e trava, escrito à mão, sem derivar do código testado).',
    arquivos: [
      [
        'C-1',
        'mcp-server/src/config.test.ts',
        'Variáveis, sinônimos, ${...} não resolvido, tempo limite',
      ],
      [
        'C-2',
        'mcp-server/src/tools/confirm.test.ts',
        'Recusa sem confirm, nome que não bate, quoted()',
      ],
      [
        'C-3',
        'mcp-server/src/tools/registration.test.ts',
        'Lista exata de ferramentas por conjunto × trava; invariantes de defineTool',
      ],
    ],
  },
  {
    titulo: 'Parte D — Lado da API pública (guardas e camada de serviço)',
    texto:
      'O que o servidor MCP pressupõe da API que ele envolve: autenticação por chave com inquilino fixo, escopos, item de plano, orçamento de escrita de configuração, `dry_run`, `Idempotency-Key`, envelope de erro e a camada de serviço compartilhada entre o painel e a API. Imports `@/lib/...` fora desta lista são portas do original (seção 6 da referência).',
    arquivos: [
      [
        'D-1',
        'src/lib/auth/api-context.ts',
        'requireApiKey: chave → inquilino, escopo, conta bloqueada, limite por chave',
      ],
      [
        'D-2',
        'src/lib/api-keys/scopes.ts',
        'Escopos <recurso>:<ação>, sem migração',
      ],
      [
        'D-3',
        'src/lib/api/v1/respond.ts',
        'ApiError, envelope { data } / { error: { code, message, details } }',
      ],
      [
        'D-4',
        'src/lib/api/v1/guards.ts',
        'Ordem única: plano, orçamento de configuração, balde próprio',
      ],
      [
        'D-5',
        'src/lib/api/v1/plan-feature.ts',
        'Item de plano estrito e não estrito, falha fechada',
      ],
      [
        'D-6',
        'src/lib/api/v1/config-write-limit.ts',
        'Orçamento de escrita de configuração por chave',
      ],
      [
        'D-7',
        'src/lib/api/v1/quota.ts',
        'Quota do banco → 403 quota_exceeded com details',
      ],
      [
        'D-8',
        'src/lib/api/v1/dry-run.ts',
        '?dry_run= estrito, resposta 200 com valid/issues',
      ],
      [
        'D-9',
        'src/lib/api/v1/idempotency.ts',
        'withIdempotency: impressão do pedido, reserva, repetição, liberação',
      ],
      [
        'D-10',
        'src/lib/api/v1/pagination.ts',
        'Cursor estrito (keyset created_at + id)',
      ],
      [
        'D-11',
        'src/lib/service/types.ts',
        'ServiceCtx, ServiceActor, ServiceError, WriteOutcome',
      ],
      [
        'D-12',
        'src/lib/service/context.ts',
        'Contexto por porta, ator da atividade, commitWrite',
      ],
      [
        'D-13',
        'src/lib/service/errors.ts',
        'Construtores de erro, log sem dado pessoal, throwIfQuota',
      ],
      ['D-14', 'src/lib/service/respond.ts', 'Adaptadores: v1 e rota interna'],
      [
        'D-15',
        'src/lib/service/read-after-write.ts',
        'Releitura que falha não vira 5xx',
      ],
    ],
  },
  {
    titulo: 'Parte E — SQL da idempotência',
    texto:
      'A tabela e as três funções atômicas que sustentam o `Idempotency-Key`, e o script que prova a migração (escreve e reverte; rodar só onde o responsável autorizar).',
    arquivos: [
      [
        'E-1',
        'supabase/migrations/109_api_idempotency_keys.sql',
        'Tabela, claim/complete/release, só service_role',
      ],
      [
        'E-2',
        'scripts/verify-109-api-idempotency-keys.sql',
        'Prova da 109 dentro de uma transação revertida',
      ],
    ],
  },
];

const LINGUAGEM = { ts: 'ts', mjs: 'js', json: 'json', sql: 'sql' };

function lerLf(caminho) {
  return readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');
}

function linguagemDe(caminho) {
  const ext = caminho.split('.').pop();
  return LINGUAGEM[ext] ?? '';
}

/** Cerca maior que qualquer sequência de crases do conteúdo. */
function cercaPara(conteudo) {
  const maior = Math.max(
    0,
    ...(conteudo.match(/`+/g) ?? []).map((s) => s.length)
  );
  return '`'.repeat(Math.max(3, maior + 1));
}

function ancora(id, caminho) {
  // Mesmo algoritmo de âncora do GitHub para "### A-1 `mcp-server/src/index.ts`".
  return `${id} ${caminho}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function gerarTexto() {
  const faltando = [];
  const linhas = [];
  linhas.push('# MCP — Anexo de código literal');
  linhas.push('');
  linhas.push(
    '> **Gerado** por `scripts/anexo.mjs gerar` a partir do repositório do ZAP CRM BR. Não edite à mão: mude a lista do script e gere de novo. `scripts/anexo.mjs conferir` prova que cada bloco é idêntico ao arquivo de origem (fim de linha normalizado para LF).'
  );
  linhas.push('>');
  linhas.push(
    '> **Como usar.** Este anexo é **fonte**, não destino. Ele traz o código do original com os nomes dele (`WacrmClient`, `ZAPCRM_*`, `zapcrm://`, escopos do CRM) e com os riscos conhecidos listados no apêndice F da referência. Leia a ficha do módulo na seção 9 de [`mcp-referencia.md`](./mcp-referencia.md) antes de abrir um bloco, e porte trocando as portas da seção 6. Nenhum segredo aparece aqui: os valores de exemplo são marcadores.'
  );
  linhas.push('');
  linhas.push('## Índice');
  linhas.push('');
  linhas.push('| Bloco | Arquivo | O que mostra |');
  linhas.push('| --- | --- | --- |');
  for (const parte of PARTES) {
    for (const [id, caminho, nota] of parte.arquivos) {
      linhas.push(
        `| [${id}](#${ancora(id, caminho)}) | \`${caminho}\` | ${nota} |`
      );
    }
  }
  linhas.push('');
  for (const parte of PARTES) {
    linhas.push('---');
    linhas.push('');
    linhas.push(`## ${parte.titulo}`);
    linhas.push('');
    linhas.push(parte.texto);
    linhas.push('');
    for (const [id, caminho, nota] of parte.arquivos) {
      const origem = join(RAIZ, caminho);
      if (!existsSync(origem)) {
        faltando.push(caminho);
        continue;
      }
      const conteudo = lerLf(origem).replace(/\n$/, '');
      const cerca = cercaPara(conteudo);
      const total = conteudo.split('\n').length;
      linhas.push(`### ${id} \`${caminho}\``);
      linhas.push('');
      linhas.push(`${nota}. ${total} linhas.`);
      linhas.push('');
      // O Prettier do repositório formataria o código embutido (o
      // package.json, por exemplo) e o bloco deixaria de ser literal.
      linhas.push('<!-- prettier-ignore -->');
      linhas.push(`${cerca}${linguagemDe(caminho)}`);
      linhas.push(conteudo);
      linhas.push(cerca);
      linhas.push('');
    }
  }
  return { texto: linhas.join('\n'), faltando };
}

const modo = process.argv[2];
if (modo !== 'gerar' && modo !== 'conferir') {
  console.error(
    'uso: node docs/references/mcp/scripts/anexo.mjs gerar|conferir'
  );
  process.exit(2);
}

const { texto, faltando } = gerarTexto();
if (faltando.length > 0) {
  console.error(
    `Arquivos de origem ausentes (este script só roda no repositório de origem):\n  ${faltando.join('\n  ')}`
  );
  process.exit(1);
}

/**
 * Blocos do anexo: cada título "### ID `caminho`" seguido do primeiro bloco
 * cercado. A conferência é bloco a bloco (e não do arquivo inteiro) porque
 * o Prettier do repositório realinha as tabelas do texto em volta.
 */
function blocosDoAnexo(texto) {
  const linhas = texto.split('\n');
  const blocos = new Map();
  for (let i = 0; i < linhas.length; i++) {
    const titulo = /^### (\S+) `([^`]+)`$/.exec(linhas[i]);
    if (!titulo) continue;
    let j = i + 1;
    while (j < linhas.length && !/^`{3,}/.test(linhas[j])) j++;
    const cerca = /^(`{3,})/.exec(linhas[j] ?? '')?.[1];
    if (!cerca) {
      blocos.set(titulo[2], { id: titulo[1], conteudo: null });
      continue;
    }
    let fim = j + 1;
    while (fim < linhas.length && linhas[fim] !== cerca) fim++;
    blocos.set(titulo[2], {
      id: titulo[1],
      conteudo: linhas.slice(j + 1, fim).join('\n'),
    });
  }
  return blocos;
}

if (modo === 'gerar') {
  writeFileSync(ANEXO, texto, 'utf8');
  const blocos = PARTES.reduce((n, p) => n + p.arquivos.length, 0);
  console.log(
    `Gerado ${ANEXO} (${blocos} blocos). Rode "npx prettier --write ${ANEXO}" e depois "conferir".`
  );
} else {
  const blocos = blocosDoAnexo(existsSync(ANEXO) ? lerLf(ANEXO) : '');
  let falhas = 0;
  let iguais = 0;
  for (const parte of PARTES) {
    for (const [id, caminho] of parte.arquivos) {
      const bloco = blocos.get(caminho);
      const origem = lerLf(join(RAIZ, caminho)).replace(/\n$/, '');
      if (!bloco || bloco.id !== id) {
        console.error(`AUSENTE no anexo: ${id} ${caminho}`);
        falhas++;
      } else if (bloco.conteudo !== origem) {
        console.error(`DIFERENTE da origem: ${id} ${caminho}`);
        falhas++;
      } else {
        iguais++;
      }
    }
  }
  const esperados = PARTES.reduce((n, p) => n + p.arquivos.length, 0);
  if (blocos.size !== esperados) {
    console.error(
      `O anexo tem ${blocos.size} blocos com título; a lista do script tem ${esperados}.`
    );
    falhas++;
  }
  if (falhas > 0) {
    console.error(
      `\n${falhas} problema(s). Rode "gerar", depois o Prettier, e revise a referência das peças que mudaram.`
    );
    process.exit(1);
  }
  console.log(`OK: ${iguais} blocos idênticos ao código de origem.`);
}
