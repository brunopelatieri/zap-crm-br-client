// Constantes PURAS do console do assistente (sem banco, sem Next): a tela
// (client component) e os serviços leem daqui. Importar um `*-service.ts` num
// componente de cliente arrastaria o cliente de service role para o bundle.

/** Espelho do CHECK da 115 (`platform_assistant_prompts` e `system_prompt`). */
export const PLATFORM_PROMPT_MAX_CHARS = 20_000;
export const PLATFORM_PROMPT_NOTE_MAX_CHARS = 500;
export const PLATFORM_AUDIENCE_MAX_PLANS = 50;
