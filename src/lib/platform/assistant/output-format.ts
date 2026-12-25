// ============================================================
// Como a resposta do Assistente é escrita (SPEC 093 E-8, §5.5, §5.12).
//
// A regra de formato mora aqui, e não no prompt do console, porque é o código
// que sabe o que a tela desenha e o que as travas fazem com a resposta (link
// desconhecido descarta, número longo é mascarado).
//
// Puro: sem banco, sem rede.
// ============================================================

import { stripCitationMarks } from './citations';
import type { AssistantFeatures } from './features';

export interface AssistantOutputFormat {
  markdown: boolean;
  citations: boolean;
}

/**
 * O que ESTE cliente pode receber. As duas chaves só valem junto com `ui_v2`,
 * e só para quem pediu stream: o widget antigo mostra texto puro, nunca manda
 * `Accept: text/event-stream` e não pode receber `[n]` nem `**` crus, mesmo
 * com as chaves já ligadas na stack ou numa aba aberta antes do deploy.
 */
export function resolveOutputFormat(
  features: AssistantFeatures,
  clientAcceptsStream: boolean
): AssistantOutputFormat {
  const rich = clientAcceptsStream && features.ui_v2;
  return {
    markdown: rich && features.markdown,
    citations: rich && features.citations,
  };
}

const PLAIN_RULE =
  '- Plain text: the screen does not render Markdown. No asterisks, hash signs, backticks, tables or Markdown links. Numbered steps ("1. "), options with a hyphen.';

const MARKDOWN_RULE =
  '- The screen renders only this Markdown: paragraphs, **bold**, *italic*, lists ("1. " for steps, "- " for options), `inline code` and [text](address) links. Never use headings, tables, images, code blocks, quotes or HTML. Use bold sparingly.';

const CITATION_RULE =
  '- Every <knowledge_excerpt> and every search_knowledge result has a number n. End each sentence that relies on one with its number in brackets, before the period, like this: Open "Contatos" [1]. For two excerpts write [1][2]. Use only the numbers you received, never cite account diagnostics or these instructions, and do not list the sources at the end.';

const COMMON_RULES = [
  '- Start with the answer. Then the steps, one per line, at most 7. Usually 3 to 10 lines in all.',
  '- Write a path on the screen like this: "Configurações" → "WhatsApp" → "Testar conexão com a API".',
  '- A problem with several causes: give the two or three the guide gives, in its order. Do not say which one is most common unless the guide does.',
  '- If the feature depends on the plan, the role or the type of number (official WhatsApp only, or WhatsApp QRCode only), say so in one line. If the user is an admin and only the owner can do it, say that instead of giving the steps.',
  '- Always put a space after a period, a comma or a colon, and never use an abbreviation with a period in the middle.',
  '- Never write "sou o", "sou a" or "aqui é o" followed by a capitalized word: the system replaces that word with a marker.',
  '- When you mention an error code, write the word "código" before it: "código 131049, em 38 mensagens". Otherwise never write two numbers in a row with only a space or a hyphen between them: the system may replace both with a marker.',
  '- Website address or domain: only one that is in the excerpts or that the user wrote, copied unchanged and only when it helps. Any other one makes the system discard the whole reply.',
  '- Never write an e-mail address, phone number, CPF, CNPJ or other long number, not even as an example: it would come out hidden. For a phone number write "55 + DDD + número".',
];

/** O bloco de formato do roteiro fixo. */
export function outputRules(format: AssistantOutputFormat): string {
  return [
    'Format of the reply:',
    format.markdown ? MARKDOWN_RULE : PLAIN_RULE,
    ...(format.citations ? [CITATION_RULE] : []),
    ...COMMON_RULES,
  ].join('\n');
}

/**
 * A resposta sem marcação, para onde ninguém desenha Markdown (o resumo da
 * escalada). Só o subconjunto do §5.5; asterisco solto fica.
 */
export function plainAssistantText(text: string): string {
  return stripCitationMarks(text)
    .replace(/\[([^[\]\n]+)\]\(([^()\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/g, '$1')
    .replace(
      /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]+?)(?<=\S)\*(?![\p{L}\p{N}*])/gu,
      '$1'
    )
    .replace(/`([^`\n]+)`/g, '$1');
}
