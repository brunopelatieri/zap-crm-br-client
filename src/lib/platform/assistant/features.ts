// ============================================================
// Chaves de recurso do Assistente da plataforma (SPEC 093 E-19).
//
// Moram em `platform_assistant_config.features` (migração 128) e valem para
// a plataforma inteira, não por plano. AUSENTE = DESLIGADA: só `true` liga.
// O proprietário muda no console ou em `/api/platform/v1/assistant`, sem
// deploy; o widget as recebe em `GET /api/assistant/availability`.
//
// Puro: sem banco, sem rede. Pode ser importado pelo navegador.
// ============================================================

export const ASSISTANT_FEATURES = [
  'streaming',
  'ui_v2',
  'markdown',
  'citations',
  'feedback',
  'screen_context',
  'actions',
] as const;

export type AssistantFeature = (typeof ASSISTANT_FEATURES)[number];
export type AssistantFeatures = Record<AssistantFeature, boolean>;

/** Fase da SPEC 093 (§7) em que cada chave passa a valer. */
export const ASSISTANT_FEATURE_PHASE: Record<
  AssistantFeature,
  'F1' | 'F2' | 'F3' | 'F5'
> = {
  streaming: 'F1',
  ui_v2: 'F2',
  markdown: 'F2',
  citations: 'F2',
  feedback: 'F3',
  screen_context: 'F5',
  actions: 'F5',
};

/**
 * Chaves que já têm efeito no código. O console mostra as sete e marca as de
 * fora desta lista como sem efeito. A fase que implementar uma chave a
 * acrescenta aqui e revê o texto dela em
 * `Platform.assistant.config.features.<chave>`.
 */
export const IMPLEMENTED_ASSISTANT_FEATURES: readonly AssistantFeature[] = [
  'streaming',
  'ui_v2',
  'markdown',
  'citations',
  'feedback',
  'screen_context',
  'actions',
];

/**
 * Variável de ambiente que fixa a chave na stack (`features-env.ts`):
 * `streaming` → `PLATFORM_ASSISTANT_FEATURE_STREAMING`.
 */
export function assistantFeatureEnvName(key: AssistantFeature): string {
  return `PLATFORM_ASSISTANT_FEATURE_${key.toUpperCase()}`;
}

function isFeature(key: string): key is AssistantFeature {
  return (ASSISTANT_FEATURES as readonly string[]).includes(key);
}

/** As sete chaves, sempre todas. Qualquer coisa que não seja `true` é não. */
export function parseAssistantFeatures(raw: unknown): AssistantFeatures {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    ASSISTANT_FEATURES.map((k) => [k, obj[k] === true])
  ) as AssistantFeatures;
}

/**
 * O `features` de um `PATCH`: só as chaves enviadas mudam. Chave
 * desconhecida ou valor que não é booleano é erro (mensagem em inglês, vai
 * na resposta da API).
 */
export function parseAssistantFeaturesPatch(
  raw: unknown
):
  | { ok: true; value: Partial<AssistantFeatures> }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: "'features' must be an object" };
  }
  if (Object.keys(raw).length === 0) {
    return { ok: false, error: "'features' must change at least one key" };
  }
  const value: Partial<AssistantFeatures> = {};
  for (const [key, on] of Object.entries(raw)) {
    if (!isFeature(key)) {
      return {
        ok: false,
        error: `'features' accepts only: ${ASSISTANT_FEATURES.join(', ')}`,
      };
    }
    if (typeof on !== 'boolean') {
      return { ok: false, error: `'features.${key}' must be a boolean` };
    }
    value[key] = on;
  }
  return { ok: true, value };
}
