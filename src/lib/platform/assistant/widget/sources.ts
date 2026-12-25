// ============================================================
// Fontes e citações no widget (SPEC 093 §5.3 e §5.5).
//
// Dois formatos chegam do servidor:
//   * novo: `[{ n, title, section, document_id }]` — o texto traz `[n]`;
//   * antigo: `[{ title }]` — linhas já gravadas e servidor sem citações.
// Só o formato novo transforma o texto. O servidor já removeu os `[n]` que
// não existem no turno; aqui, número sem fonte continua sendo texto.
//
// Puro: sem React, sem rede.
// ============================================================

export interface WidgetSource {
  /** Número citado no texto; `null` no formato antigo. */
  n: number | null;
  title: string;
  section: string | null;
  documentId: string | null;
}

const isNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 100;

export function parseSources(raw: unknown): WidgetSource[] {
  if (!Array.isArray(raw)) return [];
  const out: WidgetSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const title = typeof s.title === 'string' ? s.title.trim() : '';
    if (!title) continue;
    out.push({
      n: isNumber(s.n) ? s.n : null,
      title,
      section:
        typeof s.section === 'string' && s.section.trim()
          ? s.section.trim()
          : null,
      documentId: typeof s.document_id === 'string' ? s.document_id : null,
    });
  }
  return out;
}

/**
 * Os números que o texto pode citar. Vazio = formato antigo (ou misturado):
 * mostra a lista de títulos e não transforma nada.
 */
export function citationNumbers(
  sources: readonly WidgetSource[]
): ReadonlySet<number> {
  const numbers = new Set<number>();
  for (const s of sources) {
    if (s.n === null) return new Set();
    numbers.add(s.n);
  }
  return numbers;
}

export type CitationSegment =
  { type: 'text'; text: string } | { type: 'cite'; n: number };

const MARKER = /\[(\d{1,2})\]/g;

/** Texto puro: separa os `[n]` que têm fonte. */
export function splitCitations(
  text: string,
  numbers: ReadonlySet<number>
): CitationSegment[] {
  const out: CitationSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKER)) {
    const n = Number(match[1]);
    if (!numbers.has(n)) continue;
    if (match.index > last) {
      out.push({ type: 'text', text: text.slice(last, match.index) });
    }
    out.push({ type: 'cite', n });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

export const CITATION_HREF_PREFIX = '#assistant-source-';

/** Blocos e trechos de código: ali um `[1]` é código, não citação. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;

/** Markdown: cada `[n]` com fonte vira um link para o rodapé. */
export function linkCitations(
  markdown: string,
  numbers: ReadonlySet<number>
): string {
  if (numbers.size === 0) return markdown;
  return markdown
    .split(CODE)
    .map((part, i) =>
      // `split` com grupo: índices ímpares são o código.
      i % 2 === 1
        ? part
        : part.replace(MARKER, (marker: string, digits: string, at: number) => {
            const n = Number(digits);
            if (!numbers.has(n)) return marker;
            const before = part[at - 1];
            const after = part[at + marker.length];
            // Já é link ou imagem, ou está escapado.
            if (after === '(' || before === '!' || before === '\\') {
              return marker;
            }
            return `[\\[${n}\\]](${CITATION_HREF_PREFIX}${n})`;
          })
    )
    .join('');
}

/** O número de um link gerado por `linkCitations`, ou `null`. */
export function citationFromHref(href: unknown): number | null {
  if (typeof href !== 'string' || !href.startsWith(CITATION_HREF_PREFIX)) {
    return null;
  }
  const n = Number(href.slice(CITATION_HREF_PREFIX.length));
  return isNumber(n) ? n : null;
}

/** Para copiar: tira os `[n]` que só fazem sentido com o rodapé. */
export function stripCitations(
  text: string,
  numbers: ReadonlySet<number>
): string {
  if (numbers.size === 0) return text;
  return text.replace(/ ?\[(\d{1,2})\]/g, (marker, digits: string) =>
    numbers.has(Number(digits)) ? '' : marker
  );
}
