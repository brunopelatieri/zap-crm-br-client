'use client';

// ============================================================
// O registro de tela do Assistente (SPEC 093 E-11, §5.6). Fica num contexto
// próprio e nunca muda de valor: declarar uma tela não redesenha nada, e o
// painel só o lê na hora de enviar.
//
// Fora do painel do CRM (console, portal, testes) os hooks não fazem nada.
// ============================================================

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { resolveSection } from '@/components/settings/settings-sections';
import type { ScreenPayload } from '@/lib/platform/assistant/screen/catalog';
import {
  createScreenRegistry,
  type ScreenDeclaration,
  type ScreenRegistry,
} from '@/lib/platform/assistant/screen/client';

const ScreenRegistryContext = createContext<ScreenRegistry | null>(null);

export function ScreenRegistryProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(createScreenRegistry);
  return (
    <ScreenRegistryContext.Provider value={registry}>
      {children}
    </ScreenRegistryContext.Provider>
  );
}

/**
 * Declara a tela atual ao Assistente enquanto o componente estiver montado.
 * `null` = nada a declarar agora (carregando, ou outro componente declara).
 * Só o que está em `screen/catalog.ts`; os fatos saem de `screen/facts.ts`.
 */
export function useScreenContext(screen: ScreenDeclaration | null): void {
  const registry = useContext(ScreenRegistryContext);
  // A tela monta o objeto a cada desenho; o que conta é o conteúdo.
  const json = screen ? JSON.stringify(screen) : null;
  useEffect(() => {
    if (!registry || !json) return;
    return registry.declare(JSON.parse(json) as ScreenDeclaration);
  }, [registry, json]);
}

/**
 * Há alteração não salva nesta tela: o botão do Assistente pergunta antes de
 * sair dela. Sinal só local, não vai ao servidor.
 */
export function useUnsavedChanges(unsaved: boolean): void {
  const registry = useContext(ScreenRegistryContext);
  useEffect(() => {
    if (!registry || !unsaved) return;
    return registry.markUnsaved();
  }, [registry, unsaved]);
}

export function useScreenRegistry(): ScreenRegistry {
  const registry = useContext(ScreenRegistryContext);
  if (!registry) {
    throw new Error(
      'useScreenRegistry must be used within ScreenRegistryProvider'
    );
  }
  return registry;
}

/** O corpo `screen` da página aberta agora. */
export function currentScreen(registry: ScreenRegistry): ScreenPayload | null {
  const { pathname, search } = window.location;
  return registry.payload({
    pathname,
    settingsSection: resolveSection(new URLSearchParams(search).get('tab')),
  });
}
