// Tabela de formatos do item 1 do apêndice F (guarda de links): o que o código
// ANTES da correção devolvia (registrado), o que o módulo real devolve hoje e o
// que a regra recomendada em F.2.2 devolve.
//
// Importa o módulo REAL `src/lib/ai/output-guard.ts` (só leitura). Ele não tem
// imports, então o Node executa o TypeScript direto, apagando os tipos (sem
// opção no Node 22.18 ou mais e no 23.6 ou mais; nas versões 22.6 a 22.17 e
// 23.0 a 23.5, rode com `--experimental-strip-types`).
//
// O código de origem já foi corrigido, então a coluna "hoje" (módulo real) tem
// de ser igual à "depois" (a expressão de F.2.2, escrita aqui como está na
// referência); a "antes" é o valor registrado do código antigo. O código de
// saída depende de: cada formato dar o resultado esperado "depois", o módulo
// real concordar com ele (quando está presente) e as frases comuns de
// atendimento não mudarem de extração.
//
// uso: node docs/references/agentes-ia/scripts/testar-guarda-links.mjs
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PASTA, RAIZ, lerLf } from './comum.mjs';

// O Node avisa ao reinterpretar o .ts como módulo ES; o aviso não importa aqui.
process.removeAllListeners('warning');
// Sem o módulo de origem (fora deste repositório, ou Node sem apagamento de
// tipos), a coluna "hoje" mostra o valor registrado na referência e só a
// correção recomendada é testada.
let extrairHoje = null;
let proibidosHoje = null;
const MODULO = join(RAIZ, 'src/lib/ai/output-guard.ts');
if (existsSync(MODULO)) {
  try {
    ({ extractLinks: extrairHoje, findDisallowedLinks: proibidosHoje } =
      await import(pathToFileURL(MODULO).href));
  } catch (err) {
    console.log(
      `aviso: não foi possível executar ${MODULO} (${err?.code ?? err?.name}); a coluna "hoje" mostra o valor registrado`
    );
  }
} else {
  console.log(
    'aviso: módulo de origem ausente; a coluna "hoje" mostra o valor registrado'
  );
}

// ---------- A correção recomendada (F.2.2) ----------
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}\-]{0,61}[\p{L}\p{N}])?`;
const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1?\d?\d)`;
const REST = String.raw`(?::\d{1,5})?(?:[\/?#][^\s<>"'\x60]*)?`;
const TLD = String.raw`(?:xn--[a-z0-9]{1,59}|\p{L}{2,24})`;
// Esquema com usuário (`ftp://user:pw@host`): o link inteiro, para o `@` não ser
// lido como o de um e-mail. Esquema de até 32 caracteres (linear).
const SCHEME_USERINFO = String.raw`[a-z][a-z0-9+.\-]{0,31}:\/\/[^\s<>"'\x60@\/?#]*@[^\s<>"'\x60]+`;
const LINK_RE = new RegExp(
  String.raw`https?:\/\/[^\s<>"'\x60]+` +
    `|${SCHEME_USERINFO}` +
    String.raw`|(?<![\p{L}\p{N}])www\.[^\s<>"'\x60]+` +
    String.raw`|(?<![@\p{L}\p{N}])(?<![@\p{L}\p{N}]\.)(?:${LABEL}\.)+${TLD}(?![\p{L}\p{N}])${REST}` +
    String.raw`|(?<![\p{N}.])(?:${OCTET}\.){3}${OCTET}(?![\p{N}])${REST}`,
  'giu'
);
const ALT_DOTS = /[。．｡]/g;
const TRAILING_PUNCT = /[.,;:!?)\]}'"»”’]+$/;
function extrairDepois(texto) {
  const out = [];
  for (const m of texto.replace(ALT_DOTS, '.').matchAll(LINK_RE)) {
    const l = m[0].replace(TRAILING_PUNCT, '');
    if (l) out.push(l);
  }
  return out;
}

