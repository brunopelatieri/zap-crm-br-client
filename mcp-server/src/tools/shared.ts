// ============================================================
// Shared helpers for tool handlers.
//
// Every tool returns MCP `content`. On success we hand back the JSON
// payload as pretty text (models read it fine and it keeps the tool
// layer dumb). On a WacrmApiError we return an `isError` result with
// the stable error code, so the model can reason about *why* it
// failed (missing scope, rate limit, not found) instead of seeing a
// stack trace.
// ============================================================

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { WacrmApiError } from '../client.js';

export function jsonResult(payload: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

export function errorResult(message: string): CallToolResult {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

/**
 * What the model should do next for the two errors it can fix itself
 * (SPEC 090 Q-27). Text only: the client never retries these.
 */
export function errorHint(err: WacrmApiError): string | null {
  const details = err.details as { reason?: unknown } | null | undefined;
  if (err.code === 'invalid_state' && details?.reason === 'modified') {
    return (
      'Hint: the resource changed after this call read it (the dashboard, ' +
      'another key or a concurrent call) and nothing was written. Read it ' +
      'again with the matching get_* or list_* tool and repeat the call ' +
      'against its current state.'
    );
  }
  if (err.code === 'invalid_reference') {
    return (
      'Hint: an id, name or media file in the request does not belong to ' +
      'this account (see `references` or `unknown_fields` in Details) and ' +
      'nothing was written. Never invent ids: look them up with list_tags, ' +
      'list_pipelines, list_members, list_custom_fields or list_templates. ' +
      'A media file must be one uploaded to this account in the dashboard ' +
      'or a public https URL.'
    );
  }
  return null;
}

/**
 * Wrap a tool handler so any WacrmApiError becomes a clean, model-
 * readable error result and unexpected throws don't crash the server.
 */
export function handle<A>(
  fn: (args: A) => Promise<CallToolResult>
): (args: A) => Promise<CallToolResult> {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (err) {
      if (err instanceof WacrmApiError) {
        // `details` carries what the model needs to fix the call
        // (validation issues, invalid ids, a send window's suggested_at).
        const hint = errorHint(err);
        return errorResult(
          `ZAP CRM BR API error [${err.code}]: ${err.message}` +
            (err.details === undefined
              ? ''
              : `\nDetails: ${JSON.stringify(err.details, null, 2)}`) +
            (hint ? `\n${hint}` : '')
        );
      }
      return errorResult(`Unexpected error: ${(err as Error).message}`);
    }
  };
}
