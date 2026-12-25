'use client';

// ============================================================
// Markdown restrito (SPEC 093 §5.5, E-8): parágrafo, negrito, itálico,
// listas, código em linha e link. Imagem, HTML cru e tabela (sem
// `remark-gfm`) não viram elemento; título vira parágrafo comum.
// ============================================================

import { useMemo, type ComponentType, type ReactNode } from 'react';
import {
  MarkdownTextPrimitive,
  type MarkdownTextPrimitiveProps,
} from '@assistant-ui/react-markdown';

import {
  citationFromHref,
  linkCitations,
} from '@/lib/platform/assistant/widget/sources';

import { CitationMarker } from './sources';

type Components = NonNullable<MarkdownTextPrimitiveProps['components']>;

const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

export const MARKDOWN_ALLOWED_ELEMENTS = [
  'p',
  'strong',
  'em',
  'ul',
  'ol',
  'li',
  'code',
  'a',
  'br',
  // Só para virarem parágrafo, sem se colar ao texto vizinho.
  ...HEADINGS,
];

/** O `node` do react-markdown não é atributo de HTML. */
function withoutNode<P extends { node?: unknown }>(props: P) {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

/**
 * Só endereço `http(s)` absoluto vira link: a trava do servidor não vê
 * `mailto:`, `tel:` nem caminho relativo (SPEC 093 §5.12).
 */
const ABSOLUTE_HTTP = /^https?:\/\//i;

const PARAGRAPH = 'my-1.5 whitespace-pre-line first:mt-0 last:mb-0';

export interface AssistantLinkProps {
  /** Sempre `http(s)` absoluto. */
  href: string;
  children: ReactNode;
}

export function AssistantMarkdown({
  messageId,
  numbers,
  link: Link,
}: {
  messageId: string;
  /** Números citáveis; vazio = não transforma nada. */
  numbers: ReadonlySet<number>;
  /** Outro desenho de link (console). Sem ele, o do widget. */
  link?: ComponentType<AssistantLinkProps>;
}) {
  const components = useMemo<Components>(() => {
    const paragraph: Components['p'] = (props) => (
      <p {...withoutNode(props)} className={PARAGRAPH} />
    );
    return {
      p: paragraph,
      ...Object.fromEntries(HEADINGS.map((h) => [h, paragraph])),
      ul: (props) => (
        <ul
          {...withoutNode(props)}
          className="my-1.5 list-disc space-y-1 pl-5"
        />
      ),
      ol: (props) => (
        <ol
          {...withoutNode(props)}
          className="my-1.5 list-decimal space-y-1 pl-5"
        />
      ),
      code: (props) => (
        <code
          {...withoutNode(props)}
          className="bg-background/70 rounded px-1 py-0.5 font-mono text-[0.85em] break-all whitespace-pre-wrap"
        />
      ),
      a: ({ href, children, title }) => {
        const n = citationFromHref(href);
        if (n !== null) {
          return numbers.has(n) ? (
            <CitationMarker messageId={messageId} n={n} />
          ) : (
            <>{children}</>
          );
        }
        if (!href || !ABSOLUTE_HTTP.test(href)) return <>{children}</>;
        if (Link) return <Link href={href}>{children}</Link>;
        return (
          <a
            href={href}
            title={title}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary break-all underline underline-offset-2"
          >
            {children}
          </a>
        );
      },
    };
  }, [messageId, numbers, Link]);

  return (
    <MarkdownTextPrimitive
      smooth={false}
      skipHtml
      allowedElements={MARKDOWN_ALLOWED_ELEMENTS}
      unwrapDisallowed
      components={components}
      preprocess={(text) => linkCitations(text, numbers)}
    />
  );
}
