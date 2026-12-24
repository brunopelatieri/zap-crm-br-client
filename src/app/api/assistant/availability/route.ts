// ============================================================
// GET /api/assistant/availability  (owner/admin, sessão)
//
// O widget pergunta uma vez por carga do painel se o assistente existe para
// quem está logado (SPEC 091 A-18): assistente configurado e ligado, papel
// owner/admin, conta não bloqueada e plano com `platform_assistant_enabled`.
//
// Única rota do assistente que responde 200 `{available:false}` em vez do
// 404 uniforme (decisão 1 do controle: evita um 404 por carga em todo
// cliente). Disponível, leva também `features` (SPEC 093 E-19). O corpo nunca diz o motivo. Sem sessão: 401.
// ============================================================

import { NextResponse } from 'next/server';

import { UnauthorizedError, toErrorResponse } from '@/lib/auth/account';
import { getAccountPlan } from '@/lib/plans/account-plan';
import { getPlatformAssistantStatus } from '@/lib/platform/assistant/config';
import {
  parseAssistantFeatures,
  type AssistantFeatures,
} from '@/lib/platform/assistant/features';
import {
  ASSISTANT_QUOTA_KEY,
  assistantMonthlyLimit,
  planIncludesAssistant,
} from '@/lib/platform/assistant/plan';
import { resolveAssistantContext } from '@/lib/platform/assistant/session';

const UNAVAILABLE = { available: false } as const;

/** Chaves de recurso (SPEC 093 E-19). Falha ao ler = todas desligadas. */
async function loadFeatures(): Promise<AssistantFeatures> {
  try {
    return (await getPlatformAssistantStatus()).features;
  } catch {
    return parseAssistantFeatures(null);
  }
}

export async function GET() {
  try {
    const ctx = await resolveAssistantContext();
    const snap = await getAccountPlan(ctx.accountId, ctx.supabase);
    const overrides = snap.accountPlan.limitOverrides;
    if (!planIncludesAssistant(snap.plan, overrides)) {
      return NextResponse.json(UNAVAILABLE);
    }
    const limit = assistantMonthlyLimit(
      snap.plan.limits as Record<string, unknown>,
      (overrides as Record<string, unknown>)[ASSISTANT_QUOTA_KEY]
    );
    const used =
      snap.usage.buckets.find((b) => b.key === ASSISTANT_QUOTA_KEY)?.used ?? 0;
    return NextResponse.json({
      available: true,
      used,
      limit,
      remaining: Math.max(0, limit - used),
      features: await loadFeatures(),
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) return toErrorResponse(err);
    // Desligado, papel baixo, bloqueado, falha de banco: fecha, sem motivo.
    if (!(err instanceof Error && err.name === 'AssistantNotFoundError')) {
      console.error(
        '[platform assistant] availability failed:',
        err instanceof Error ? err.message : 'unknown'
      );
    }
    return NextResponse.json(UNAVAILABLE);
  }
}
