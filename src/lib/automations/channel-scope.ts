/**
 * Escopo de canal das automações de mensagem — a regra do motor
 * (`runAutomationsForTrigger`, SPEC 065 D-4) reaproveitada por quem
 * precisa saber QUAIS automações responderiam a uma mensagem. Hoje, o
 * portão do auto-reply da IA (SPEC 092 D-5): a IA só se cala quando uma
 * automação que de fato rodaria nesta mensagem existe — a sem canal ou a
 * deste canal; a restrita a OUTRO número não conta.
 *
 * Mesma regra de formato do motor: o id entra numa expressão `.or()` do
 * PostgREST montada por STRING, então só passa o que não consegue
 * reescrevê-la (vírgula, ponto, parêntese e aspas são a sintaxe do filtro).
 */
const SAFE_FILTER_ID = /^[A-Za-z0-9_-]+$/;

/**
 * Expressão para `.or()` que seleciona as automações sem canal e as do
 * canal informado. `null` quando o canal é desconhecido ou o id não tem o
 * formato seguro — o chamador então fica por conta (o lado conservador).
 */
export function automationChannelFilter(
  channelId: string | null | undefined
): string | null {
  if (!channelId || !SAFE_FILTER_ID.test(channelId)) return null;
  return `channel_id.is.null,channel_id.eq.${channelId}`;
}
