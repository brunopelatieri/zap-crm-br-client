// ============================================================
// GET /api/assistant/threads  (owner/admin, sessão)
//
// 200 { threads: [{ id, title, status, lastMessageAt, createdAt }] } — só
// os fios do PRÓPRIO usuário nesta conta (até 20, mais recentes primeiro).
// 404 uniforme quando o assistente não existe para quem pergunta (A-18).
// ============================================================

import { NextResponse } from 'next/server';

import { assistantErrorResponse } from '@/lib/platform/assistant/http';
import { resolveAssistantInPlan } from '@/lib/platform/assistant/session';
import { listThreads } from '@/lib/platform/assistant/thread-store';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function GET() {
  try {
    const ctx = await resolveAssistantInPlan();
    const threads = await listThreads(supabaseAdmin(), {
      accountId: ctx.accountId,
      userId: ctx.userId,
    });
    return NextResponse.json({ threads });
  } catch (err) {
    return assistantErrorResponse(err);
  }
}
