// ============================================================
// Citações do Assistente (SPEC 093 E-9, §5.5).
//
//   1. cada trecho do turno ganha um número: os do prompt primeiro
//      (`<knowledge_excerpt n="1" …>`), depois os de `search_knowledge`; um
//      trecho que volta na busca mantém o número que já tinha;
//   2. o modelo escreve `[n]` ao fim da frase apoiada no trecho;
//   3. o servidor tira do texto todo `[n]` que não existe no turno e monta
//      `sources` só com os trechos citados. Sem nenhuma marca válida, quem
//      chama mostra os títulos recuperados, como antes.
//
// `clean` roda também em cada começo da resposta (stream): o texto limpo de um
// começo, cortado numa quebra de linha, é o começo do texto limpo inteiro.
// Por isso nenhuma marca atravessa linha.
//
// Puro: sem banco, sem rede. O widget importa os tipos e a leitura.
// ============================================================

import { isUuid } from '@/lib/api/uuid';

/**
 * Uma fonte da resposta. Com `n`, o trecho foi citado no texto como `[n]`.
 * Só com `title`: linha antiga, resposta sem citação ou recurso desligado.
 */
export interface AssistantSource {
  title: string;
  n?: number;
  section?: string | null;
  document_id?: string | null;
}

/** Títulos sem citação, como sempre foi. */
export const MAX_TITLE_SOURCES = 5;
/** Mais que os trechos de um turno (5 no prompt e 3 buscas de 3). */
export const MAX_CITED_SOURCES = 20;
const LABEL_MAX = 200;
/** Separador que o indexador põe entre documento e seção (`chunk.ts`). */
const PATH_SEPARATOR = ' › ';

/** `[1]`, `[ 1 ]`, `[1, 2]`; `[1](…)` é link, não citação. */
const MARK_RE = /\[[ \t]*(\d{1,3}(?:[ \t]*[,;][ \t]*\d{1,3})*)[ \t]*\](?!\()/g;

export interface CitableHit {
  chunkId: string;
  documentId: string | null;
  title: string | null;
  heading: string | null;
}

/** Título da seção do trecho, sem o prefixo do documento; null sem seção. */
export function sectionOf(
  title: string | null,
  heading: string | null
): string | null {
  const path = heading?.trim();
  if (!path) return null;
  const doc = title?.trim() ?? '';
  if (path === doc) return null;
  let section = path;
  if (doc && path.startsWith(doc + PATH_SEPARATOR)) {
    section = path.slice(doc.length + PATH_SEPARATOR.length);
  } else if (path.endsWith('…') && doc.startsWith(path.slice(0, -1))) {
    // Título tão longo que o indexador cortou antes de chegar à seção.
    return null;
  } else if (path.includes(PATH_SEPARATOR)) {
    // Documento renomeado depois de indexado: o prefixo é o título antigo.
    section = path.slice(path.indexOf(PATH_SEPARATOR) + PATH_SEPARATOR.length);
  }
  return section.trim().slice(0, LABEL_MAX) || null;
}

/** Reescreve as marcas: só os números de `valid` ficam, um por colchete. */
function rewriteMarks(
  text: string,
  valid: (n: number) => boolean
): { text: string; cited: Set<number> } {
  const cited = new Set<number>();
  let out = '';
  let last = 0;
  for (const m of text.matchAll(MARK_RE)) {
    out += text.slice(last, m.index);
    last = m.index + m[0].length;
    const kept = [...new Set(m[1].split(/[,;]/).map(Number))].filter(valid);
    if (kept.length > 0) {
      for (const n of kept) {
        cited.add(n);
        out += `[${n}]`;
      }
      continue;
    }
    // A marca some com o espaço que a separava da frase.
    let end = out.length;
    while (end > 0 && (out[end - 1] === ' ' || out[end - 1] === '\t')) end--;
    out = out.slice(0, end);
    if (out === '' || out.endsWith('\n')) {
      while (text[last] === ' ' || text[last] === '\t') last++;
    }
  }
  return { text: last === 0 ? text : out + text.slice(last), cited };
}

/**
 * Tira toda marca de citação. O histórico vai ao modelo assim: os números
 * eram dos trechos de OUTRO turno e hoje apontariam para o guia errado.
 */
export function stripCitationMarks(text: string): string {
  return rewriteMarks(text, () => false).text;
}

export interface CitationRegistry {
  /** O número do trecho (novo ou o que já tinha); null sem título a mostrar. */
  numberFor(hit: CitableHit): number | null;
  /** O texto só com marcas que existem no turno, na forma `[n]`. */
  clean(text: string): string;
  /** As fontes citadas em `text`, em ordem de número. */
  citedIn(text: string): AssistantSource[];
}

export function createCitationRegistry(): CitationRegistry {
  const byChunk = new Map<string, number>();
  const sources = new Map<number, AssistantSource>();
  const known = (n: number) => sources.has(n);
  return {
    numberFor(hit) {
      const had = byChunk.get(hit.chunkId);
      if (had !== undefined) return had;
      const title = hit.title?.trim().slice(0, LABEL_MAX);
      if (!title || sources.size >= MAX_CITED_SOURCES) return null;
      const n = sources.size + 1;
      byChunk.set(hit.chunkId, n);
      sources.set(n, {
        n,
        title,
        section: sectionOf(hit.title, hit.heading),
        document_id: isUuid(hit.documentId) ? hit.documentId : null,
      });
      return n;
    },
    clean: (text) => rewriteMarks(text, known).text,
    citedIn: (text) =>
      [...rewriteMarks(text, known).cited]
        .sort((a, b) => a - b)
        .map((n) => ({ ...(sources.get(n) as AssistantSource) })),
  };
}

/**
 * Lê `sources` de fora do código (o `jsonb` gravado, o evento do stream).
 * Item sem título é descartado; número repetido ou inválido também.
 */
export function parseAssistantSources(raw: unknown): AssistantSource[] {
  if (!Array.isArray(raw)) return [];
  const out: AssistantSource[] = [];
  const seen = new Set<number>();
  let titles = 0;
  for (const item of raw) {
    if (out.length >= MAX_CITED_SOURCES) break;
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const title =
      typeof s.title === 'string' ? s.title.trim().slice(0, LABEL_MAX) : '';
    if (!title) continue;
    if (s.n === undefined || s.n === null) {
      if (titles >= MAX_TITLE_SOURCES) continue;
      titles++;
      out.push({ title });
      continue;
    }
    const n = s.n;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || seen.has(n)) {
      continue;
    }
    seen.add(n);
    out.push({
      n,
      title,
      section:
        typeof s.section === 'string'
          ? s.section.trim().slice(0, LABEL_MAX) || null
          : null,
      document_id: isUuid(s.document_id) ? s.document_id : null,
    });
  }
  return out;
}
