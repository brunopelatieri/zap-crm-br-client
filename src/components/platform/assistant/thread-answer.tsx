'use client';

// ============================================================
// O texto de uma resposta na aba Conversas, desenhado como no painel do
// usuário (SPEC 093 §5.5): o mesmo Markdown restrito, os mesmos marcadores e
// a mesma lista de fontes. Sem runtime: só a parte de texto.
// ============================================================

import { useMemo } from 'react';
import { TextMessagePartProvider } from '@assistant-ui/react';

import { AssistantMarkdown } from '@/components/assistant/markdown';
import { SourceList } from '@/components/assistant/sources';
import {
  citationNumbers,
  parseSources,
} from '@/lib/platform/assistant/widget/sources';

export function ThreadAnswer({
  messageId,
  content,
  sources,
}: {
  messageId: string;
  content: string;
  sources: unknown;
}) {
  const parsed = useMemo(() => parseSources(sources), [sources]);
  const numbers = useMemo(() => citationNumbers(parsed), [parsed]);
  return (
    <div className="space-y-2">
      <div className="text-foreground break-words">
        <TextMessagePartProvider text={content}>
          <AssistantMarkdown messageId={messageId} numbers={numbers} />
        </TextMessagePartProvider>
      </div>
      <SourceList messageId={messageId} sources={parsed} numbered />
    </div>
  );
}
