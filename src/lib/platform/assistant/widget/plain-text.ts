// ============================================================
// "Copiar" copia texto simples (SPEC 093 §5.5). Cobre o subconjunto de
// Markdown que a tela mostra (negrito, itálico, listas, código, link) e o
// que ela descarta (título, citação, imagem), para nada de marcação ir à
// área de transferência. Listas ficam: "- item" e "1. item" já são texto.
//
// Puro.
// ============================================================

/** Blocos e trechos de código saem como estão, sem as crases. */
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;

function unfence(code: string): string {
  if (!code.startsWith('```')) return code.slice(1, -1);
  return code.replace(/^```[^\n]*\n?/, '').replace(/\n?```$/, '');
}

function stripInline(text: string): string {
  return (
    text
      // Imagem: descartada, como na tela.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      // Link: "texto (endereço)"; só o endereço quando são iguais. O que a
      // tela não mostra como link (não é `http(s)`) fica só com o texto.
      .replace(
        /\[((?:\\.|[^\]\\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g,
        (_m, label: string, url: string) => {
          if (!/^https?:\/\//i.test(url)) return label;
          return label === url ? url : `${label} (${url})`;
        }
      )
      .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/g, '$1')
      // HTML cru: descartado, como na tela.
      .replace(/<!--[\s\S]*?-->|<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/gi, '')
      // Item de lista que ficou vazio (só tinha imagem ou HTML).
      .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]*(?:\n|$)/gm, '')
      .replace(/^ {0,3}#{1,6}[ \t]+/gm, '')
      .replace(/^ {0,3}>[ \t]?/gm, '')
      .replace(/^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,})$/gm, '')
      .replace(/^([ \t]*)[*+][ \t]+/gm, '$1- ')
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '$1')
      .replace(/(?<![\w\\])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1')
      .replace(/(?<![*\\])\*(?=[^\s*])([^*\n]*[^\s*\\])\*(?!\*)/g, '$1')
      // `_` no meio de palavra (nome_de_variavel) não é itálico.
      .replace(/(?<![\w\\])_(?=[^\s_])([^_\n]*[^\s_\\])_(?!\w)/g, '$1')
      .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
  );
}

export function markdownToPlainText(markdown: string): string {
  return markdown
    .split(CODE)
    .map((part, i) => (i % 2 === 1 ? unfence(part) : stripInline(part)))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
