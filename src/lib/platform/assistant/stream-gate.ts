// ============================================================
// Comporta de saída do Assistente (SPEC 093 E-5, §5.2).
//
// O modelo escreve em fragmentos; o navegador só recebe LINHAS COMPLETAS que
// já passaram pelas mesmas travas da resposta inteira. O texto cru nunca sai.
//
// A cada quebra de linha, a comporta calcula o texto final de TUDO que já
// chegou (`finalize`: sinal de encaminhamento, marcador de ação, trava de
// links, máscara) e solta só o que é novo. É a mesma função que o turno usa
// na resposta inteira: a soma do que saiu é, por construção, o começo do
// texto gravado. Mascarar cada linha sozinha não daria isso: "Rua das Flores,"
// numa linha e "123" na outra só viram endereço juntas.
//
// O COMEÇO fica segurado até somar `minFirstChars` (§5.12): a frase que o
// modelo escreve antes de pedir uma ferramenta é curta, e sem chegar à tela
// não precisa ser retirada. Resposta menor que isso sai inteira no `finish`.
//
// A liberação para (e não volta no passo) quando:
//   * `finalize` devolve null: sinal de encaminhamento ou link proibido, o
//     turno já é "não coberto";
//   * uma linha nova muda o que já saiu.
// Nos dois casos o evento `done` traz o texto certo e o cliente troca.
//
// Puro: sem banco, sem rede, sem relógio.
// ============================================================

import { HANDOFF_SENTINEL } from '@/lib/ai/defaults';
import { extractLinks } from '@/lib/ai/output-guard';

import { guardAssistantLinks } from './link-guard';
import { maskAssistantText, type AssistantMaskOptions } from './mask';

/** Marcador de ação (§5.6): `[[ACTION:nome:argumento]]`, numa linha só. */
const ACTION_MARKER_RE = /\[\[ACTION:[^\]\n]*\]\]/g;

export function stripActionMarkers(text: string): string {
  return text.replace(ACTION_MARKER_RE, '');
}

/**
 * Do texto cru do modelo ao texto que pode sair, ou `null` quando ele não
 * pode. Vale para a resposta inteira e para qualquer começo dela.
 */
export function assistantFinalizer(
  trusted: { systemPrompt: string; userMessages: readonly string[] },
  mask: AssistantMaskOptions
): (raw: string) => string | null {
  // A trava só usa os LINKS do texto confiável. A comporta a chama a cada
  // linha: extraí-los uma vez evita reler o prompt inteiro em todas.
  const links = {
    systemPrompt: extractLinks(trusted.systemPrompt).join('\n'),
    userMessages: trusted.userMessages.map((m) => extractLinks(m).join('\n')),
  };
  return (raw) => {
    if (raw.includes(HANDOFF_SENTINEL)) return null;
    const text = guardAssistantLinks(stripActionMarkers(raw).trim(), links);
    return text === null ? null : maskAssistantText(text, mask);
  };
}

export interface StreamGate {
  /** Fragmento cru do modelo. */
  push(fragment: string): void;
  /** O passo pediu ferramenta: o texto dele não era a resposta. */
  discardStep(): void;
  /**
   * Fecha com o texto que vai ser gravado, ou `null` quando o turno não foi
   * coberto (nada mais sai). Solta o que falta e diz se algum texto que a
   * pessoa viu no turno sumiu ou foi trocado (inclui o de um passo com
   * ferramenta): é a taxa que decide se a chave `streaming` pode ligar.
   */
  finish(final: string | null): { replaced: boolean };
}

export function createStreamGate(opts: {
  finalize: (raw: string) => string | null;
  onText: (delta: string) => void;
  onReset: () => void;
  /** Nada sai antes de o texto conferido ter este tamanho (ou o fim). */
  minFirstChars: number;
}): StreamGate {
  let raw = '';
  // O que já saiu. O que está segurado não precisa ser guardado: a próxima
  // conferência recalcula o texto inteiro.
  let released = '';
  let blocked = false;
  let withdrawn = false;

  const release = (text: string | null, last = false) => {
    if (text === null || !text.startsWith(released)) {
      blocked = true;
      return;
    }
    if (!last && released === '' && text.length < opts.minFirstChars) return;
    const delta = text.slice(released.length);
    if (!delta) return;
    released = text;
    opts.onText(delta);
  };

  return {
    push(fragment) {
      raw += fragment;
      if (blocked || !fragment.includes('\n')) return;
      // Até a última quebra; a linha em andamento espera. Os espaços do fim
      // saem com a linha seguinte (a resposta gravada também é aparada).
      release(opts.finalize(raw.slice(0, raw.lastIndexOf('\n'))));
    },
    discardStep() {
      const shown = released !== '';
      raw = '';
      released = '';
      blocked = false;
      if (shown) {
        withdrawn = true;
        opts.onReset();
      }
    },
    finish(final) {
      if (!blocked && final !== null) release(final, true);
      return {
        replaced:
          withdrawn || (released !== '' && !(final ?? '').startsWith(released)),
      };
    },
  };
}
