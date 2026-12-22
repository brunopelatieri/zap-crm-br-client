import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiProvider, AiUsage } from './types';

/**
 * Limits of the `CHECK` in migration 105 (`steps` 1..20, `tool_calls`
 * 0..200). The trace also counts refused calls (`too_many_calls`), so a
 * model that asks for 250 calls in one step would otherwise fail the whole
 * insert and lose the tokens and cost of the turn (SPEC 092 D-8). Clamped
 * here, the only write point, instead of in each caller.
 */
const MAX_LOGGED_TOOL_CALLS = 200;
const MAX_LOGGED_STEPS = 20;

const clamp = (n: number, min: number, max: number): number =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;

export interface LogAiUsageArgs {
  accountId: string;
  /** Null for a draft not tied to one thread, or when the row was
   *  deleted between generation and logging. */
  conversationId: string | null;
  mode: 'auto_reply' | 'draft';
  provider: AiProvider;
  model: string;
  /** Provider usage; a no-op when null (nothing worth recording). */
  usage: AiUsage | null;
  /** Knowledge documents whose excerpts went into the prompt (D-14). */
  knowledgeDocumentIds?: string[];
  /** Tool turns only (SPEC 089 F4): model calls made and tool calls handled.
   *  One row per reply; `usage` is already summed over the steps. */
  steps?: number;
  toolCalls?: number;
}

/**
 * Best-effort append to `ai_usage_log` — one row per reply (tokens summed
 * across the steps of a tool turn), for cost visibility on the account's
 * BYO key. NEVER throws: usage accounting must not fail a reply the customer is waiting on, so any DB error is
 * logged and swallowed. Skips entirely when the provider didn't report
 * usage (we'd only be writing zeros).
 *
 * Pass the service-role admin client from the webhook, or the RLS-scoped
 * SSR client from a route — writes land either way (there's no
 * `authenticated` INSERT policy, so an SSR write relies on the service
 * role; callers that must persist from a route should pass the admin
 * client).
 */
export async function logAiUsage(
  db: SupabaseClient,
  args: LogAiUsageArgs
): Promise<void> {
  if (!args.usage) return;
  try {
    const { error } = await db.from('ai_usage_log').insert({
      account_id: args.accountId,
      conversation_id: args.conversationId,
      mode: args.mode,
      provider: args.provider,
      model: args.model,
      prompt_tokens: args.usage.promptTokens,
      completion_tokens: args.usage.completionTokens,
      total_tokens: args.usage.totalTokens,
      // Only when reported (OpenRouter): keeps the insert valid on a
      // database that has not received migration 102 yet.
      ...(args.usage.costUsd !== undefined
        ? { cost_usd: args.usage.costUsd }
        : {}),
      // Only when there are any: keeps the insert valid on a database
      // that has not received migration 104 yet.
      ...(args.knowledgeDocumentIds && args.knowledgeDocumentIds.length > 0
        ? { knowledge_document_ids: args.knowledgeDocumentIds }
        : {}),
      // Only on tool turns (columns from migration 105).
      ...(args.steps !== undefined
        ? { steps: clamp(args.steps, 1, MAX_LOGGED_STEPS) }
        : {}),
      ...(args.toolCalls !== undefined
        ? { tool_calls: clamp(args.toolCalls, 0, MAX_LOGGED_TOOL_CALLS) }
        : {}),
    });
    if (error) {
      // A CHECK / NOT NULL violation carries the failing row in `details`:
      // log only the code and the message.
      console.error('[ai usage] log insert failed:', error.code, error.message);
    }
  } catch (err) {
    console.error('[ai usage] log insert threw:', err);
  }
}