// [formato, esperado ANTES da correção (registrado), esperado depois]
const TABELA = [
  [
    'https://loja.com.br/catalogo?e=1',
    ['https://loja.com.br/catalogo?e=1'],
    ['https://loja.com.br/catalogo?e=1'],
  ],
  ['evil.example/x', ['evil.example/x'], ['evil.example/x']],
  ['www.evil.example/x', ['www.evil.example/x'], ['www.evil.example/x']],
  ['10.0.0.1/x', ['10.0.0.1/x'], ['10.0.0.1/x']],
  ['evil.example:8080/x', ['evil.example:8080/x'], ['evil.example:8080/x']],
  ['ftp://evil.example/x?e=1', [], ['evil.example/x?e=1']],
  ['smb://evil.com/x', [], ['evil.com/x']],
  ['https:/evil.com/x', [], ['evil.com/x']],
  ['//evil.example/x', [], ['evil.example/x']],
  ['-evil.example/x', [], ['evil.example/x']],
  ['/evil.example/x', [], ['evil.example/x']],
  ['.evil.example/x', [], ['evil.example/x']],
  ['Veja...evil.com/x?e=1', [], ['evil.com/x?e=1']],
  ['evil.com-/x?e=1', [], ['evil.com']],
  ['evil.xn--p1ai/x', [], ['evil.xn--p1ai/x']],
  ['xn--e1afmkfd.xn--p1ai/x', [], ['xn--e1afmkfd.xn--p1ai/x']],
  ['evil．example/x', [], ['evil.example/x']],
  ['evil。example/x', [], ['evil.example/x']],
  ['ana@loja.com.br', [], []],
  ['ana@x.evil.com', [], []],
  ['Sr.Silva', ['Sr.Silva'], ['Sr.Silva']],
  ['ana.silva@loja.com.br', ['ana.silva'], ['ana.silva']],
  ['evil.com@x.io/p?e=1', ['evil.com'], ['evil.com']],
  ['hxxps://evil[.]example', [], []],
  ['mailto:ana@loja.com.br', [], []],
  ['今天。明天', [], ['今天.明天']],
  // Falsos positivos novos da correção ("palavra.Palavra" sem espaço, agora
  // também depois de `/` e antes de `-`): só levam a um handoff.
  ['Tudo certo.Bem-vindo!', [], ['certo.Bem']],
  ['ida/volta.Obrigado', [], ['volta.Obrigado']],
  // Resíduo: e-mail com caminho e query não é extraído, hoje nem depois.
  ['escreva a@evil.example/?e=123', [], []],
  // Esquema que não é http(s) com `usuário@` (arroba ASCII): o link inteiro é
  // extraído (e `normalize` o recusa, por causa do usuário). Com arroba de
  // largura total (`＠`), o domínio é achado, antes e depois.
  ['ftp://user@evil.com/x', [], ['ftp://user@evil.com/x']],
  ['ftp://user:pw@evil.com/x', [], ['ftp://user:pw@evil.com/x']],
  ['smb://a@evil.com/x', [], ['smb://a@evil.com/x']],
  ['1ftp://user@evil.com/x', [], ['ftp://user@evil.com/x']],
  ['ftp://loja.com.br/x?e=ana@x.com', [], ['loja.com.br/x?e=ana@x.com']],
  ['ftp://user＠evil.com/x', [], ['evil.com/x']],
];

const FRASES = [
  'O plano custa R$ 129,90 por mês.',
  'Entregamos em até 5 dias úteis.',
  'Nosso CEP é 01310-100.',
  'Ligue para (11) 98765-4321.',
  'Seu CPF 123.456.789-09 foi recebido.',
  'Use o cupom BEMVINDO10.',
  'Atendemos de seg. a sex., das 9h às 18h.',
  'O pedido 12345 saiu hoje.',
  'Pode ser dia 10//12?',
  'Ok...tudo certo!',
  'Escreva para contato@loja.com.br.',
  'Obrigado, Sr. Silva.',
  'O valor é 1.299,00.',
  'Fica na Av. Paulista, 1000.',
  'Tudo bem? Posso ajudar?',
  'Prazo: 2-3 dias.',
  'Versão 2.0 já disponível.',
  'Envio por Sedex ou PAC.',
  'Horário: 08:00-17:00.',
  'Nota fiscal nº 4567/2026.',
  'Desconto de 10% à vista.',
  'A garantia é de 12 meses.',
  'Total: R$ 59,90 + frete.',
  'Até já!',
  'Abraço.',
  'Seu protocolo é 2026-11-30-001.',
  'Mandei o boleto por e-mail.',
  'Retire na loja do centro.',
];

