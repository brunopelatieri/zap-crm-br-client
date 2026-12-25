// Constantes PURAS do console do assistente (sem banco, sem Next): a tela
// (client component) e os serviços leem daqui. Importar um `*-service.ts` num
// componente de cliente arrastaria o cliente de service role para o bundle.

/** Espelho do CHECK da 115 (`platform_assistant_prompts` e `system_prompt`). */
export const PLATFORM_PROMPT_MAX_CHARS = 20_000;
export const PLATFORM_PROMPT_NOTE_MAX_CHARS = 500;
export const PLATFORM_AUDIENCE_MAX_PLANS = 50;

// SPEC 093 F3 — revisão de uma resposta. Espelho dos CHECKs da 128
// (`platform_assistant_reviews`).
export const REVIEW_VERDICTS = ['approved', 'rejected'] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];
export const IDEAL_ANSWER_MAX_CHARS = 8_000;
