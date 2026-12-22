// Test helper (SPEC 092 D-14): a `Response` with status 200 whose body fails
// while being READ, as when the request deadline (`AbortSignal.timeout`) fires
// after the headers arrived. No provider payload is involved.
export function failingBodyResponse(err: unknown): Response {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.error(err);
    },
  });
  return new Response(body, { status: 200 });
}
