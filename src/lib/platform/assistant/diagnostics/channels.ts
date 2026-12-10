import { maskAssistantLimited } from '../mask';
import {
  FREE_TEXT_MAX,
  minutesBetween,
  type DiagnosticContext,
  type DiagnosticResult,
} from './types';

interface ChannelRow {
  type: string | null;
  status: string | null;
  status_detail: string | null;
  is_default: boolean | null;
  connected_at: string | null;
  last_seen_at: string | null;
}

/**
 * get_channels_status: tipo, estado, padrão, minutos desde o último sinal e
 * o detalhe do estado (mascarado, ≤ 120 caracteres — a única exceção de
 * texto livre, decisão 7 do controle). Nunca o telefone (`identifier`) nem
 * o nome do canal; os canais saem numerados.
 */
export async function getChannelsStatus(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const { data, error } = await ctx.db
    .from('channels')
    .select(
      'type, status, status_detail, is_default, connected_at, last_seen_at'
    )
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) throw error;
  const rows = (data ?? []) as ChannelRow[];
  return {
    total: rows.length,
    channels: rows.map((r, i) => ({
      channel: i + 1,
      type: r.type,
      status: r.status,
      is_default: r.is_default === true,
      connected: r.connected_at !== null,
      minutes_since_last_seen: minutesBetween(r.last_seen_at, ctx.now),
      status_detail: r.status_detail
        ? maskAssistantLimited(r.status_detail, FREE_TEXT_MAX)
        : null,
    })),
  };
}
