/**
 * Quando o aviso de privacidade do widget abre sozinho (SPEC 093 F7).
 *
 * O navegador guarda quais assuntos a pessoa já leu. Ligar um recurso que
 * trata um dado novo (voto, contexto da tela) reabre o aviso uma vez;
 * desligar não reabre. O texto está em `Assistant.privacyNotice*` e ainda
 * depende de revisão jurídica (PD-3).
 */

export interface PrivacyTopics {
  feedback: boolean;
  screen: boolean;
}

/**
 * `v2`: o texto base passou a falar da cópia de respostas revisadas. Quem
 * dispensou o aviso antigo vê o novo uma vez.
 */
export const PRIVACY_SEEN_KEY = 'zap-assistant-privacy-seen-v2';

/** Uma letra por assunto: base, voto, tela. */
function topicsOf({ feedback, screen }: PrivacyTopics): string[] {
  return ['b', ...(feedback ? ['f'] : []), ...(screen ? ['s'] : [])];
}

export function privacyIsUnseen(
  stored: string | null,
  topics: PrivacyTopics
): boolean {
  return topicsOf(topics).some((topic) => !stored?.includes(topic));
}

/** O que gravar ao dispensar: o que já tinha sido lido mais o de agora. */
export function privacySeenValue(
  stored: string | null,
  topics: PrivacyTopics
): string {
  return [...new Set([...(stored ?? ''), ...topicsOf(topics)])].join('');
}
