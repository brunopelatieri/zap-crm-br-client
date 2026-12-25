// ============================================================
// GET    /api/assistant/threads/{id}  (owner/admin, sessão, dono do fio)
//   200 { thread, messages: [{ id, role, content, sources, actions, createdAt,
//   feedback: { rating, reason, comment } | null }] } (texto já mascarado;
//   a nota é a do próprio dono, SPEC 093). Fio de outro usuário ou conta = 404.
//
// DELETE /api/assistant/threads/{id}  (sessão + dono do fio)
//   Gate MÍNIMO (decisão 9 do controle): apagar a própria conversa vale
//   mesmo com o assistente desligado, o plano sem o recurso ou o papel
//   rebaixado — é o direito de eliminação. Conta/usuário bloqueado continua
//   sem acesso (sem sessão utilizável). A escalada já enviada fica (117).
//   200 { deleted: true, escalationKept } · 404 não é do dono.
//   Grava `platform_audit_log` só com ids.
// ============================================================

import { NextResponse } from 'next/server';

import {
  assistantErrorResponse,
  assistantNotFound,
} from '@/lib/platform/assistant/http';
import {
  resolveAssistantInPlan,
  resolveAssistantSession,
} from '@/lib/platform/assistant/session';
import {
  deleteThread,
  getThread,
  isUuid,
  listMessagesWithFeedback,
} from '@/lib/platform/assistant/thread-store';
import { writePlatformAudit } from '@/lib/platform/audit';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  try {
    const ctx = await resolveAssistantInPlan();
    const { id } = await params;
    if (!isUuid(id)) return assistantNotFound();
    const admin = supabaseAdmin();
    const owner = { accountId: ctx.accountId, userId: ctx.userId };
    const thread = await getThread(admin, owner, id);
    if (!thread) return assistantNotFound();
    const messages = await listMessagesWithFeedback(admin, owner, thread.id);
    return NextResponse.json({ thread, messages });
  } catch (err) {
    return assistantErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const ctx = await resolveAssistantSession();
    const { id } = await params;
    if (!isUuid(id)) return assistantNotFound();
    const admin = supabaseAdmin();
    const result = await deleteThread(
      admin,
      { accountId: ctx.accountId, userId: ctx.userId },
      id
    );
    if (!result.deleted) return assistantNotFound();
    await writePlatformAudit(admin, {
      actor: `user:${ctx.userId}`,
      action: 'assistant.thread_delete',
      accountId: ctx.accountId,
      targetUserId: ctx.userId,
      payload: { threadId: id, escalationKept: result.escalationKept },
    });
    return NextResponse.json({
      deleted: true,
      escalationKept: result.escalationKept,
    });
  } catch (err) {
    return assistantErrorResponse(err);
  }
}
