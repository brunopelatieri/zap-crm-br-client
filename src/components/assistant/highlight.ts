// ============================================================
// `highlight` (SPEC 093 E-12): aponta um elemento da tela atual pelo
// `data-assistant-anchor`. Só mostra onde está; nunca clica.
// O contorno está em `globals.css` (`[data-assistant-highlight]`).
// ============================================================

import type { HighlightAnchor } from '@/lib/platform/assistant/screen/actions';

const HIGHLIGHT_MS = 4000;

/** O elemento da âncora, se estiver visível nesta tela. */
export function findAnchor(anchor: HighlightAnchor): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(
    `[data-assistant-anchor="${anchor}"]`
  );
  return [...all].find((el) => el.getClientRects().length > 0) ?? null;
}

export function highlightElement(el: HTMLElement): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  el.setAttribute('data-assistant-highlight', '');
  window.setTimeout(
    () => el.removeAttribute('data-assistant-highlight'),
    HIGHLIGHT_MS
  );
}
