// ============================================================
// POST /api/assistant/messages  (owner/admin, sessão)
//
// Body: { thread_id?: uuid | null, message: string (1–2.000),
//         screen?: ScreenPayload, accepts_actions?: boolean }
// Conta, usuário e idioma vêm da SESSÃO e do cookie, nunca do corpo.
//
// `screen` (SPEC 093 E-11, `screen/catalog.ts`): em que tela a pessoa está. Só
// conta com a chave `screen_context`; inválido é ignorado, nunca vira erro.
// `accepts_actions: true` (E-12): o cliente desenha botões. Só conta com a
// chave `actions`; sem ele, nenhum botão é proposto.
//
// 200 { thread_id, message: {id, role, content, sources, actions}, escalated,
//       quota: {used, limit} }
// `sources`: [{title}], ou [{n, title, section, document_id}] quando a
// resposta cita trechos (`citations.ts`).
// `actions`: até 2 `{id, name, args}` (`screen/actions.ts`); `[]` quando não há.
// 400 corpo inválido · 404 A-18 (desligado, sem recurso, bloqueado, papel
// baixo, fio alheio) · 409 thread_full · 429 code + Retry-After quando há ·
// 502 provider_failed (quota devolvida) · 503 indisponível.
//
// Com `Accept: text/event-stream` e a chave `streaming` ligada (SPEC 093
// E-7), a resposta 200 são os eventos de `stream-protocol.ts`; as recusas de
// antes do provedor continuam em JSON, e sem uma das duas nada muda.
// O cabeçalho também diz que o cliente é o painel novo: Markdown restrito e
// `[n]` só vão para quem o manda, com `ui_v2` e a chave de cada um ligadas,
// ainda que a resposta saia em JSON (`streaming` desligada).
// Ordem e garantias: `src/lib/platform/assistant/turn.ts`.
// ============================================================

import { getLocale, getTranslations } from 'next-intl/server';
import { NextResponse } from 'next/server';

import { stripControl } from '@/lib/ai/tools/input';
import { isAppLocale, DEFAULT_LOCALE } from '@/lib/i18n/locales';
import {
  assistantErrorResponse,
  assistantNotFound,
} from '@/lib/platform/assistant/http';
import { resolveAssistantContext } from '@/lib/platform/assistant/session';
import {
  acceptsAssistantStream,
  type AssistantStreamEvent,
} from '@/lib/platform/assistant/stream-protocol';
import { assistantTurnResponse } from '@/lib/platform/assistant/stream-response';
import { isUuid } from '@/lib/platform/assistant/thread-store';
import {
  ASSISTANT_MESSAGE_MAX,
  runPlatformTurn,
  type PlatformTurnOutcome,
} from '@/lib/platform/assistant/turn';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const maxDuration = 60;

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

/** O desfecho do turno em JSON (o contrato sem stream, e toda recusa). */
function turnJson(out: PlatformTurnOutcome): Response {
  switch (out.status) {
    case 'ok':
      return NextResponse.json({
        thread_id: out.threadId,
        message: out.message,
        escalated: out.escalated,
        quota: out.quota,
      });
    case 'not_found':
      return assistantNotFound();
    case 'thread_full':
      return NextResponse.json(
        {
          error: 'This conversation is full; start a new one',
          code: 'thread_full',
        },
        { status: 409 }
      );
    case 'limited':
      return NextResponse.json(
        {
          error: 'Assistant limit reached',
          code: out.code,
          used: out.used,
          limit: out.limit,
          ...(out.retryAfterSeconds !== undefined
            ? { retry_after_seconds: out.retryAfterSeconds }
            : {}),
        },
        {
          status: 429,
          ...(out.retryAfterSeconds !== undefined
            ? { headers: { 'Retry-After': String(out.retryAfterSeconds) } }
            : {}),
        }
      );
    case 'provider_failed':
      return NextResponse.json(
        {
          error: 'The assistant could not answer; try again',
          code: 'provider_failed',
        },
        { status: 502 }
      );
    case 'unavailable':
      return NextResponse.json(
        { error: 'Assistant temporarily unavailable', code: 'unavailable' },
        { status: 503 }
      );
    default:
      return NextResponse.json(
        { error: 'Internal server error' },
        { status: 500 }
      );
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await resolveAssistantContext();

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return badRequest('Invalid JSON body');
    }
    const raw = body.message;
    const message = typeof raw === 'string' ? stripControl(raw).trim() : '';
    if (!message) return badRequest('message is required');
    if (message.length > ASSISTANT_MESSAGE_MAX) {
      return badRequest(
        `message must be at most ${ASSISTANT_MESSAGE_MAX} characters`
      );
    }
    const threadRaw = body.thread_id;
    if (threadRaw !== undefined && threadRaw !== null && !isUuid(threadRaw)) {
      return badRequest('thread_id must be a UUID');
    }
    const threadId = isUuid(threadRaw) ? threadRaw : null;

    const rawLocale = await getLocale();
    const locale = isAppLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
    const t = await getTranslations({ locale, namespace: 'Assistant' });

    const run = (onEvent?: (event: AssistantStreamEvent) => void) =>
      runPlatformTurn(
        {
          ctx,
          threadId,
          message,
          locale,
          notCoveredText: t('notCovered'),
          screen: body.screen,
          acceptsActions: body.accepts_actions === true,
          ...(onEvent ? { onEvent } : {}),
        },
        { admin: supabaseAdmin() }
      );

    return acceptsAssistantStream(request.headers.get('accept'))
      ? await assistantTurnResponse(run, turnJson)
      : turnJson(await run());
  } catch (err) {
    return assistantErrorResponse(err);
  }
}
