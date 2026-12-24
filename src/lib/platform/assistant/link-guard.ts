// ============================================================
// Trava de links do assistente da plataforma.
//
// Usa a mesma busca da auto-resposta (`findDisallowedLinks`) e tira dela três
// falsos positivos que descartavam respostas boas. A auto-resposta, que
// escreve ao cliente final pelo WhatsApp, não muda.
//
//   1. O endereço que a própria pessoa digitou pode voltar: as mensagens dela
//      (mascaradas, como o modelo as viu) entram no texto confiável. Vale a
//      mesma regra do prompt: o link idêntico, ou o site sem caminho.
//   2. Nome de arquivo ("contatos.csv") não é link: só extensões que não são
//      domínio de topo. ".zip", ".mov" e ".md" são, e continuam barradas.
//   3. Frase colada na seguinte ("fim.Depois") ganha o espaço que faltava. O
//      que a pessoa recebe deixa de ter a forma de um link; a decisão é tomada
//      sobre o texto já separado.
//
// Puro: sem banco, sem rede.
// ============================================================

import { findDisallowedLinks } from '@/lib/ai/output-guard';

const FILE_NAME_RE =
  /^(?!www\.)(?:[\p{L}\p{N}\-]+\.){1,3}(?:csv|xlsx?|pdf|docx?|txt|pptx?|jsonl?|vcf|xml|jpe?g|png|gif|webp|svg|ogg|mcpb)$/iu;

/** Duas partes, a segunda como começo de frase: "Depois", "Se", "Não". */
const GLUED_RE = /^[\p{L}\p{N}\-]+\.\p{Lu}\p{Ll}+$/u;

/**
 * Põe o espaço nas ocorrências soltas de `glued`. Pedaço de um endereço
 * maior (caminho, porta, `@`, mais um ponto) fica como está e é barrado.
 */
function separate(text: string, glued: string): string {
  const spaced = glued.replace('.', '. ');
  // `GLUED_RE` só deixa passar letras, números, `-` e um ponto.
  const loose = new RegExp(
    `(?<![\\p{L}\\p{N}@._/\\\\:\\-])${glued.replace('.', '\\.')}` +
      `(?![\\p{L}\\p{N}@_/\\\\\\-]|\\.[\\p{L}\\p{N}]|:\\d|[?#][\\p{L}\\p{N}=&/])`,
    'gu'
  );
  return text.replace(loose, () => spaced);
}

function disallowed(reply: string, trusted: readonly string[]): string[] {
  return findDisallowedLinks(reply, trusted).filter(
    (link) => !FILE_NAME_RE.test(link)
  );
}

/**
 * A resposta pronta para entregar (com os espaços que faltavam), ou `null`
 * quando sobra um link que não veio do prompt nem da própria pessoa.
 */
export function guardAssistantLinks(
  reply: string,
  trusted: { systemPrompt: string; userMessages: readonly string[] }
): string | null {
  const sources = [trusted.systemPrompt, ...trusted.userMessages];
  let text = reply;
  for (const link of disallowed(text, sources)) {
    if (GLUED_RE.test(link)) text = separate(text, link);
  }
  return disallowed(text, sources).length === 0 ? text : null;
}
