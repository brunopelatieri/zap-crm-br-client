#!/usr/bin/env node
// Observa um stream HTTP pedaço a pedaço e diz se ele chegou aos poucos ou de
// uma vez (SPEC 093, PD-9: compressão do Next e Traefik na frente).
//
//   node observar-stream.mjs URL [--encoding identity|gzip|br] [--cookie-env NOME]
//                           [--pergunta TEXTO]
//
// --encoding     valor de Accept-Encoding (padrão: gzip, o que um navegador pede
//                no mínimo). `identity` desliga a compressão, para comparar.
// --cookie-env   nome de uma variável de ambiente com o cabeçalho Cookie, para
//                rota que exige sessão. O valor nunca é impresso.
// --pergunta     manda POST com {"message": TEXTO}, para a rota do Assistente
//                (POST /api/assistant/messages). Gasta uma mensagem da cota.
//
// Lê com `node:http`/`node:https`, sem descomprimir: o que conta é QUANDO os
// bytes chegam, não o que eles dizem.

import http from 'node:http';
import https from 'node:https';

const args = process.argv.slice(2);
const alvo = args.find((a) => /^https?:\/\//.test(a));
const opt = (nome, padrao) =>
  args.includes(nome) ? args[args.indexOf(nome) + 1] : padrao;

if (!alvo) {
  console.error('Uso: node observar-stream.mjs URL [--encoding gzip]');
  process.exit(1);
}

const url = new URL(alvo);
const encoding = opt('--encoding', 'gzip');
const cookieEnv = opt('--cookie-env', null);
const pergunta = opt('--pergunta', null);
const corpo = pergunta === null ? null : JSON.stringify({ message: pergunta });
const headers = {
  Accept: 'text/event-stream',
  'Accept-Encoding': encoding,
  'Cache-Control': 'no-cache',
};
if (cookieEnv && process.env[cookieEnv])
  headers.Cookie = process.env[cookieEnv];

if (corpo !== null) {
  headers['Content-Type'] = 'application/json';
  headers['Content-Length'] = Buffer.byteLength(corpo);
}

const cliente = url.protocol === 'https:' ? https : http;
const inicio = Date.now();

const req = cliente.request(
  url,
  { method: corpo === null ? 'GET' : 'POST', headers },
  (res) => {
    const cabecalho = Date.now() - inicio;
    console.log(`HTTP ${res.statusCode} em ${cabecalho} ms`);
    for (const h of [
      'content-type',
      'content-encoding',
      'transfer-encoding',
      'cache-control',
      'x-accel-buffering',
      'vary',
      'server',
      'via',
    ]) {
      if (res.headers[h]) console.log(`  ${h}: ${res.headers[h]}`);
    }
    const chegadas = [];
    res.on('data', (pedaco) => {
      const t = Date.now() - inicio;
      chegadas.push({ t, bytes: pedaco.length });
      console.log(`  +${String(t).padStart(6)} ms  ${pedaco.length} bytes`);
    });
    res.on('end', () => {
      const total = Date.now() - inicio;
      const intervalos = chegadas.slice(1).map((c, i) => c.t - chegadas[i].t);
      const maior = intervalos.length ? Math.max(...intervalos) : 0;
      const espalhado =
        chegadas.length > 1 ? chegadas.at(-1).t - chegadas[0].t : 0;
      console.log(
        JSON.stringify({
          pedacos: chegadas.length,
          bytes: chegadas.reduce((s, c) => s + c.bytes, 0),
          primeiro_ms: chegadas[0]?.t ?? null,
          ultimo_ms: chegadas.at(-1)?.t ?? null,
          maior_intervalo_ms: maior,
          total_ms: total,
          // Chegou aos poucos se os pedaços se espalham por mais da metade do
          // tempo total. Tudo junto no fim = alguém segurou a resposta.
          veredito:
            chegadas.length > 2 && espalhado > total / 2
              ? 'chegou aos poucos'
              : 'chegou de uma vez (algo segurou a resposta)',
        })
      );
    });
  }
);
req.on('error', (e) => {
  console.error(`Falha: ${e.message}`);
  process.exit(1);
});
req.end(corpo ?? undefined);
