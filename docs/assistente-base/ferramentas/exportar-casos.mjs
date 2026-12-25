#!/usr/bin/env node
// Baixa as respostas APROVADAS no console (aba Qualidade) em .jsonl, pela API
// de plataforma (contrato: docs/platform-api.md; SPEC 093 §5.11).
//
//   node docs/assistente-base/ferramentas/exportar-casos.mjs --saida PASTA_FORA_DO_REPOSITORIO/casos.jsonl
//   node docs/assistente-base/ferramentas/exportar-casos.mjs --formato chat --saida …
//
//   --formato eval   (padrão) pergunta, resposta, resposta ideal, fontes e nota:
//                    vira caso novo no banco de avaliação
//   --formato chat   só o par pergunta e resposta, no formato de conversa
//
// Variáveis de ambiente (nunca escreva a chave em arquivo nem em argumento):
//   ZAPCRM_URL            endereço da instância (https, ou http só em localhost)
//   ZAPCRM_PLATFORM_KEY   chave de plataforma só com platform:assistant:read
//
// Cada execução deixa uma linha na auditoria da plataforma. Um arquivo que já
// existe não é sobrescrito.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORIO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);

function sair(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

function argumento(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i === -1 ? padrao : process.argv[i + 1];
}

const formato = argumento('formato', 'eval');
const saida = argumento('saida');
const url = (process.env.ZAPCRM_URL ?? '').replace(/\/+$/, '');
const chave = process.env.ZAPCRM_PLATFORM_KEY ?? '';

if (!['eval', 'chat'].includes(formato)) sair('--formato: use eval ou chat.');
if (!saida || saida.startsWith('--')) {
  sair('Diga onde gravar: --saida caminho/casos.jsonl');
}
if (!url || !chave) sair('Defina ZAPCRM_URL e ZAPCRM_PLATFORM_KEY.');

const destino = new URL(url);
const local = ['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname);
if (destino.protocol !== 'https:' && !local) {
  sair('ZAPCRM_URL precisa começar com https://.');
}

const resposta = await fetch(
  `${url}/api/platform/v1/assistant/quality/export?format=${formato}`,
  {
    headers: { Authorization: `Bearer ${chave}` },
    // Redirecionamento levaria a chave para outro endereço.
    redirect: 'error',
  }
);
const corpo = await resposta.json().catch(() => null);
if (resposta.status === 404) {
  sair(
    '404: chave ausente, revogada ou de outro tipo (a API responde 404 a qualquer falha de autenticação), ou instância sem esta rota.'
  );
}
if (!resposta.ok || typeof corpo?.data?.jsonl !== 'string') {
  const erro = corpo?.error;
  sair(
    `${resposta.status} ${erro?.code ?? ''} ${erro?.message ?? 'resposta inesperada'}`
  );
}

const { jsonl, lines, lines_changed, skipped, truncated } = corpo.data;
if (lines === 0) {
  console.log('Nenhuma resposta aprovada para exportar. Nada foi gravado.');
} else {
  const arquivo = path.resolve(saida);
  try {
    // `wx`: nunca por cima de um arquivo que já existe.
    await writeFile(arquivo, jsonl, { encoding: 'utf8', flag: 'wx' });
  } catch (erro) {
    if (erro.code === 'EEXIST') sair(`${arquivo} já existe; use outro nome.`);
    throw erro;
  }
  console.log(`${lines} linhas em ${arquivo}`);
  if (skipped > 0) {
    console.log(
      `${skipped} aprovadas ficaram de fora (sem pergunta ou vazias).`
    );
  }
  if (truncated) {
    console.log(
      'Havia mais aprovadas que o teto por arquivo: saíram só as mais recentes.'
    );
  }
  if (lines_changed > 0) {
    console.log(
      `ATENÇÃO: ${lines_changed} linhas ainda tinham dado pessoal e mudaram na segunda máscara. Leia essas com cuidado.`
    );
  }
  console.log(
    '\nAntes de guardar: leia o arquivo linha a linha. A máscara não reconhece nome de terceiro em texto livre.\n' +
      'Não versione este arquivo e apague o que não for usar: ele não segue a retenção de 90 dias do produto.'
  );
  const relativo = path.relative(REPOSITORIO, arquivo);
  if (!relativo.startsWith('..') && !path.isAbsolute(relativo)) {
    console.log(
      'ATENÇÃO: o arquivo está DENTRO do repositório. Mova-o para fora antes de qualquer commit.'
    );
  }
}