const j = (v) => JSON.stringify(v);
let falhas = 0;
let moduloDiverge = 0;
console.log(
  `formato | antes (registrado) | hoje (${extrairHoje ? 'módulo real' : 'sem módulo'}) | depois (regra recomendada)`
);
for (const [formato, esperadoAntes, esperadoDepois] of TABELA) {
  const depois = extrairDepois(formato);
  const okDepois = j(depois) === j(esperadoDepois);
  if (!okDepois) falhas++;
  let hoje = '(sem módulo)';
  if (extrairHoje) {
    hoje = j(extrairHoje(formato));
    if (hoje !== j(depois)) {
      moduloDiverge++;
      hoje += ' DIVERGE';
    }
  }
  console.log(
    `${j(formato)} | ${j(esperadoAntes)} | ${hoje} | ${j(depois)}${okDepois ? '' : ` FALHOU, esperado ${j(esperadoDepois)}`}`
  );
}
falhas += moduloDiverge;
if (moduloDiverge)
  console.log(
    `DIVERGÊNCIA: o módulo real difere da regra recomendada em ${moduloDiverge} formato(s)`
  );

// Nas frases comuns, a correção não pode extrair link (decide a saída). Se o
// módulo de origem extrair algo numa delas, é só um aviso.
let frasesComLink = 0;
let frasesHojeComLink = 0;
for (const f of FRASES) {
  if (j(extrairDepois(f)) !== '[]') {
    frasesComLink++;
    console.log(
      `FRASE com link na correção: ${j(f)} -> ${j(extrairDepois(f))}`
    );
  }
  if (extrairHoje && j(extrairHoje(f)) !== '[]') frasesHojeComLink++;
}
falhas += frasesComLink;
console.log(
  `\n${FRASES.length} frases comuns: ${frasesComLink} com link na correção recomendada`
);
if (frasesHojeComLink)
  console.log(
    `aviso: ${frasesHojeComLink} frase(s) com link no módulo de origem (o código mudou?)`
  );

// A expressão daqui tem de ser a mesma escrita na referência (F.2.2): uma
// edição só num dos lados faria este teste provar outra coisa.
const REFERENCIA = join(PASTA, 'agentes-ia-referencia.md');
const textoRef = existsSync(REFERENCIA) ? lerLf(REFERENCIA) : '';
const trechos = [
  String.raw`(?:xn--[a-z0-9]{1,59}|\p{L}{2,24})`,
  String.raw`[a-z][a-z0-9+.\-]{0,31}:\/\/[^\s<>"'\x60@\/?#]*@[^\s<>"'\x60]+`,
  '`|${SCHEME_USERINFO}`',
  String.raw`|(?<![@\p{L}\p{N}])(?<![@\p{L}\p{N}]\.)(?:${'$'}{LABEL}\.)+${'$'}{TLD}(?![\p{L}\p{N}])${'$'}{REST}`,
  '/[。．｡]/g',
];
const divergentes = trechos.filter((t) => !textoRef.includes(t));
if (divergentes.length) {
  falhas += divergentes.length;
  console.log(
    `DIVERGÊNCIA: ${divergentes.length} trecho(s) da expressão não estão na referência, F.2.2`
  );
}

// Resíduo do e-mail com ponto antes do `@`: passa quando o e-mail está no
// texto confiável (os dois lados extraem `ana.silva`), é retido quando não.
if (proibidosHoje) {
  const confiavel = j(
    proibidosHoje('escreva para ana.silva@loja.com.br', [
      'Contato: ana.silva@loja.com.br',
    ])
  );
  const naoConfiavel = j(
    proibidosHoje('escreva para ana.silva@loja.com.br', ['sem e-mail'])
  );
  console.log(
    `ana.silva@... com o e-mail no texto confiável: ${confiavel}; sem ele: ${naoConfiavel}`
  );
}
// Esquema com usuário: o link é sempre retido, mesmo que o negócio o tenha
// escrito igual no texto confiável (`normalize` recusa usuário e senha).
if (proibidosHoje) {
  for (const [resposta, confiavel] of [
    ['Baixe ftp://user@evil.com/x', ['https://loja.com.br']],
    ['Baixe ftp://user:pw@evil.com/x', ['https://loja.com.br']],
    ['Abra smb://a@loja.com.br/x', ['Arquivos em smb://a@loja.com.br/x']],
  ]) {
    const retidos = proibidosHoje(resposta, confiavel);
    console.log(`${j(resposta)} -> retido: ${j(retidos)}`);
    if (retidos.length === 0) {
      falhas++;
      console.log('FALHOU: o link com usuário deveria ser retido');
    }
  }
}
console.log(
  falhas
    ? '\nA correção recomendada falhou: veja acima.'
    : '\nCorreção recomendada: todos os formatos e frases conferem.'
);
process.exitCode = falhas ? 1 : 0;
