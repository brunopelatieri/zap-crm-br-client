// ============================================================
// Retenção do assistente da plataforma (SPEC 091 F0 §3.1, A-11).
//
// Fase 10 do `/api/automations/cron` (mesmo pinger das demais, sem
// agendador novo; `pg_cron` nunca no `vn`). Chama `purge_platform_assistant`
// (117, só service role): conversas sem mensagem há 90 dias (mensagens em
// cascata), escaladas resolvidas há 90 dias e uso com mais de 13 meses, no
// máximo 1.000 linhas por tabela por passada. No máximo uma vez por hora
// por processo. Nunca lança.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  ASSISTANT_CONTENT_RETENTION_DAYS,
  ASSISTANT_USAGE_RETENTION_MONTHS,
} from './limits';

export const ASSISTANT_PURGE_RPC = 'purge_platform_assistant';
export const ASSISTANT_PURGE_LIMIT = 1000;
const MIN_INTERVAL_MS = 60 * 60 * 1000;

let lastRunAt = 0;

/** Só para testes. */
export function resetAssistantRetentionThrottle(): void {
  lastRunAt = 0;
}

export interface AssistantSweepResult {
  ran: boolean;
  threads: number;
  escalations: number;
  usage: number;
}

function asCount(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export async function sweepPlatformAssistantRetention(
  db: Pick<SupabaseClient, 'rpc'>,
  now: Date,
  opts: { force?: boolean } = {}
): Promise<AssistantSweepResult> {
  const none: AssistantSweepResult = {
    ran: false,
    threads: 0,
    escalations: 0,
    usage: 0,
  };
  if (!opts.force && now.getTime() - lastRunAt < MIN_INTERVAL_MS) return none;
  lastRunAt = now.getTime();

  try {
    const { data, error } = await db.rpc(ASSISTANT_PURGE_RPC, {
      p_content_days: ASSISTANT_CONTENT_RETENTION_DAYS,
      p_usage_months: ASSISTANT_USAGE_RETENTION_MONTHS,
      p_limit: ASSISTANT_PURGE_LIMIT,
    });
    if (error) {
      // 42883 / PGRST202: a 117 ainda não foi aplicada — nada a purgar.
      if (error.code !== '42883' && error.code !== 'PGRST202') {
        console.error(
          '[platform assistant] retention failed:',
          error.code,
          error.message
        );
      }
      return { ...none, ran: true };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<
      string,
      unknown
    > | null;
    return {
      ran: true,
      threads: asCount(row?.threads),
      escalations: asCount(row?.escalations),
      usage: asCount(row?.usage),
    };
  } catch (err) {
    console.error(
      '[platform assistant] retention threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { ...none, ran: true };
  }
}
