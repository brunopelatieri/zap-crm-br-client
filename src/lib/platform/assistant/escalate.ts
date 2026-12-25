// ============================================================
// Escalada ao suporte (SPEC 091 A-10).
//
// Duas portas, a mesma função: o botão "Falar com o suporte" do widget
// (`source: 'user'`) e o turno que a base não cobriu (`source:
// 'assistant'`). O resumo é DETERMINÍSTICO (sem segunda chamada ao modelo,
// como `ai/handoff.ts`), montado das mensagens já mascaradas do fio e
// mascarado de novo. A RPC `escalate_platform_assistant_thread` (117)
// confere o dono do fio, mantém UMA escalada aberta por fio e devolve
// `created` — só uma escalada NOVA emite `assistant.escalated` (o segundo
// clique não reenvia e-mail).
//
// E-mails (solicitante e titular) são os do LOGIN confirmado, nunca
// `profiles.email` (S-3); sem confirmação, vai só o `requesterUserId`.
// O e-mail do solicitante vai no evento (decisão 5 do controle), nunca no
// resumo e nunca ao provedor de IA. O resumo não vai no evento (regra do
// e-mail do sistema: nada de conversa no corpo); fica na tabela, para o
// console.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { verifiedEmailOf } from '@/lib/auth/verified-email';
import { emitSystemEvent } from '@/lib/notifications/emit';
import { supabaseAdmin } from '@/lib/supabase/admin';
import type { EmitSystemEventInput } from '@/lib/notifications/types';

import { maskAssistantLimited } from './mask';
import { plainAssistantText } from './output-format';
import { isUuid, listMessages, type ThreadMessage } from './thread-store';

export const ESCALATE_RPC = 'escalate_platform_assistant_thread';
/** Teto do resumo (a coluna aceita 4.000). */
export const ESCALATION_SUMMARY_MAX = 2000;
/** Trocas recentes que entram no resumo, além da primeira pergunta. */
const RECENT_MESSAGES = 4;
const QUOTE_MAX = 400;

/** Botão "Falar com o suporte": por usuário, em memória (por instância). */
export const ESCALATE_RATE_LIMIT = Object.freeze({
  limit: 5,
  windowMs: 60 * 60 * 1000,
});

export type EscalationSource = 'user' | 'assistant';

export interface EscalationRequester {
  accountId: string;
  userId: string;
  account: { id: string; name: string };
  userName: string | null;
  userEmail: string | null;
}

export type EscalateResult =
  | { outcome: 'ok'; escalationId: string; created: boolean }
  | { outcome: 'not_found' | 'error' };

type Db = Pick<SupabaseClient, 'from' | 'rpc'>;

function oneLine(text: string, max: number): string {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Resumo da conversa para o suporte: a primeira pergunta, as últimas trocas
 * e as ferramentas usadas. Mascarado (nome do usuário incluído) e ≤ 2.000.
 */
export function buildEscalationSummary(args: {
  messages: Pick<ThreadMessage, 'role' | 'content'>[];
  source: EscalationSource;
  userName?: string | null;
}): string {
  const { messages, source } = args;
  const lines: string[] = [
    source === 'assistant'
      ? 'The assistant could not answer from the product guides.'
      : 'The user asked to talk to support.',
  ];
  const firstQuestion = messages.find((m) => m.role === 'user');
  if (firstQuestion) {
    lines.push(`First question: ${oneLine(firstQuestion.content, QUOTE_MAX)}`);
  }
  const recent = messages.slice(-RECENT_MESSAGES);
  if (recent.length > 0) {
    lines.push('Recent messages:');
    for (const m of recent) {
      lines.push(
        m.role === 'user'
          ? `User: ${oneLine(m.content, QUOTE_MAX)}`
          : `Assistant: ${oneLine(plainAssistantText(m.content), QUOTE_MAX)}`
      );
    }
  }
  return maskAssistantLimited(lines.join('\n'), ESCALATION_SUMMARY_MAX, {
    userName: args.userName,
  });
}

/**
 * E-mail CONFIRMADO de um login (`auth.users`), pelo service role. Nunca
 * `profiles.email`, que o próprio usuário reescreve (SPEC 091 S-3).
 */
export async function verifiedAuthEmail(
  userId: string
): Promise<string | null> {
  try {
    const { data, error } =
      await supabaseAdmin().auth.admin.getUserById(userId);
    if (error || !data?.user) return null;
    return verifiedEmailOf(data.user);
  } catch {
    return null;
  }
}

async function ownerEmailOf(
  db: Db,
  accountId: string,
  authEmail: (userId: string) => Promise<string | null>
): Promise<string | null> {
  try {
    const { data: acc } = await db
      .from('accounts')
      .select('owner_user_id')
      .eq('id', accountId)
      .maybeSingle();
    const ownerId = (acc as { owner_user_id?: unknown } | null)?.owner_user_id;
    if (typeof ownerId !== 'string') return null;
    return await authEmail(ownerId);
  } catch {
    return null;
  }
}

export interface EscalateDeps {
  emit?: (input: EmitSystemEventInput) => Promise<void> | void;
  /** E-mail confirmado de um login; padrão `verifiedAuthEmail` (service role). */
  authEmail?: (userId: string) => Promise<string | null>;
}

/**
 * Abre (ou devolve a aberta) a escalada do fio do solicitante. `db` é o
 * service role (tabelas sem policy); conta e usuário vêm da sessão. Nunca
 * lança.
 */
export async function escalateThread(
  db: Db,
  args: {
    requester: EscalationRequester;
    threadId: string;
    source: EscalationSource;
    locale: string;
  },
  deps: EscalateDeps = {}
): Promise<EscalateResult> {
  const { requester, threadId, source } = args;
  if (!isUuid(threadId)) return { outcome: 'not_found' };
  try {
    const owner = { accountId: requester.accountId, userId: requester.userId };
    const messages = await listMessages(db, owner, threadId);
    const summary = buildEscalationSummary({
      messages,
      source,
      userName: requester.userName,
    });
    const { data, error } = await db.rpc(ESCALATE_RPC, {
      p_account_id: requester.accountId,
      p_user_id: requester.userId,
      p_thread_id: threadId,
      p_summary: summary || 'The user asked to talk to support.',
      p_source: source,
      p_locale: args.locale,
    });
    if (error) {
      console.error(
        '[platform assistant] escalate failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return { outcome: 'error' };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<
      string,
      unknown
    > | null;
    if (row?.outcome === 'thread_not_found') return { outcome: 'not_found' };
    if (row?.outcome !== 'ok' || !isUuid(row.escalation_id)) {
      return { outcome: 'error' };
    }
    const escalationId = row.escalation_id;
    const created = row.created === true;

    if (created) {
      const emit =
        deps.emit ?? ((i: EmitSystemEventInput) => emitSystemEvent(i));
      await emit({
        type: 'assistant.escalated',
        accountId: requester.accountId,
        account: {
          id: requester.account.id,
          name: requester.account.name,
          ownerEmail: await ownerEmailOf(
            db,
            requester.accountId,
            deps.authEmail ?? verifiedAuthEmail
          ),
        },
        actor: requester.userEmail ? `user:${requester.userEmail}` : null,
        data: {
          escalation: {
            id: escalationId,
            source,
            locale: args.locale,
            threadId,
            requesterUserId: requester.userId,
            requesterEmail: requester.userEmail,
          },
        },
      });
    }
    return { outcome: 'ok', escalationId, created };
  } catch (err) {
    console.error(
      '[platform assistant] escalate threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { outcome: 'error' };
  }
}
