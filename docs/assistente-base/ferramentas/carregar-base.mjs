#!/usr/bin/env node
// Carga da base de conhecimento do Assistente Virtual pela API de plataforma
// (contrato: docs/platform-api.md). Alternativa ao "Enviar arquivo" um por um.
//
//   node docs/assistente-base/ferramentas/carregar-base.mjs            simulação
//   node docs/assistente-base/ferramentas/carregar-base.mjs --aplicar  grava
//
// Variáveis de ambiente (nunca escreva a chave em arquivo):
//   ZAPCRM_URL            endereço da instância (https, ou http só em localhost)
//   ZAPCRM_PLATFORM_KEY   chave de plataforma com platform:assistant:read e,
//                         para gravar, platform:assistant:content
//
// O que faz: lê `manifesto.json`, casa cada arquivo com o documento de mesmo
// título (o `# Título` da primeira linha) e cria, atualiza ou deixa como está.
// NUNCA apaga nem desativa: documentos do servidor fora do manifesto são só
// listados no fim, para você decidir no console.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_API = '/api/platform/v1/assistant/knowledge/documents';
// 30 escritas/min e 60 chamadas/min por chave: uma a cada 2,1 s cabe nos dois.
const INTERVALO_MS = Number(process.env.ZAPCRM_INTERVALO_MS ?? 2100);

const aplicar = process.argv.includes('--aplicar');
const url = (process.env.ZAPCRM_URL ?? '').replace(/\/+$/, '');
const chave = process.env.ZAPCRM_PLATFORM_KEY ?? '';

function sair(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

const normalizar = (texto) =>
  texto.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();

async function lerManifesto() {
  const manifesto = JSON.parse(
    await readFile(path.join(RAIZ, 'manifesto.json'), 'utf8')
  );
  const titulos = new Set();
  const documentos = [];
  for (const item of manifesto.documentos) {
    const conteudo = normalizar(
      await readFile(path.join(RAIZ, item.arquivo), 'utf8')
    );
    const titulo = /^# (.+)$/m.exec(conteudo)?.[1].trim();
    if (!titulo) sair(`${item.arquivo}: falta o "# Título" na primeira linha.`);
    if (titulos.has(titulo)) sair(`Título repetido no manifesto: ${titulo}`);
    titulos.add(titulo);
    documentos.push({
      arquivo: item.arquivo,
      titulo,
      conteudo,
      etiquetas: item.etiquetas ?? [],
      publico: item.publico ?? 'all',
    });
  }
  return documentos;
}

let ultimaChamada = 0;

async function chamar(metodo, caminho, corpo) {
  for (let tentativa = 1; ; tentativa += 1) {
    const espera = ultimaChamada + INTERVALO_MS - Date.now();
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    ultimaChamada = Date.now();

    const resposta = await fetch(`${url}${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${chave}`,
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
      // Redirecionamento levaria a chave para outro endereço.
      redirect: 'error',
    });

    if (resposta.status === 429 && tentativa <= 3) {
      const segundos = Number(resposta.headers.get('retry-after')) || 30;
      console.log(`  limite de chamadas; aguardando ${segundos} s`);
      await new Promise((r) => setTimeout(r, segundos * 1000));
      continue;
    }
    const json = await resposta.json().catch(() => null);
    if (!resposta.ok) {
      const erro = json?.error;
      const falha = new Error(
        `${resposta.status} ${erro?.code ?? ''} ${erro?.message ?? ''}`.trim()
      );
      falha.status = resposta.status;
      falha.detalhes = erro?.details;
      throw falha;
    }
    return json?.data;
  }
}

const mesmaLista = (a, b) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function main() {
  const locais = await lerManifesto();
  console.log(`${locais.length} documentos no manifesto.`);

  if (!url || !chave) {
    if (aplicar) sair('Defina ZAPCRM_URL e ZAPCRM_PLATFORM_KEY para gravar.');
    for (const doc of locais) {
      console.log(`  ${doc.arquivo}  →  ${doc.titulo}`);
    }
    console.log(
      'Só conferência local: sem ZAPCRM_URL e ZAPCRM_PLATFORM_KEY nada é consultado.'
    );
    return;
  }

  const destino = new URL(url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(destino.hostname);
  if (destino.protocol !== 'https:' && !local) {
    sair('ZAPCRM_URL precisa começar com https://.');
  }

  let lista;
  try {
    lista = await chamar('GET', BASE_API);
  } catch (erro) {
    if (erro.status === 404) {
      sair(
        '404: chave ausente, revogada ou de outro tipo (a API responde 404 a qualquer falha de autenticação).'
      );
    }
    throw erro;
  }
  const remotos = new Map(lista.documents.map((d) => [d.title, d]));

  const contagem = { criar: 0, atualizar: 0, igual: 0, falha: 0 };
  for (const doc of locais) {
    const remoto = remotos.get(doc.titulo);
    try {
      if (!remoto) {
        console.log(`criar      ${doc.titulo}`);
        contagem.criar += 1;
        if (aplicar) {
          await chamar('POST', BASE_API, {
            source_type: 'text',
            title: doc.titulo,
            content: doc.conteudo,
            tags: doc.etiquetas,
            audience: doc.publico,
          });
        }
        continue;
      }

      const atual = await chamar('GET', `${BASE_API}/${remoto.id}`);
      const publico = doc.publico === 'all' ? ['all'] : doc.publico;
      const mudanca = {};
      if (normalizar(atual.content) !== doc.conteudo) {
        mudanca.content = doc.conteudo;
      }
      if (!mesmaLista(atual.tags ?? [], doc.etiquetas)) {
        mudanca.tags = doc.etiquetas;
      }
      if (!mesmaLista(atual.audience ?? ['all'], publico)) {
        mudanca.audience = doc.publico;
      }
      if (Object.keys(mudanca).length === 0) {
        contagem.igual += 1;
        continue;
      }
      console.log(
        `atualizar  ${doc.titulo} (${Object.keys(mudanca).join(', ')})`
      );
      contagem.atualizar += 1;
      if (aplicar) await chamar('PATCH', `${BASE_API}/${remoto.id}`, mudanca);
    } catch (erro) {
      contagem.falha += 1;
      const existente = erro.detalhes?.existing?.title;
      console.error(
        `FALHA      ${doc.titulo}: ${erro.message}` +
          (existente ? ` (mesmo texto já está em "${existente}")` : '')
      );
    }
  }

  const nomes = new Set(locais.map((d) => d.titulo));
  const sobras = lista.documents.filter((d) => !nomes.has(d.title));
  if (sobras.length > 0) {
    console.log('\nNo servidor e fora do manifesto (nada foi alterado):');
    for (const doc of sobras) {
      console.log(`  ${doc.title}${doc.is_enabled ? '' : ' (desativado)'}`);
    }
  }

  console.log(
    `\n${aplicar ? 'Gravado' : 'Simulação (nada gravado)'}: ${contagem.criar} a criar, ` +
      `${contagem.atualizar} a atualizar, ${contagem.igual} sem mudança, ${contagem.falha} com falha.`
  );
  if (aplicar) {
    console.log(
      'A indexação roda em segundo plano: confira no console se todos ficaram "Pronto".'
    );
  }
  if (contagem.falha > 0) process.exitCode = 1;
}

await main();
