// Compara comportas de stream sobre os turnos gravados por
// `capturar-turnos.mjs` (SPEC 093 §5.2): para cada política, a taxa de
// substituição (critério: até 5%) e quanto a pessoa espera até o primeiro
// texto. Os mesmos fragmentos, nos mesmos tempos, passam pela comporta real.
//
//   node --experimental-transform-types --import ./registrar.mjs comportas.mjs PASTA [--sem-encaminhar]
//
// `--sem-encaminhar` deixa só os casos que não pedem encaminhamento, o recorte
// da medição de produção. Só lê, e não mostra pergunta nem resposta.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { ASSISTANT_STREAM_MIN_FIRST_CHARS as PRODUTO } from '@/lib/platform/assistant/limits';
import { maskAssistantText } from '@/lib/platform/assistant/mask';
import { stripActionMarkers } from '@/lib/platform/assistant/screen/actions';
import {
  assistantFinalizer,
  createStreamGate,
} from '@/lib/platform/assistant/stream-gate';

import { textoEncaminhamento } from './lib.mjs';

const LIMITE = 0.05;
const AVISO = textoEncaminhamento();

/**
 * `minimo`: o `minFirstChars` da comporta do produto. `manter`: sinal de encaminhamento depois de texto visto não troca o texto;
 * o aviso entra embaixo. `semTexto`: nada aparece antes do fim.
 */
export const POLITICAS = [
  { nome: `produto (segura ${PRODUTO})`, minimo: PRODUTO },
  { nome: 'sem segurar' },
  { nome: 'segura 80', minimo: 80 },
  { nome: 'segura 160', minimo: 160 },
  { nome: 'segura 300', minimo: 300 },
  { nome: 'manter texto', manter: true },
  { nome: 'manter + segura 80', manter: true, minimo: 80 },
  { nome: 'manter + segura 160', manter: true, minimo: 160 },
  { nome: 'so no fim', semTexto: true },
];

export function simular(turno, politica) {
  const finalizar = assistantFinalizer(
    { systemPrompt: turno.systemPrompt, userMessages: turno.userMessages },
    {}
  );
  let visto = '';
  let primeiro = null;
  let retirado = false;
  let agora = 0;
  const comporta = createStreamGate({
    finalize: finalizar,
    minFirstChars: politica.minimo ?? 0,
    onText: (d) => {
      if (politica.semTexto) return;
      visto += d;
      primeiro ??= agora;
    },
    onReset: () => {
      if (visto) retirado = true;
      visto = '';
      primeiro = null;
    },
  });
  for (const [t, tipo, valor] of turno.eventos) {
    agora = t;
    if (tipo === 'd') comporta.push(valor);
    else comporta.discardStep();
  }
  agora = turno.totalMs;

  // O veredito de `turn.ts`.
  const limpo = stripActionMarkers(turno.texto).trim();
  const semPassos = turno.stopReason === 'step_limit';
  const encaminhou = turno.handoff || turno.stopReason === 'handoff';
  let final = semPassos || encaminhou || !limpo ? null : finalizar(turno.texto);
  let mantido = false;
  if (politica.manter && encaminhou && !semPassos && visto && limpo) {
    const corpo = finalizar(limpo);
    if (corpo !== null && corpo.startsWith(visto)) {
      final = `${corpo}\n\n${AVISO}`;
      mantido = true;
    }
  }
  // Só libera o resto se a comporta não tiver parado (o `finish` dela decide).
  comporta.finish(final === null ? null : maskAssistantText(final));
  const trocado = visto !== '' && !(final ?? '').startsWith(visto);
  return {
    trocado: retirado || trocado,
    causa: retirado
      ? 'reset'
      : !trocado
        ? null
        : encaminhou
          ? 'encaminhamento'
          : 'outra',
    encaminhado: semPassos || encaminhou || final === null,
    mantido,
    esperaMs: primeiro ?? turno.totalMs,
    totalMs: turno.totalMs,
  };
}

function percentil(valores, p) {
  if (valores.length === 0) return null;
  const v = [...valores].sort((a, b) => a - b);
  const i = (v.length - 1) * p;
  const a = Math.floor(i);
  const b = Math.ceil(i);
  return v[a] + (v[b] - v[a]) * (i - a);
}

export function resumir(turnos, politica) {
  const r = turnos.map((t) => simular(t, politica));
  const n = r.length;
  const trocados = r.filter((x) => x.trocado);
  const s = (ms) => (ms === null ? '-' : (ms / 1000).toFixed(2));
  const causa = (c) => trocados.filter((x) => x.causa === c).length;
  return {
    politica: politica.nome,
    turnos: n,
    trocados: trocados.length,
    taxa: n ? `${((100 * trocados.length) / n).toFixed(1)}%` : '-',
    ok: n > 0 && trocados.length / n <= LIMITE ? 'sim' : 'não',
    reset: causa('reset'),
    encam: causa('encaminhamento'),
    outra: causa('outra'),
    encaminhados: r.filter((x) => x.encaminhado).length,
    mantidos: r.filter((x) => x.mantido).length,
    'espera p50 (s)': s(
      percentil(
        r.map((x) => x.esperaMs),
        0.5
      )
    ),
    'espera p90 (s)': s(
      percentil(
        r.map((x) => x.esperaMs),
        0.9
      )
    ),
    'total p50 (s)': s(
      percentil(
        r.map((x) => x.totalMs),
        0.5
      )
    ),
  };
}

const direto = process.argv[1]?.endsWith('comportas.mjs');
if (direto) {
  const pasta = process.argv[2];
  if (!pasta || !existsSync(pasta)) {
    console.error('Uso: comportas.mjs PASTA [--sem-encaminhar]');
    process.exit(1);
  }
  const semEncaminhar = process.argv.includes('--sem-encaminhar');
  for (const nome of readdirSync(pasta).filter((f) => f.endsWith('.jsonl'))) {
    // Uma nova tentativa de um turno que falhou substitui a linha do erro.
    const porChave = new Map();
    for (const linha of readFileSync(path.join(pasta, nome), 'utf8').split(
      '\n'
    )) {
      if (!linha) continue;
      const t = JSON.parse(linha);
      porChave.set(`${t.id}/${t.rep}`, t);
    }
    const todos = [...porChave.values()];
    const turnos = todos.filter(
      (t) =>
        !t.erro && (!semEncaminhar || !/^(sim|tanto)/i.test(t.encaminha ?? ''))
    );
    console.log(
      `\n${nome.replace('.jsonl', '')}: ${turnos.length} turnos, ${todos.filter((t) => t.erro).length} com erro`
    );
    console.table(POLITICAS.map((p) => resumir(turnos, p)));
  }
}
