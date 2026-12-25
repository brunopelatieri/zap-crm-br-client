// ============================================================
// Tipos e listas fechadas do voto 👍/👎 (SPEC 093 E-14). Puro, para o
// navegador poder importar sem levar o código de servidor de `feedback.ts`.
// ============================================================

/** Espelho do CHECK `reason` da 128. */
export const FEEDBACK_REASONS = [
  'wrong',
  'incomplete',
  'not_understood',
  'outdated',
  'other',
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export type FeedbackRating = 'up' | 'down';

export const FEEDBACK_COMMENT_MAX = 500;

export interface MessageFeedback {
  rating: FeedbackRating;
  reason: FeedbackReason | null;
  comment: string | null;
}

export function toFeedbackReason(raw: unknown): FeedbackReason | null {
  return FEEDBACK_REASONS.find((r) => r === raw) ?? null;
}
