#!/usr/bin/env node
// Linha de base da recuperação do Assistente (SPEC 093 §5.10, F0).
// Não usa juiz nem modelo: compara o que a busca devolve com o documento (e a
// seção, quando o caso informa) que a resposta esperada cita.
//
//   node --import ./registrar.mjs linha-de-base.mjs --casos
//       só lista os casos lidos e o documento esperado de cada um (sem rede)
//   node --import ./registrar.mjs linha-de-base.mjs --simulada [--saida PASTA]
//       busca SIMULADA, só por palavras (BM25 de lib.mjs), até 20 trechos.
//       Não é a busca do produto: serve de referência enquanto a real não roda.
//   node --import ./registrar.mjs linha-de-base.mjs --real --saida PASTA [--sem-teto] [--em-20]
//       busca REAL: POST /api/platform/v1/assistant/knowledge/search.
//       --sem-teto repete cada consulta com max_distance 2, para ver a
//       distância dos trechos que o teto de 0,55 corta.
//       --em-20 repete cada consulta com k 20, para o acerto em 20.
//
// Variáveis de ambiente do modo --real (nunca escreva a chave em arquivo):
//   ZAPCRM_URL            endereço da instância (https, ou http só em localhost)
//   ZAPCRM_PLATFORM_KEY   chave de plataforma com platform:assistant:read
//   ZAPCRM_PLAN_CODE      opcional; público simulado (padrão: professional)
//
// O acerto em 20 usa o parâmetro `k` do endpoint (SPEC 093 F1; a instância
// tem de estar com esse código). É uma passada à parte porque o banco junta
// k*4 candidatos antes de ordenar: os 5 primeiros com k 20 não são sempre os
// mesmos de k 5 (a linha de base da F0) ou de k 10 (o Assistente desde a F4).
// PASTA fica fora do repositório: os resultados trazem títulos e distâncias,
// não o texto dos trechos.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { PLATFORM_KNOWLEDGE_TOP_K } from '@/lib/ai/platform-store';

import {
  avaliar,
  quantis,
  relatorio,
  todosOsCasos,
} from './casos-recuperacao.mjs';
import { buscar, carregarTrechos } from './lib.mjs';

const args = process.argv.slice(2);
const tem = (f) => args.includes(f);
const valor = (f) => (tem(f) ? args[args.indexOf(f) + 1] : null);

// ---------------------------------------------------------------------------
// Busca real
// ---------------------------------------------------------------------------

async function buscarReal(consulta, extra) {
  const url = (process.env.ZAPCRM_URL ?? '').replace(/\/+$/, '');
  const chave = process.env.ZAPCRM_PLATFORM_KEY ?? '';
  for (let tentativa = 1; ; tentativa += 1) {
    const r = await fetch(`${url}/api/platform/v1/assistant/knowledge/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${chave}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: consulta,
        plan_code: process.env.ZAPCRM_PLAN_CODE ?? 'professional',
        ...extra,
      }),
      redirect: 'error',
    });
    if (r.status === 429 && tentativa <= 5) {
      const s = Number(r.headers.get('retry-after')) || 30;
      await new Promise((ok) => setTimeout(ok, s * 1000));
      continue;
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      throw new Error(`${r.status} ${j?.error?.code ?? ''}`.trim());
    }
    return j.data;
  }
}

function gravar(pasta, nome, dados) {
  if (!pasta) return;
  mkdirSync(pasta, { recursive: true });
  writeFileSync(path.join(pasta, nome), JSON.stringify(dados, null, 2));
}

async function main() {
  const casos = todosOsCasos();
  const saida = valor('--saida');

  if (tem('--casos')) {
    const cont = {};
    for (const c of casos) {
      cont[c.conjunto] ??= { casos: 0, comDocumento: 0, comSecao: 0 };
      cont[c.conjunto].casos += 1;
      if (c.docs.length) cont[c.conjunto].comDocumento += 1;
      if (c.secoes.length) cont[c.conjunto].comSecao += 1;
      console.log(
        `${c.id.padEnd(5)} ${c.conjunto.padEnd(16)} ${c.docs.join(', ') || '(nenhum)'}  <=  ${c.rotulo}`
      );
    }
    console.log(cont);
    const { trechos } = carregarTrechos();
    const tam = trechos.map((t) => t.content.length);
    console.log({
      fatias: trechos.length,
      caracteres_media: Math.round(tam.reduce((a, b) => a + b, 0) / tam.length),
      caracteres: quantis(tam),
      secoes_distintas: new Set(trechos.map((t) => `${t.arquivo}#${t.heading}`))
        .size,
    });
    return;
  }

  if (tem('--simulada')) {
    const linhas = casos.map((c) =>
      avaliar(
        c,
        buscar(c.consulta, 20).map((h) => ({
          title: h.title,
          heading: h.heading,
          score: h.score,
        }))
      )
    );
    const rel = relatorio(linhas, [5, 20], 'SIMULADA: só por palavras (BM25)');
    gravar(saida, 'simulada.json', { rel, linhas });
    console.log(JSON.stringify(rel, null, 2));
    return;
  }

  if (tem('--real')) {
    if (!process.env.ZAPCRM_URL || !process.env.ZAPCRM_PLATFORM_KEY) {
      console.error('Defina ZAPCRM_URL e ZAPCRM_PLATFORM_KEY.');
      process.exit(1);
    }
    if (!saida) {
      console.error('Informe --saida PASTA (fora do repositório).');
      process.exit(1);
    }
    const intervalo = Number(process.env.ZAPCRM_INTERVALO_MS ?? 2200);
    // Os trechos que vão ao prompt: 10 desde a F4, 5 na linha de base da F0.
    const k = PLATFORM_KNOWLEDGE_TOP_K;
    const cortes = [1, 3, 5, k];
    const passadas = [{ nome: 'teto-de-producao', extra: { k }, cortes }];
    if (tem('--sem-teto')) {
      passadas.push({
        nome: 'sem-teto',
        extra: { k, max_distance: 2 },
        cortes,
      });
    }
    if (tem('--em-20')) {
      passadas.push({ nome: 'em-20', extra: { k: 20 }, cortes: [5, k, 20] });
    }
    for (const passada of passadas) {
      const linhas = [];
      let estado = null;
      for (const c of casos) {
        const d = await buscarReal(c.consulta, passada.extra);
        estado = {
          used_embedding: d.used_embedding,
          embedding_failed: d.embedding_failed,
          knowledge_empty: d.knowledge_empty,
          search_failed: d.search_failed,
          max_distance: d.max_distance,
        };
        if (d.knowledge_empty) {
          console.error('A base está vazia: nada a medir.');
          process.exit(2);
        }
        linhas.push({ ...avaliar(c, d.hits), estado });
        process.stdout.write(
          `\r${passada.nome}: ${linhas.length}/${casos.length}`
        );
        await new Promise((ok) => setTimeout(ok, intervalo));
      }
      const rel = relatorio(linhas, passada.cortes, `REAL (${passada.nome})`);
      rel.sem_embedding = linhas.filter((l) => !l.estado.used_embedding).length;
      gravar(saida, `real-${passada.nome}.json`, { rel, linhas });
      console.log(`\n${JSON.stringify(rel, null, 2)}`);
    }
    return;
  }

  console.error(
    'Use --casos, --simulada ou --real. Veja o cabeçalho do arquivo.'
  );
  process.exit(1);
}

await main();
