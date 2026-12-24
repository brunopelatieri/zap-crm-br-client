// ============================================================
// Mascaramento do assistente da plataforma (SPEC 091 F0 §3.3).
//
// Todo texto que vai ao provedor de IA ou é gravado passa por aqui: a
// pergunta, o histórico, o resultado de cada ferramenta de diagnóstico, a
// resposta do modelo, o título do fio e o resumo da escalada. Reaproveita o
// mascarador da SPEC 089 F7 (`maskPersonalData`: e-mail, telefone, CPF,
// CNPJ, RG, cartão, CEP, endereço, placa, link wa.me, "meu nome é") com o
// nome do próprio usuário como nome conhecido.
//
// Duas coisas o assistente precisa ler e a regra de "8 ou mais dígitos" é
// larga demais para elas: a data ISO que os diagnósticos devolvem e o código
// de erro da Meta seguido de uma quantidade ("131049 (38 casos)"). Só essas
// duas formas escapam, e só das regras de cartão e telefone.
//
// Limite conhecido (aviso de privacidade do widget): nome de terceiro
// digitado em texto livre não é reconhecível. Puro: sem banco, sem rede.
// ============================================================

import {
  maskAndLimit,
  maskPersonalData,
  type MaskOptions,
} from '@/lib/ai/tuning/mask';

export interface AssistantMaskOptions {
  /** Nome do usuário da sessão (`profiles.full_name`), mascarado onde aparecer. */
  userName?: string | null;
}

/**
 * `AAAA-MM-DD`, com hora opcional, mês e dia válidos. Não vale quando é o
 * meio de um número maior (dígito e separador antes, dígito depois) nem
 * depois de um DDD: "(11) 2012-10-15", "11 - 2012-10-15" são telefone. O dia
 * de outra data ("2026-12-22 - 2026-12-23") e a hora não são DDD.
 */
const ISO_DATE_RE =
  /(?<![\d+]|\d[ ().\xa0-]|\d\)[ .\xa0-]{1,3}|(?<![\d:/]|\d{4}-\d{2}-)\d{2,4}[ \xa0-]{2,3})(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?)?(?!\d|-\d)/g;

/** Códigos de erro da Meta: 130xxx a 133xxx, 135000 e 80007. */
const META_CODE = '(?:13[0-3]\\d{3}|135000|80007)';

/**
 * O código anunciado: "erro 131049", "código da Meta: 131049". 132 e 133
 * também são o DDD 13 colado num telefone fixo: com quatro dígitos soltos
 * depois ("erro 133219 4567") é telefone.
 */
const NAMED_CODE_RE = new RegExp(
  '(?<=(?<!\\p{L})(?:c[óo]digos?|erros?|errors?|codes?)' +
    '(?:[ \\t]+(?:da[ \\t]+Meta|Meta|n[º°o]\\.?))?[ \\t]*(?:[:#(]{1,3}[ \\t]*)?)' +
    META_CODE +
    '(?!\\d|-\\d|(?<=13[23]\\d{3})[ .\\xa0-]{1,3}\\d{4}(?!\\d|-\\d\\d))',
  'giu'
);

/**
 * O código seguido da quantidade entre parênteses: "131049 (38 casos)". O
 * parêntese tem de fechar ou virar palavra, e antes do código não pode haver
 * o começo de um número ("55 133219 (…").
 */
const COUNTED_CODE_RE = new RegExp(
  '(?<![\\d+]|\\d{2}[ ().\\xa0-]{1,3})' +
    META_CODE +
    '(?=[ \\t]*\\((?:\\d{1,3}\\.\\d{3}|\\d{1,4})(?:[ \\t]+\\p{L}|\\)(?![ ().\\xa0-]*\\d)))',
  'gu'
);

function maskOptions(opts: AssistantMaskOptions): MaskOptions {
  const name = opts.userName?.trim();
  return {
    knownNames: name ? [name] : [],
    keep: [ISO_DATE_RE, NAMED_CODE_RE, COUNTED_CODE_RE],
  };
}

/** Texto livre mascarado (sem corte). Entrada que não é string vira ''. */
export function maskAssistantText(
  text: string,
  opts: AssistantMaskOptions = {}
): string {
  if (typeof text !== 'string') return '';
  return maskPersonalData(text, maskOptions(opts));
}

/** Mascara, apara e corta em `max` caracteres (borda de palavra quando dá). */
export function maskAssistantLimited(
  text: string,
  max: number,
  opts: AssistantMaskOptions = {}
): string {
  return maskAndLimit(text, max, maskOptions(opts));
}

/** Profundidade máxima percorrida num resultado de ferramenta. */
const MAX_DEPTH = 6;

/**
 * Cópia de `value` com TODA string mascarada (chaves preservadas: são
 * nomes de campo fixos do código, não dado). Números, booleanos e null
 * passam; qualquer outro tipo vira null. Além de `MAX_DEPTH`, o ramo vira
 * null (os diagnósticos são rasos; isto é só um freio).
 */
export function maskToolResult(
  value: unknown,
  opts: AssistantMaskOptions = {},
  depth = 0
): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return maskAssistantText(value, opts);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) {
    return value.map((v) => maskToolResult(v, opts, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = maskToolResult(v, opts, depth + 1);
    }
    return out;
  }
  return null;
}

/** Título do fio: a primeira pergunta, mascarada, numa linha, ≤ 80 caracteres. */
export const THREAD_TITLE_MAX = 80;

export function buildThreadTitle(
  firstQuestion: string,
  opts: AssistantMaskOptions = {}
): string {
  const oneLine = String(firstQuestion ?? '').replace(/\s+/g, ' ');
  return maskAssistantLimited(oneLine, THREAD_TITLE_MAX, opts);
}
