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
 * A forma de `GLUED_RE` solta no texto. Pedaço de um endereço maior (caminho,
 * porta, mais um ponto) ou de um e-mail (`@`, `ana.Silva+crm@…`) não vale:
 * fica como está e é barrado.
 */
const LOOSE_GLUED_RE =
  /(?<![\p{L}\p{N}@._/\\:\-])[\p{L}\p{N}\-]+\.\p{Lu}\p{Ll}+(?![\p{L}\p{N}@_/\\\-+%]|\.[\p{L}\p{N}_+%\-]|:\d|[?#][\p{L}\p{N}=&/])/gu;

/** Põe o espaço nas ocorrências soltas de `glued`, numa passada só. */
function separate(text: string, glued: ReadonlySet<string>): string {
  return text.replace(LOOSE_GLUED_RE, (m) =>
    glued.has(m) ? m.replace('.', '. ') : m
  );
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
  const glued = disallowed(reply, sources).filter((l) => GLUED_RE.test(l));
  const text = separate(reply, new Set(glued));
  return disallowed(text, sources).length === 0 ? text : null;
}
