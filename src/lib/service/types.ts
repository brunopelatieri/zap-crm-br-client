// ============================================================
// Camada de serviço — tipos comuns (SPEC 090 §5.1, M-2; F0 §1.2, P-2).
//
// Um serviço por recurso em `src/lib/<módulo>/service.ts`: a regra e o
// acesso a dados ficam nele; a ROTA autentica, escolhe o cliente, confere
// o item de plano e traduz o erro. Duas portas, um comportamento:
//
//   src/lib/<módulo>/service.ts      (ctx: ServiceCtx, input) → resultado
//          ▲                       ▲
//   src/app/api/<módulo>/       src/app/api/v1/<módulo>/
//     sessão por cookie           chave de API (requireApiKey)
//     db = cliente de sessão      db = service_role, sem RLS
//
// Regras do padrão
//   * Sem `NextResponse`, sem `requireRole`, sem item de plano dentro do
//     serviço. Erro esperado = `ServiceError` (código estável, mensagem em
//     inglês, status, `details`).
//   * `.eq('account_id', ctx.accountId)` em TODO select/update/delete por
//     id, inclusive quando a rota interna tem RLS: com a chave de API o
//     `db` é service_role e nada mais escopa a conta. Recurso de outra
//     conta = `notFound` (404), nunca 403.
//   * Filho sem `account_id` (passo, nó, campo) só depois de carregar o
//     pai na conta.
//   * Atividade é do serviço, com `toActivityActor(ctx.actor)`, DENTRO do
//     `write` de `commitWrite` — `dry_run` não grava nada, nem atividade.
//   * Quota: o erro do banco passa por `throwIfQuota(error)`.
//   * `dry_run`: o serviço valida, monta a linha e devolve
//     `commitWrite(ctx, linha, () => gravar())`. A quota não é testável
//     em dry run (o gatilho só roda no INSERT).
//
// Exemplo (o que as fases F2 a F7 seguem)
//
//   // src/lib/widgets/service.ts
//   export const createWidget: ServiceFn<WidgetInput, WriteOutcome<Widget>> =
//     async (ctx, input) => {
//       const issues = validateWidget(input);
//       if (issues.length) throw validationError(issues);
//       const row = { account_id: ctx.accountId, name: input.name, is_active: false };
//       return commitWrite(ctx, row, async () => {
//         const { data, error } = await ctx.db.from('widgets').insert(row).select().single();
//         if (error) { throwIfQuota(error); throw internalError('widget insert failed', error); }
//         await recordActivity(ctx.db, { accountId: ctx.accountId, action: 'widget.created',
//           resourceType: 'widget', resourceId: data.id, actor: toActivityActor(ctx.actor) });
//         return data as Widget;
//       });
//     };
//
//   // src/app/api/widgets/route.ts — rota interna (sessão)
//   export async function POST(request: Request) {
//     try {
//       const ctx = await requireRole('admin');
//       const out = await createWidget(sessionServiceCtx(ctx), await request.json());
//       return NextResponse.json(unwrapWritten(out), { status: 201 });
//     } catch (err) {
//       return toInternalResponse(err); // { error, code, ...details } — o JSON de hoje
//     }
//   }
//
//   // src/app/api/v1/widgets/route.ts — API pública (chave)
//   export async function POST(request: Request) {
//     try {
//       const key = await requireApiKey(request, 'widgets:write');
//       await requirePlanThenBudget(key, { feature: 'flows_enabled', config: true });
//       const body = await request.json();
//       const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
//       return withIdempotency(key, request, body, () =>
//         respondV1Write(ctx, () => createWidget(ctx, body), { status: 201 })
//       );
//     } catch (err) {
//       return toApiV1Response(err); // { error: { code, message, details? } }
//     }
//   }
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AccountRole } from '@/lib/auth/roles';

/** Quem pede. A rota decide; o serviço só repassa para atividade e
 *  autoria (`user_id`/`created_by`). */
export type ServiceActor =
  | {
      kind: 'user';
      userId: string;
      role: AccountRole;
      /** Nome do perfil, se a rota já tiver (evita uma leitura extra). */
      name?: string | null;
    }
  | {
      kind: 'api';
      apiKeyId: string;
      /** `api_keys.name`, congelado em `actor_name` (P-21). */
      apiKeyName: string;
      /** Dono da conta (`resolveAuditUserId`): quem vai em
       *  `user_id`/`created_by` das linhas criadas pela API. */
      auditUserId: string;
    };

export interface ServiceCtx {
  /** Sessão (rota interna, com RLS) ou service_role (v1, sem RLS). */
  db: SupabaseClient;
  accountId: string;
  actor: ServiceActor;
  /** M-5: valida e devolve o que gravaria, sem gravar. */
  dryRun?: boolean;
}

export type ServiceErrorCode =
  | 'not_found'
  | 'bad_request'
  | 'validation_failed' // `details.issues`
  | 'invalid_state'
  | 'conflict' // nome ou slug único
  | 'quota_exceeded' // `details.metric/used/limit`
  | 'feature_not_in_plan'
  | 'not_configured'
  | 'internal';

/**
 * Erro esperado de um serviço. `code` é estável (o cliente ramifica nele);
 * códigos de domínio fora da união (`outside_send_window`…) são aceitos.
 * `message` em inglês (vai para a API pública). `details` é sempre um
 * objeto: vira `error.details` na v1 e campos do topo na rota interna.
 */
export class ServiceError extends Error {
  readonly code: ServiceErrorCode | (string & {});
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ServiceErrorCode | (string & {}),
    message: string,
    status: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Assinatura de toda função de serviço. */
export type ServiceFn<I, O> = (ctx: ServiceCtx, input: I) => Promise<O>;

/** Resultado de uma escrita: o que gravou, ou (dry run) o que gravaria. */
export type WriteOutcome<O, P = unknown> =
  { dryRun: false; value: O } | { dryRun: true; wouldWrite: P };
