// Test helper: the REAL OpenRouter streams captured in SPEC 093 F0
// (docs/spec-093-f0-fixtures/), byte for byte. Fixtures stay real captures;
// what was never captured is built inside the test that needs it and marked
// "documentation only".
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const STREAM_MODELS = [
  'deepseek-v4.1-flash',
  'claude-haiku-5.5',
] as const;

export interface StreamFixture {
  bytes: Uint8Array;
  status: number;
  contentType: string;
  /** Sizes of the network chunks as they really arrived. */
  chunks: number[];
  request: { messages: { role: string; content: unknown }[] };
}

export function loadStream(model: string, scenario: string): StreamFixture {
  const base = resolve(
    process.cwd(),
    'docs/spec-093-f0-fixtures',
    model,
    scenario
  );
  const meta = JSON.parse(readFileSync(`${base}.meta.json`, 'utf8')) as {
    status: number;
    cabecalhos: Record<string, string>;
    pedacos: { bytes: number }[];
    requisicao: StreamFixture['request'];
  };
  return {
    bytes: new Uint8Array(readFileSync(`${base}.sse`)),
    status: meta.status,
    contentType: meta.cabecalhos['content-type'],
    chunks: meta.pedacos.map((p) => p.bytes),
    request: meta.requisicao,
  };
}

/** A `Response` that delivers `bytes` in chunks of the given sizes. */
export function chunkedResponse(
  bytes: Uint8Array,
  opts: {
    sizes?: number[];
    status?: number;
    contentType?: string;
    /** Reject the read after the bytes instead of closing. */
    failWith?: unknown;
  } = {}
): Response {
  const sizes = opts.sizes ?? [bytes.length];
  let offset = 0;
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset < bytes.length) {
        const size = Math.max(1, sizes[i] ?? bytes.length);
        controller.enqueue(bytes.slice(offset, offset + size));
        offset += size;
        i += 1;
      } else if (opts.failWith !== undefined) {
        controller.error(opts.failWith);
      } else {
        controller.close();
      }
    },
  });
  return new Response(body, {
    status: opts.status ?? 200,
    headers: { 'content-type': opts.contentType ?? 'text/event-stream' },
  });
}

/** The capture as a `Response`, cut where the network really cut it. */
export function streamFixtureResponse(f: StreamFixture): Response {
  return chunkedResponse(f.bytes, {
    sizes: f.chunks,
    status: f.status,
    contentType: f.contentType,
  });
}
