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
// Com Markdown na tela (SPEC 093 §5.5) a busca é feita sobre o texto como o
// navegador o lê: a marcação em volta de um link permitido não faz parte dele,
// e escape ou entidade HTML não esconde um proibido.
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

/** Entidades que montam um endereço, além das numéricas. */
const URL_ENTITIES: Record<string, string> = {
  period: '.',
  colon: ':',
  sol: '/',
  commat: '@',
  tab: '',
  newline: '',
};

const CITATION_END_RE = /\[\d{1,2}\]$/;
const CLOSERS = '*.,;:!?)]"\'”’»';

/**
 * Separa da palavra o que só a fecha: o negrito e as citações coladas em
 * "**https://a**[1]." não são do endereço. Em "https://a**?e=dado" nada sai,
 * porque o que vem depois não é fecho.
 */
function splitTail(word: string): string {
  let end = word.length;
  for (;;) {
    const mark = CITATION_END_RE.exec(word.slice(Math.max(0, end - 4), end));
    if (mark) end -= mark[0].length;
    else if (end > 0 && CLOSERS.includes(word[end - 1])) end--;
    else break;
  }
  const tail = word.slice(end);
  return /[*[]/.test(tail) ? `${word.slice(0, end)} ${tail}` : word;
}

/** O texto como o Markdown o lê, só para achar links (nunca é entregue). */
function asRendered(text: string): string {
  return (
    text
      .replace(
        /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{3,7}));/gi,
        (m, d, h, n) => {
          if (n) return URL_ENTITIES[(n as string).toLowerCase()] ?? m;
          const code = d ? Number(d) : parseInt(h as string, 16);
          return code <= 0x10ffff ? String.fromCodePoint(code) : m;
        }
      )
      .replace(/\\(?=[!-/:-@[-`{-~])/g, '')
      // "[https://a](https://a)" são dois links; "**https://a**" é um.
      .replace(/\]\(/g, '] (')
      .replace(/\S+/g, splitTail)
  );
}

/** Põe o espaço nas ocorrências soltas de `glued`, numa passada só. */
function separate(text: string, glued: ReadonlySet<string>): string {
  return text.replace(LOOSE_GLUED_RE, (m) =>
    glued.has(m) ? m.replace('.', '. ') : m
  );
}

function disallowed(reply: string, trusted: readonly string[]): string[] {
  return findDisallowedLinks(asRendered(reply), trusted).filter(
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
