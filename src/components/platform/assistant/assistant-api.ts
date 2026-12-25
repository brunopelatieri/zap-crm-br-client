'use client';

// Chamadas do console do assistente (SPEC 091 F2). As rotas falam inglês com
// `code` estável; a tela traduz pelo `code` (`Platform.assistant.errors.*`),
// nunca mostra o texto em inglês do servidor.

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';

import type { AssistantFeatures } from '@/lib/platform/assistant/features';

export const ASSISTANT_API = '/api/platform/assistant';

export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      code: string;
      extra: Record<string, unknown>;
    };

export async function assistantFetch<T>(
  path: string,
  init?: Omit<RequestInit, 'body'> & { json?: unknown; body?: BodyInit }
): Promise<ApiResult<T>> {
  const { json, ...rest } = init ?? {};
  try {
    const res = await fetch(`${ASSISTANT_API}${path}`, {
      cache: 'no-store',
      ...rest,
      ...(json !== undefined
        ? {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(json),
          }
        : {}),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      const { code, error: _error, ...extra } = payload;
      void _error;
      return {
        ok: false,
        status: res.status,
        code: typeof code === 'string' ? code : 'generic',
        extra,
      };
    }
    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, status: 0, code: 'network', extra: {} };
  }
}

/** Mensagem traduzida de um `code` de erro; desconhecido cai em `generic`. */
export function useAssistantError() {
  const t = useTranslations('Platform.assistant.errors');
  // Identidade estável: as abas usam esta função nas dependências de
  // `useCallback`/`useEffect`; uma nova a cada render recarrega sem parar.
  return useCallback(
    (code: string | undefined): string =>
      code && t.has(code) ? t(code) : t('generic'),
    [t]
  );
}

/** Estado mascarado devolvido por `GET /api/platform/assistant` (sem segredo). */
export interface AssistantState {
  configured: boolean;
  active: boolean;
  hasKey: boolean;
  hasEmbeddingsKey: boolean;
  provider: 'openai' | 'anthropic' | 'openrouter' | null;
  model: string | null;
  embeddingsProvider: 'openai' | 'openrouter';
  systemPrompt: string | null;
  dailyTokenBudget: number;
  providerOptions: { denyDataCollection: boolean };
  /** Chaves de recurso (SPEC 093 E-19): sempre as sete. */
  features: AssistantFeatures;
  /** Chaves fixadas por variável de ambiente da stack; o console não as muda. */
  featureLocks: Partial<AssistantFeatures>;
  updatedAt: string | null;
  defaults: {
    provider: 'openai' | 'anthropic' | 'openrouter';
    model: string;
    dailyTokenBudget: number;
  };
}
