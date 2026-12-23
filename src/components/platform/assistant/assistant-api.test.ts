import { createElement, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { useAssistantError } from './assistant-api';

// `t` estável, como o do next-intl: o teste mede só o hook.
vi.mock('next-intl', () => {
  const t = Object.assign((key: string) => key, { has: () => true });
  return { useTranslations: () => t };
});

describe('useAssistantError', () => {
  it('devolve a mesma função entre renderizações', () => {
    const seen: unknown[] = [];
    function Probe() {
      const [renders, setRenders] = useState(0);
      seen.push(useAssistantError());
      // Atualizar o estado durante o render faz o React renderizar de novo
      // com os mesmos hooks, sem precisar de DOM.
      if (renders === 0) setRenders(1);
      return null;
    }

    renderToString(createElement(Probe));

    // As abas do console usam a função em dependências de efeito: identidade
    // nova a cada render vira um laço de chamadas à API.
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
  });
});
