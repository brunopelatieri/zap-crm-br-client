// ============================================================
// O lado do navegador do contexto de tela (SPEC 093 E-11, §5.6).
//
// Cada tela declara o que o catálogo prevê; no envio, o painel monta o corpo
// `screen` com o que estiver declarado naquela hora. Sai daqui a rota PADRÃO
// (`/broadcasts/[id]`), nunca a URL: `?c=` e `?contact=` levam o id de um
// cliente final. O servidor confere tudo de novo (`catalog.ts`).
//
// O registro também guarda o sinal, só local, de alteração não salva: ele não
// vai ao servidor, serve para o botão do Assistente perguntar antes de sair.
//
// Puro: sem React, sem rede.
// ============================================================

import {
  SCREEN_ROUTES,
  type ScreenFactValue,
  type ScreenModule,
  type ScreenPayload,
  type ScreenRefs,
  type ScreenRoute,
} from './catalog';

/** Fato ausente (`null`/`undefined`) é omitido no envio. */
export type ScreenFacts = Record<string, ScreenFactValue | null | undefined>;

export interface ScreenDeclaration {
  /** `shell` não se declara: vale sozinho quando a tela não declara nada. */
  module: Exclude<ScreenModule, 'shell'>;
  facts?: ScreenFacts;
  refs?: { [K in keyof ScreenRefs]?: string | null };
}

const segments = (path: string): string[] => path.split('/').filter(Boolean);
const isParam = (segment: string): boolean => segment.startsWith('[');

/** Sem parâmetro primeiro: `/broadcasts/new` não é `/broadcasts/[id]`. */
const ROUTE_PATTERNS = SCREEN_ROUTES.map((route) => ({
  route,
  parts: segments(route),
})).sort(
  (a, b) => a.parts.filter(isParam).length - b.parts.filter(isParam).length
);

/** A rota padrão do caminho atual; `null` fora do catálogo. */
export function screenRouteOf(pathname: string): ScreenRoute | null {
  const path = segments(pathname);
  const found = ROUTE_PATTERNS.find(
    ({ parts }) =>
      parts.length === path.length &&
      parts.every((part, i) => isParam(part) || part === path[i])
  );
  return found?.route ?? null;
}

function present<T>(
  values: Record<string, T | null | undefined> | undefined
): Record<string, T> | undefined {
  const entries = Object.entries(values ?? {}).filter(
    (e): e is [string, T] => e[1] !== null && e[1] !== undefined
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export interface ScreenRegistry {
  /** Registra a tela; devolve como desfazer. A última declarada vale. */
  declare: (screen: ScreenDeclaration) => () => void;
  /** Há alteração não salva enquanto não for desfeito. */
  markUnsaved: () => () => void;
  hasUnsaved: () => boolean;
  /** O corpo `screen`; `null` numa rota fora do catálogo. */
  payload: (location: {
    pathname: string;
    /** Seção de Configurações já resolvida; ignorada nas outras telas. */
    settingsSection?: string;
  }) => ScreenPayload | null;
}

export function createScreenRegistry(): ScreenRegistry {
  const screens = new Set<{ screen: ScreenDeclaration }>();
  const unsaved = new Set<object>();
  return {
    declare(screen) {
      const entry = { screen };
      screens.add(entry);
      return () => void screens.delete(entry);
    },
    markUnsaved() {
      const token = {};
      unsaved.add(token);
      return () => void unsaved.delete(token);
    },
    hasUnsaved: () => unsaved.size > 0,
    payload({ pathname, settingsSection }) {
      const route = screenRouteOf(pathname);
      if (!route) return null;
      const current = [...screens].at(-1)?.screen;
      const facts = current
        ? present(current.facts)
        : route === '/settings'
          ? present({ settings_section: settingsSection })
          : undefined;
      const refs = present(current?.refs);
      return {
        module: current?.module ?? 'shell',
        route,
        ...(facts ? { facts } : {}),
        ...(refs ? { refs } : {}),
      };
    },
  };
}
