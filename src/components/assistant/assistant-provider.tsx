'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  fetchAssistantAvailability,
  type AssistantAvailability,
} from '@/hooks/use-assistant';

interface AssistantContextValue {
  /** null enquanto carrega; o botão só aparece com `available: true`. */
  availability: AssistantAvailability | null;
  /** Atualiza a cota exibida depois de uma mensagem. */
  setQuota: (quota: { used: number | null; limit: number | null }) => void;
  /** O servidor disse 404: o assistente sumiu (desligado no meio da sessão). */
  markUnavailable: () => void;
}

const AssistantContext = createContext<AssistantContextValue | null>(null);

/**
 * Uma chamada a `GET /api/assistant/availability` por sessão do painel
 * (SPEC 091 A-18), como o plano. Falha = indisponível (fecha).
 */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const [availability, setAvailability] =
    useState<AssistantAvailability | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAssistantAvailability()
      .then((a) => {
        if (alive) setAvailability(a);
      })
      .catch(() => {
        if (alive) setAvailability({ available: false });
      });
    return () => {
      alive = false;
    };
  }, []);

  const setQuota = useCallback(
    (quota: { used: number | null; limit: number | null }) => {
      setAvailability((prev) => {
        if (!prev?.available) return prev;
        const used = quota.used ?? prev.used ?? 0;
        const limit = quota.limit ?? prev.limit ?? 0;
        return { ...prev, used, limit, remaining: Math.max(0, limit - used) };
      });
    },
    []
  );

  const markUnavailable = useCallback(
    () => setAvailability({ available: false }),
    []
  );

  const value = useMemo(
    () => ({ availability, setQuota, markUnavailable }),
    [availability, setQuota, markUnavailable]
  );

  return (
    <AssistantContext.Provider value={value}>
      {children}
    </AssistantContext.Provider>
  );
}

export function useAssistantContext(): AssistantContextValue {
  const ctx = useContext(AssistantContext);
  if (!ctx) {
    throw new Error(
      'useAssistantContext must be used within AssistantProvider'
    );
  }
  return ctx;
}
