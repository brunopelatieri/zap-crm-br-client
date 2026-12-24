import { AiError } from '../types';
import { providerHttpError, toNetworkError } from './shared';

// ============================================================
// OpenRouter streaming body (SPEC 093 E-4). Reads the `text/event-stream`
// of `stream: true` and rebuilds the SAME object the non-streaming call
// returns (`choices[0].message`, `finish_reason`, `usage`), so the adapter
// keeps one single path for text, tool calls, usage and errors.
//
// Proven by the real captures of the F0 (docs/spec-093-f0-fixtures/):
//   - `data: <json>` events separated by a blank line, then `data: [DONE]`;
//   - an event is NOT a network chunk (events split and join freely);
//   - `delta.content` may be null; `finish_reason` arrives in two events and
//     only the second carries `usage`, without asking for it;
//   - tool calls come in pieces keyed by `index`: the first has `id` and
//     `function.name`, the rest only more `function.arguments`.
//
// From the documentation ONLY (F0 §4.3, never captured): the error in the
// middle of the stream (`error` at the top level, `finish_reason: "error"`),
// comment lines (`: OPENROUTER PROCESSING`), the cut by `length`, two tools
// in one step and `reasoning_details` in pieces.
// ============================================================

/** True when the response body is an event stream (status is checked before). */
export function isEventStream(res: Response): boolean {
  return /^\s*text\/event-stream\b/i.test(
    res.headers.get('content-type') ?? ''
  );
}

interface StreamedCall {
  index: number;
  id?: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface StreamEvent {
  error?: unknown;
  usage?: unknown;
  choices?: {
    delta?: {
      content?: unknown;
      tool_calls?: unknown;
      reasoning_details?: unknown;
    } | null;
    finish_reason?: unknown;
  }[];
}

/** The non-streaming response shape, rebuilt from the events. */
export interface AssembledResponse {
  choices: {
    message: {
      role: 'assistant';
      content: string;
      tool_calls?: StreamedCall[];
      reasoning_details?: unknown[];
    };
    finish_reason: unknown;
  }[];
  usage?: Record<string, unknown>;
}

/**
 * Split SSE bytes into the `data` payload of each event. Comment lines and
 * other fields are ignored; CRLF and LF both work; a multi-byte character
 * cut between two network chunks is put back together by the decoder.
 */
async function* sseData(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let data: string[] = [];
  let ended = false;
  try {
    while (!ended) {
      const { done, value } = await reader.read();
      ended = done;
      pending += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true });
      // The last event may come without its closing blank line.
      if (done) pending += '\n\n';
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (line === '') {
          if (data.length > 0) {
            const payload = data.join('\n');
            data = [];
            yield payload;
          }
        } else if (line.startsWith('data:')) {
          data.push(line.slice(line[5] === ' ' ? 6 : 5));
        }
      }
    }
  } finally {
    // After `[DONE]` or an error the rest of the body is of no use.
    await reader.cancel().catch(() => {});
  }
}

/**
 * An error that arrives after the 200: same codes and same clean-up of the
 * message as an error that arrives as an HTTP status.
 */
async function midStreamError(error: unknown): Promise<AiError> {
  const code = (error as { code?: unknown } | null)?.code;
  const status =
    typeof code === 'number' && code >= 400 && code <= 599 ? code : 502;
  return providerHttpError(
    'OpenRouter',
    new Response(JSON.stringify({ error }), { status })
  );
}

/**
 * Read the whole stream, calling `onDelta` with each text fragment as it
 * arrives, and return the rebuilt response. Throws `AiError` when the stream
 * breaks, reports an error or ends before the model finished: a cut answer
 * is a failure, never a shorter answer.
 */
export async function readOpenRouterStream(
  res: Response,
  onDelta: (text: string) => void
): Promise<AssembledResponse> {
  let content = '';
  let finishReason: unknown = null;
  let usage: Record<string, unknown> | undefined;
  const calls = new Map<number, StreamedCall>();
  const reasoning: unknown[] = [];

  if (!res.body) {
    throw new AiError('OpenRouter returned an empty response.', {
      code: 'empty_response',
    });
  }

  try {
    for await (const payload of sseData(res.body)) {
      if (payload === '[DONE]') break;
      let event: StreamEvent | null;
      try {
        event = JSON.parse(payload) as StreamEvent | null;
      } catch {
        throw new AiError('OpenRouter sent an unreadable stream event.', {
          code: 'provider_error',
          status: 502,
        });
      }
      if (event?.error) throw await midStreamError(event.error);
      if (event?.usage && typeof event.usage === 'object') {
        usage = event.usage as Record<string, unknown>;
      }
      const choice = event?.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice.delta;
      if (typeof delta?.content === 'string' && delta.content) {
        content += delta.content;
        onDelta(delta.content);
      }
      if (Array.isArray(delta?.tool_calls)) {
        addToolCallPieces(calls, delta.tool_calls);
      }
      if (Array.isArray(delta?.reasoning_details)) {
        reasoning.push(...delta.reasoning_details);
      }
    }
  } catch (err) {
    // The deadline (`AbortSignal.timeout`) and a dropped connection reject
    // the read: the same typed error as before the headers.
    throw err instanceof AiError ? err : toNetworkError(err);
  }

  if (finishReason === 'error') {
    throw await midStreamError({ message: 'the answer was interrupted' });
  }
  if (finishReason === null) {
    throw new AiError('The AI provider closed the stream early.', {
      code: 'network_error',
      status: 502,
    });
  }

  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          ...(calls.size > 0
            ? {
                tool_calls: [...calls.values()].sort(
                  (a, b) => a.index - b.index
                ),
              }
            : {}),
          ...(reasoning.length > 0 ? { reasoning_details: reasoning } : {}),
        },
        finish_reason: finishReason,
      },
    ],
    ...(usage ? { usage } : {}),
  };
}

function addToolCallPieces(
  calls: Map<number, StreamedCall>,
  pieces: unknown[]
): void {
  pieces.forEach((raw, i) => {
    const piece = raw as {
      index?: unknown;
      id?: unknown;
      function?: { name?: unknown; arguments?: unknown };
    } | null;
    if (!piece || typeof piece !== 'object') return;
    const index = typeof piece.index === 'number' ? piece.index : i;
    let call = calls.get(index);
    if (!call) {
      call = { index, type: 'function', function: { name: '', arguments: '' } };
      calls.set(index, call);
    }
    if (typeof piece.id === 'string' && piece.id) call.id = piece.id;
    const fn = piece.function;
    // The name comes whole in the first piece; a repeat is not a suffix.
    if (typeof fn?.name === 'string' && fn.name) call.function.name = fn.name;
    if (typeof fn?.arguments === 'string') {
      call.function.arguments += fn.arguments;
    }
  });
}
