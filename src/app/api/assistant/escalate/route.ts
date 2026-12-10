// ============================================================
// POST /api/assistant/escalate  (owner/admin, sessão, dono do fio)
//
// Body: { thread_id: uuid }
// O botão "Falar com o suporte" (SPEC 091 A-10). Uma escalada aberta por
// fio: o segundo clique devolve a mesma (`created: false`) e não reenvia
// e-mail. Limite em memória de 5 por hora por usuário.
//
// 200 { escalationId, created } · 400 · 404 (A-18 ou fio alheio) · 429 · 500
// ============================================================

import { getLocale } from 'next-intl/server';
import { NextResponse } from 'next/server';

import { DEFAULT_LOCALE, isAppLocale } from '@/lib/i18n/locales';
import {
  ESCALATE_RATE_LIMIT,
  escalateThread,
} from '@/lib/platform/assistant/escalate';
import {
  assistantErrorResponse,
  assistantNotFound,
} from '@/lib/platform/assistant/http';
import { resolveAssistantInPlan } from '@/lib/platform/assistant/session';
import { isUuid } from '@/lib/platform/assistant/thread-store';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  try {
    const ctx = await resolveAssistantInPlan();
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const threadId = body?.thread_id;
    if (!isUuid(threadId)) {
      return NextResponse.json(
        { error: 'thread_id must be a UUID' },
        { status: 400 }
      );
    }

    const rl = checkRateLimit(
      `platform-assistant-escalate:${ctx.userId}`,
      ESCALATE_RATE_LIMIT
    );
    if (!rl.success) return rateLimitResponse(rl);

    const rawLocale = await getLocale();
    const locale = isAppLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;

    const result = await escalateThread(supabaseAdmin(), {
      requester: {
        accountId: ctx.accountId,
        userId: ctx.userId,
        account: ctx.account,
        userName: ctx.userName,
        userEmail: ctx.userEmail,
      },
      threadId,
      source: 'user',
      locale,
    });
    if (result.outcome === 'not_found') return assistantNotFound();
    if (result.outcome !== 'ok') {
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
    return NextResponse.json({
      escalationId: result.escalationId,
      created: result.created,
    });
  } catch (err) {
    return assistantErrorResponse(err);
  }
}
