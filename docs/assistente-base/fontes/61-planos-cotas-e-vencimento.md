# Fontes de 61-planos-cotas-e-vencimento

Etiquetas sugeridas: plano, cota, limite, pagamento, vencimento

## Evidências

- Tela e selos: `src/components/plan/plan-panel.tsx`; barras (80% amarelo, vermelho cheio/acima): `plan-usage-bars.tsx`, `src/lib/plans/usage.ts`.
- Link no menu só com `quotas_enforced`: `src/app/(dashboard)/dashboard-shell.tsx:30`.
- O que cada barra conta: `src/lib/plans/account-plan.ts` (`computeUsage`): canais não desativados, admins = owner+admin, barras de membro sem convites pendentes.
- Contato inbound conta e não bloqueia: `supabase/migrations/067_plans_and_quotas.sql` (`enforce_contact_quota`).
- Convite pendente ocupa vaga: `src/app/api/account/invitations/route.ts:236-356`.
- Formulários: `src/lib/forms/quota.ts` (mês em America/Sao_Paulo, upload em bytes, total); `098_forms_plan_quotas.sql`.
- IA: `103_ai_knowledge_sources.sql`, `106_ai_tool_calls.sql` (handoff não gasta).
- Canais: `src/app/api/whatsapp/config/route.ts:639-656,796-806`; `src/lib/evolution/instances.ts:285-307`.
- Troca, cancelamento e solicitação: `plan-catalog.tsx`, `plan-cycle-dialog.tsx`, `src/lib/plans/self-service.ts`, `api/account/plan/{change,cancel,request}`.
- Vencimento: `src/lib/plans/lifecycle.ts` (past_due, carência só gera aviso, cancelamento agendado vai ao plano padrão).
- Conta nova recebe o plano padrão com status ativo (não há teste automático): `067_plans_and_quotas.sql` §11.
- Sem tela de pagamento no painel: busca em `src/app/(dashboard)` e `src/components/plan`.
- Recursos com bloqueio confirmado no painel: IA (`lib/ai/plan-gate.ts`), Formulários, Área do contato, Assistente. `api_v1_enabled` e `webhooks_out_enabled` não são conferidos no código; `flows_enabled`/`broadcasts_enabled` só na API pública. A base não afirma bloqueio para esses.

## Pendências do mantenedor

- Preços, descontos, formas de pagamento, nota fiscal, reembolso.
- Duração da carência e o que a plataforma faz ao fim dela; como o cliente é avisado.
- Prazo de aprovação de solicitação de plano.
- Existe período de teste? Qual?
- Recursos listados nos cartões que o painel não bloqueia (API pública, Webhooks de saída, Flows, Disparos): decidir se passam a bloquear.
- Autosserviço e `quotas_enforced` estão ligados no `vn`? (não consultado)

## Bugs e textos errados na tela

- `Plan.suspendedNotice` diz que envio e criação estão bloqueados; o código não bloqueia por status.
- Com autosserviço desligado, "Cancelar plano" continua visível e devolve o erro em inglês "Self-service plan changes are disabled".
- "Channel quota exceeded: …" e "Member limit reached …" em inglês.
- `plan-request-state.tsx` formata a data sem o locale do app.
