// ============================================================
// PUT /api/assistant/messages/{id}/feedback  (owner/admin, sessão)
//
// Body: { rating: 'up' | 'down' | null, reason?: 'wrong' | 'incomplete' |
//         'not_understood' | 'outdated' | 'other', comment?: string (≤ 500) }
// `reason` e `comment` só com `down`; `null` retira a nota (SPEC 093 §5.3).
//
// 200 { rating } · 400 corpo inválido · 429 limite · 500
// 404 uniforme: mensagem que não é do assistente, fio de outro usuário ou
// conta, assistente desligado, plano sem o recurso, papel baixo ou chave
// `feedback` desligada. A resposta nunca diz qual.
// ============================================================

import { NextResponse } from 'next/server';

import { getPlatformAssistantStatus } from '@/lib/platform/assistant/config';
import {
  FEEDBACK_RATE_LIMIT,
  parseFeedbackBody,
  setFeedback,
} from '@/lib/platform/assistant/feedback';
import {
  assistantErrorResponse,
  assistantNotFound,
} from '@/lib/platform/assistant/http';
import { resolveAssistantInPlan } from '@/lib/platform/assistant/session';
import { isUuid } from '@/lib/platform/assistant/thread-store';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** Falha ao ler as chaves = desligada (A-18: fecha). */
async function feedbackEnabled(): Promise<boolean> {
  try {
    return (await getPlatformAssistantStatus()).features.feedback;
  } catch {
    return false;
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await resolveAssistantInPlan();
    if (!(await feedbackEnabled())) return assistantNotFound();

    const rl = checkRateLimit(
      `platform-assistant-feedback:${ctx.userId}`,
      FEEDBACK_RATE_LIMIT
    );
    if (!rl.success) return rateLimitResponse(rl);

    const { id } = await params;
    if (!isUuid(id)) return assistantNotFound();

    const body = parseFeedbackBody(await request.json().catch(() => null));
    if (!body.ok) {
      return NextResponse.json({ error: body.error }, { status: 400 });
    }

    const result = await setFeedback(
      supabaseAdmin(),
      { accountId: ctx.accountId, userId: ctx.userId },
      id,
      body.value,
      { userName: ctx.userName }
    );
    if (result.outcome === 'not_found') return assistantNotFound();
    if (result.outcome !== 'ok') {
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
    }
    return NextResponse.json({ rating: result.rating });
  } catch (err) {
    return assistantErrorResponse(err);
  }
}
