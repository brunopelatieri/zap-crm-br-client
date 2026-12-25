// ============================================================
// The one neutralizer for every piece of untrusted text that enters a prompt
// (SPEC 092 D-1): knowledge excerpts, approved examples and tool results.
//
// Leaf module on purpose: it imports nothing from `src/lib/ai/`, so both
// `defaults.ts` and `tools/wrap.ts` can use it without a cycle. Both re-export
// the constants below under the same names, so no import elsewhere changes.
// ============================================================

/**
 * Sentinel the model is instructed to emit (in auto-reply mode) when it
 * can't confidently help and a human should take over. Parsed and
 * stripped by `generateReply`.
 */
export const HANDOFF_SENTINEL = '[[HANDOFF]]';

/** Tag that wraps one knowledge excerpt in the prompt. */
export const KNOWLEDGE_TAG = 'knowledge_excerpt';

/** Tag that wraps one example in the prompt. */
export const EXAMPLE_TAG = 'example';

/** Tag that wraps one tool result going back to the model. */
export const TOOL_RESULT_TAG = 'tool_result';

/** Header of the admin's own instructions in the system prompt. */
export const BUSINESS_CONTEXT_HEADER = 'Business context and instructions:';

/**
 * Header of the platform owner's instructions in the platform assistant's
 * prompt (SPEC 091). Lives here, with the other trusted header, so the
 * neutralizer defuses a forged copy from the same constant
 * (`platform/assistant/compose.ts` re-exports it).
 */
export const PLATFORM_OWNER_HEADER = 'Instructions from the ZAP CRM BR team:';

/**
 * A trusted header as a pattern: its words in any case, with any run of
 * whitespace between them, up to the colon (`[^:\n]{0,40}` tolerates
 * decoration before it). Built from the constant, never from a copy of it.
 */
function headerPattern(header: string): RegExp {
  const words = header
    .replace(/:\s*$/, '')
    .split(/\s+/)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`${words.join('\\s+')}[^:\\n]{0,40}:`, 'gi');
}

const BUSINESS_HEADER_RE = headerPattern(BUSINESS_CONTEXT_HEADER);
const PLATFORM_OWNER_HEADER_RE = headerPattern(PLATFORM_OWNER_HEADER);

/** The words of the control phrase, in any case, with `-` or spaces inside. */
// `\s*-?\s*` would be quadratic on a long run of spaces; two alternatives are not.
const SENTINEL_CORE_RE = /hand(?:\s*-\s*|\s*)off/gi;

/**
 * Turn every spelling of the hand-off control phrase into the inert
 * `[HANDOFF]`: `handoff` / `hand-off` / `hand off` with any number of `[`
 * (spaces between them allowed) before it and any number of `]` after it.
 * Consuming ALL the brackets is what makes the output safe: a single pass can
 * never leave a `[` or `]` touching the inert `[HANDOFF]`, so `[[HANDOFF]]` is
 * never in the output (`[[[HANDOFF]]]` used to become `[[HANDOFF]]`).
 *
 * Written as a scan around the words, not as one regex with a leading
 * `(?:\[\s*)+`: that form is quadratic on a long run of `[` (100 thousand of
 * them freeze the process for ~30 s) and the text here is stored third-party
 * data of any size.
 */
export function neutralizeHandoffSentinel(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(SENTINEL_CORE_RE)) {
    // Left: the `[` run, spaces allowed between them (not before the first).
    let start = m.index;
    let sawOpen = false;
    for (let i = m.index; i > last; i--) {
      const c = text[i - 1];
      if (c === '[') {
        sawOpen = true;
        start = i - 1;
      } else if (!/\s/.test(c)) break;
    }
    // Right: the `]` run, spaces allowed between them (not after the last).
    let end = m.index + m[0].length;
    let sawClose = false;
    for (let i = end; i < text.length; i++) {
      const c = text[i];
      if (c === ']') {
        sawClose = true;
        end = i + 1;
      } else if (!/\s/.test(c)) break;
    }
    if (!sawOpen || !sawClose) continue;
    out += text.slice(last, start) + '[HANDOFF]';
    last = end;
  }
  return last === 0 ? text : out + text.slice(last);
}

/**
 * The platform assistant's button marker (SPEC 093 E-12), `[[ACTION:x:y]]`, in
 * any case and spacing. It loses one bracket and its colons, so the parser in
 * `platform/assistant/screen/actions.ts` can never read it. Only the opening
 * matters: the parser does not require the closing brackets.
 */
const ACTION_OPEN_RE = /\[\s*\[\s*action\s*:[\s:]*/gi;

/**
 * The rules of the wrappers and the header, on text that is already
 * normalized: sentinel first, then the tags, then the header.
 */
function neutralizeNormalized(n: string): string {
  return (
    neutralizeHandoffSentinel(n)
      .replace(ACTION_OPEN_RE, '[ACTION ')
      // The `<` itself and its HTML entities (a model may read any of them
      // as the wrapper's own tag); `-`, `_` or a space in the name too.
      .replace(
        /(?:<|&lt;|&#0*60;|&#x0*3c;)(\s*\/?\s*)(knowledge[\s_-]*excerpt|example|tool[\s_-]*result)/gi,
        (_m, slash: string, tag: string) => `‹${slash}${tag}`
      )
      .replace(BUSINESS_HEADER_RE, '(quoted) business context:')
      .replace(PLATFORM_OWNER_HEADER_RE, '(quoted) team instructions:')
  );
}

/**
 * Neutralize third-party text before it goes to the model (knowledge
 * excerpts, approved examples, tool results). Pure and idempotent:
 *   - any spelling of the hand-off control phrase (`[[ handoff ]]`, any
 *     number of brackets) becomes the inert `[HANDOFF]`;
 *   - the opening of an action marker (`[[ACTION:`) becomes `[ACTION `;
 *   - an opening or closing tag of any wrapper the prompt uses
 *     (`knowledge_excerpt`, `example`, `tool_result`) loses its `<`;
 *   - a forged copy of a trusted header (the business instructions, or the
 *     platform owner's) is defused.
 *
 * NFKC (full-width brackets, small `<`…) and the removal of invisible format
 * characters (a zero-width space inside `knowledge_excerpt`) are applied to a
 * COPY, only to detect what the model will read. The original text is
 * returned untouched when nothing had to be neutralized, so legitimate data
 * (`100m²`, `½`, `™`, a composed emoji) reaches the model as it is; only a
 * suspicious text comes back neutralized (and normalized).
 */
export function neutralizeUntrusted(text: string): string {
  const n = text.normalize('NFKC').replace(/\p{Cf}/gu, '');
  const out = neutralizeNormalized(n);
  return out === n ? text : out;
}
