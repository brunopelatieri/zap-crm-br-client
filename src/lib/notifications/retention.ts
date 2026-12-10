// ============================================================
// Retenção da outbox `system_notifications` (SPEC 063; SPEC 091 S-4).
//
// Fase 11 do `/api/automations/cron` (mesmo pinger das demais, sem
// agendador novo; `pg_cron` nunca no `vn`, e o job de
// `supabase/setup/cron-jobs.sql` fica só para quem usa `pg_cron`). Chama
// `purge_system_notifications` (070, só service role), que apaga só as
// linhas JÁ entregues ou desistidas (nenhum canal `pending`) com mais de
// `SYSTEM_NOTIFICATIONS_RETENTION_DAYS` dias.
//
// Por que importa: o payload de `assistant.escalated` leva o e-mail de quem
// pediu suporte (SPEC 091 A-10). Sem a purga ele ficaria na outbox para
// sempre, mesmo depois de o usuário apagar a conversa.
//
// No máximo uma vez por hora por processo. Nunca lança.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

export const SYSTEM_NOTIFICATIONS_PURGE_RPC = 'purge_system_notifications';
/** Mesmo prazo do job documentado em `supabase/setup/cron-jobs.sql`. */
export const SYSTEM_NOTIFICATIONS_RETENTION_DAYS = 90;
const MIN_INTERVAL_MS = 60 * 60 * 1000;

let lastRunAt = 0;

/** Só para testes. */
export function resetSystemNotificationsRetentionThrottle(): void {
  lastRunAt = 0;
}

export interface SystemNotificationsSweepResult {
  ran: boolean;
  deleted: number;
}

export async function sweepSystemNotificationsRetention(
  db: Pick<SupabaseClient, 'rpc'>,
  now: Date,
  opts: { force?: boolean } = {}
): Promise<SystemNotificationsSweepResult> {
  if (!opts.force && now.getTime() - lastRunAt < MIN_INTERVAL_MS) {
    return { ran: false, deleted: 0 };
  }
  lastRunAt = now.getTime();

  try {
    const { data, error } = await db.rpc(SYSTEM_NOTIFICATIONS_PURGE_RPC, {
      p_keep_days: SYSTEM_NOTIFICATIONS_RETENTION_DAYS,
    });
    if (error) {
      // 42883 / PGRST202: a 070 não está aplicada neste banco.
      if (error.code !== '42883' && error.code !== 'PGRST202') {
        console.error(
          '[notifications] outbox retention failed:',
          error.code,
          error.message
        );
      }
      return { ran: true, deleted: 0 };
    }
    const deleted =
      typeof data === 'number' && Number.isFinite(data) ? data : 0;
    return { ran: true, deleted };
  } catch (err) {
    console.error(
      '[notifications] outbox retention threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { ran: true, deleted: 0 };
  }
}
