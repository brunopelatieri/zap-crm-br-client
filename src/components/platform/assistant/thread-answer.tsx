'use client';

// ============================================================
// O texto de uma resposta na aba Conversas, desenhado como no painel do
// usuário (SPEC 093 §5.5): o mesmo Markdown restrito, os mesmos marcadores e
// a mesma lista de fontes. Sem runtime: só a parte de texto. O texto gravado
// fica recolhido abaixo: o que o renderizador descarta também é exportado.
//
// Diferença do painel: o que se clica é o endereço, não o texto do link (SPEC
// 093 F7, M-1). Quem escreve a resposta pode ser o cliente, e quem clica aqui
// é o proprietário da plataforma.
// ============================================================

import { useMemo } from 'react';
import { TextMessagePartProvider } from '@assistant-ui/react';
import { useTranslations } from 'next-intl';

import {
  AssistantMarkdown,
  type AssistantLinkProps,
} from '@/components/assistant/markdown';
import { SourceList } from '@/components/assistant/sources';
import {
  citationNumbers,
  parseSources,
} from '@/lib/platform/assistant/widget/sources';

/**
 * O endereço como o navegador o lê (domínio de letras parecidas vira
 * punycode), sem o usuário antes do `@`, que se passa por domínio.
 */
function browserUrl(href: string): string | null {
  try {
    const url = new URL(href);
    url.username = '';
    url.password = '';
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Só o endereço é clicável, e o que está escrito nele é o próprio `href`. O
 * texto do Markdown é do cliente: clicável, ele viraria outro endereço com um
 * autolink aninhado ou empurraria o destino para fora da tela. Os `<bdi>`
 * prendem o destino ao seu texto, apesar de caractere de direção. O `title`
 * não passa: ele anunciaria outro endereço.
 */
function ConsoleLink({ href, children }: AssistantLinkProps) {
  const t = useTranslations('Platform.assistant.threads');
  const url = browserUrl(href);
  return (
    <bdi dir="ltr">
      <bdi>{children}</bdi>
      <span className="border-border text-muted-foreground mx-1 rounded border box-decoration-clone px-1 text-xs">
        {t('linkTarget')}{' '}
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary font-mono break-all underline underline-offset-2"
          >
            <bdi dir="ltr">{url}</bdi>
          </a>
        ) : (
          <bdi dir="ltr" className="font-mono break-all">
            {href}
          </bdi>
        )}
      </span>
    </bdi>
  );
}

export function ThreadAnswer({
  messageId,
  content,
  sources,
}: {
  messageId: string;
  content: string;
  sources: unknown;
}) {
  const t = useTranslations('Platform.assistant.threads');
  const parsed = useMemo(() => parseSources(sources), [sources]);
  const numbers = useMemo(() => citationNumbers(parsed), [parsed]);
  return (
    <div className="space-y-2">
      <div className="text-foreground break-words">
        <TextMessagePartProvider text={content}>
          <AssistantMarkdown
            messageId={messageId}
            numbers={numbers}
            link={ConsoleLink}
          />
        </TextMessagePartProvider>
      </div>
      <SourceList messageId={messageId} sources={parsed} numbered />
      <details className="text-muted-foreground text-xs">
        <summary className="cursor-pointer">{t('storedText')}</summary>
        <p className="mt-1 break-words whitespace-pre-wrap">{content}</p>
      </details>
    </div>
  );
}
