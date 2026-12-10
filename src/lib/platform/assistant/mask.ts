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
// Limite conhecido (aviso de privacidade do widget): nome de terceiro
// digitado em texto livre não é reconhecível. Puro: sem banco, sem rede.
// ============================================================

import { maskAndLimit, maskPersonalData } from '@/lib/ai/tuning/mask';

export interface AssistantMaskOptions {
  /** Nome do usuário da sessão (`profiles.full_name`), mascarado onde aparecer. */
  userName?: string | null;
}

function knownNames(opts: AssistantMaskOptions): string[] {
  const name = opts.userName?.trim();
  return name ? [name] : [];
}

/** Texto livre mascarado (sem corte). Entrada que não é string vira ''. */
export function maskAssistantText(
  text: string,
  opts: AssistantMaskOptions = {}
): string {
  if (typeof text !== 'string') return '';
  return maskPersonalData(text, { knownNames: knownNames(opts) });
}

/** Mascara, apara e corta em `max` caracteres (borda de palavra quando dá). */
export function maskAssistantLimited(
  text: string,
  max: number,
  opts: AssistantMaskOptions = {}
): string {
  return maskAndLimit(text, max, { knownNames: knownNames(opts) });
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
