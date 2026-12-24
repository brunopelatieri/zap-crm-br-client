// ============================================================
// Resposta de `POST /api/assistant/messages` quando o cliente pediu stream
// (SPEC 093 E-6, E-7, §5.3).
//
//   * O status HTTP sai no primeiro byte. Por isso a resposta só vira stream
//     quando o turno emite `start` (claim e configuração já passaram). Turno
//     que termina antes disso — recusa, chave desligada, provedor sem stream —
//     responde o JSON de sempre.
//   * Quem fecha a aba não cancela o turno: o provedor já cobrou e a resposta
//     tem de ser gravada. Depois da desconexão só as escritas param.
// ============================================================

import {
  ASSISTANT_STREAM_CONTENT_TYPE,
  encodeAssistantStreamEvent,
  type AssistantStreamEvent,
} from './stream-protocol';
import type { PlatformTurnOutcome } from './turn';

/**
 * `no-transform` impede um proxy de comprimir (e represar) o stream. A regra
 * de `/api/:path*` do `next.config.ts` vence o cabeçalho da rota; a exceção
 * de lá usa este mesmo valor, com `no-store` para o JSON não mudar.
 */
export const ASSISTANT_STREAM_CACHE_CONTROL = 'no-store, no-transform';

const STREAM_HEADERS = {
  'Content-Type': `${ASSISTANT_STREAM_CONTENT_TYPE}; charset=utf-8`,
  'Cache-Control': ASSISTANT_STREAM_CACHE_CONTROL,
  'X-Accel-Buffering': 'no',
};

/** O último evento: o texto gravado, ou o código da falha. */
export function finalStreamEvent(
  out: PlatformTurnOutcome
): AssistantStreamEvent {
  if (out.status !== 'ok') {
    return {
      type: 'error',
      code:
        out.status === 'provider_failed' || out.status === 'unavailable'
          ? out.status
          : 'error',
    };
  }
  return {
    type: 'done',
    thread_id: out.threadId,
    message: { ...out.message, actions: [] },
    escalated: out.escalated,
    quota: out.quota,
    replaced: out.replaced === true,
  };
}

export async function assistantTurnResponse(
  run: (
    onEvent: (event: AssistantStreamEvent) => void
  ) => Promise<PlatformTurnOutcome>,
  toJson: (out: PlatformTurnOutcome) => Response
): Promise<Response> {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let connected = true;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      connected = false;
    },
  });
  const send = (event: AssistantStreamEvent) => {
    if (!connected) return;
    try {
      controller.enqueue(encoder.encode(encodeAssistantStreamEvent(event)));
    } catch {
      connected = false;
    }
  };

  let started = false;
  let markStarted!: () => void;
  const start = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const turn = run((event) => {
    if (event.type === 'start') {
      started = true;
      markStarted();
    }
    send(event);
  });

  await Promise.race([start, turn]);
  if (!started) return toJson(await turn);

  void turn
    .then(finalStreamEvent, (err: unknown): AssistantStreamEvent => {
      console.error(
        '[platform assistant] streamed turn failed:',
        err instanceof Error ? err.name : 'unknown'
      );
      return { type: 'error', code: 'error' };
    })
    .then((event) => {
      send(event);
      if (!connected) return;
      try {
        controller.close();
      } catch {
        // O cliente saiu entre a última escrita e o fechamento.
      }
    });

  return new Response(body, { headers: STREAM_HEADERS });
}
