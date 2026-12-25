// ============================================================
// Trava das chaves de recurso por variável de ambiente (SPEC 093 E-19,
// ajuste de 2026-12-25, §5.12).
//
// As chaves moram no banco e o proprietário as muda no console. Quem opera o
// deploy pode FIXAR cada uma na stack, com uma variável por chave:
//
//   PLATFORM_ASSISTANT_FEATURE_<CHAVE>=on   liga, qualquer que seja o banco
//   PLATFORM_ASSISTANT_FEATURE_<CHAVE>=off  desliga, qualquer que seja o banco
//   ausente ou vazia                        vale o que está no console
//
// Aceita também `true`/`1` e `false`/`0`. Valor desconhecido é ignorado
// (vale o console), com um aviso no log por variável. A variável é a palavra
// final do operador: com ela definida, o interruptor do console fica travado
// e o valor gravado no banco não tem efeito.
//
// Só servidor: lê `process.env` na hora da chamada, nunca no carregamento do
// módulo (a stack define as variáveis quando o container sobe).
// ============================================================

import {
  ASSISTANT_FEATURES,
  assistantFeatureEnvName,
  type AssistantFeatures,
} from './features';

/** Só as chaves fixadas pela stack, com o valor que ela impõe. */
export type AssistantFeatureLocks = Partial<AssistantFeatures>;

const ON = new Set(['on', 'true', '1']);
const OFF = new Set(['off', 'false', '0']);

const warned = new Set<string>();

export function readAssistantFeatureLocks(
  env: Record<string, string | undefined> = process.env
): AssistantFeatureLocks {
  const locks: AssistantFeatureLocks = {};
  for (const key of ASSISTANT_FEATURES) {
    const name = assistantFeatureEnvName(key);
    const raw = env[name]?.trim().toLowerCase();
    if (!raw) continue;
    if (ON.has(raw)) locks[key] = true;
    else if (OFF.has(raw)) locks[key] = false;
    else if (!warned.has(name)) {
      warned.add(name);
      console.warn(
        `[platform assistant] ${name} has an unknown value and is ignored; use "on" or "off".`
      );
    }
  }
  return locks;
}

/** O valor que vale: o do banco, com as chaves fixadas pela stack por cima. */
export function applyAssistantFeatureLocks(
  stored: AssistantFeatures,
  locks: AssistantFeatureLocks = readAssistantFeatureLocks()
): AssistantFeatures {
  return { ...stored, ...locks };
}
