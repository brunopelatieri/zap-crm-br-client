# Planos, quotas, limites, console `/admin`, bloqueio e exclusão de conta

> Domínio da SPEC 079. Rule: `.claude/rules/planos-quotas-admin.md`. Migração atual e cron: [`status.md`](./status.md). RLS e privilégios: [`supabase-rls-mcp.md`](./supabase-rls-mcp.md). Mapa: [`INDEX.md`](./INDEX.md).

## Onde mexer

- **Plano, uso, gate, ciclo, vencimento:** `src/lib/plans/` (`account-plan`, `gate`, `usage`, `billing*`, `lifecycle`, `period-end`)
- **Troca de plano pelo cliente:** `src/lib/plans/self-service.ts`, `src/components/plan/`, `src/hooks/use-account-plan*`
- **Pagamento manual e estorno:** `src/lib/plans/manual-billing.ts`, `payments.ts`, `payment-reversal.ts`
- **Console do proprietário:** `src/app/(platform)/admin/`, `src/app/api/platform/`, `src/lib/platform/`, `src/components/platform/`
- **Rotas de operador (script):** `src/app/api/admin/**`, `src/lib/auth/platform-admin.ts`
- **Bloquear conta/usuário, tela `/blocked`:** `src/lib/platform/block.ts`, `blocked.ts`, `guards.ts`, `src/app/blocked/`
- **Cascata de limites:** `src/lib/limits/` (`registry`, `resolve`, `load`)
- **Catálogo comercial:** `supabase/setup/plans-seed*.sql` — **não** é migração
- **Assistente da plataforma (SPEC 091):** `src/lib/platform/assistant/` (config, quota, turno, ferramentas de diagnóstico, escalada, retenção, `admin/` = serviços do console), `src/app/api/assistant/` (widget, sessão do cliente), `src/app/api/platform/assistant/` (console), `src/components/assistant/` (widget), `src/components/platform/assistant/` e `src/app/(platform)/admin/assistant/` (console), motor em `src/lib/ai/` (`scope.ts`, `platform-store.ts`)
- **Chaves e API de plataforma (SPEC 091):** `src/lib/platform/api-keys.ts`, `api-v1.ts`, `api-self-guard.ts`, `src/app/api/platform/v1/`, `src/app/api/platform/api-keys/`, `src/components/platform/platform-api-keys-card.tsx`; contrato em [`platform-api.md`](../platform-api.md) e [`mcp-platform.md`](../mcp-platform.md) (conjunto `platform` de `mcp-server/`)

## Regras que não podem quebrar

1. **O banco decide, o app explica** ([SPEC 059](../spec-059-motor-de-quotas.md) §1). Cota é trigger no Postgres: o navegador insere contato direto com a chave anônima, então guarda só em rota é contornável. O TypeScript antecipa, traduz o erro e esconde o que o plano não inclui.
2. **`platform_settings.quotas_enforced`** (linha única, nasce FALSE, opt-in por deployment): FALSE = nada bloqueia, toda conta age como `unlimited`. O valor **de cada ambiente** está no banco — consulte, não presuma ([guia](../guia-operacao-planos-e-quotas.md) §3–4).
3. **Catálogo comercial nunca em migração** (D-2): fork de terceiro herdaria seus preços. Vai em `supabase/setup/`.
4. **O console não afrouxa RLS** ([SPEC 062](../spec-062-console-do-proprietario.md) §1): nada de policy `is_platform_owner()`; leitura cross-account é rota de servidor com `service_role` atrás de `requirePlatformOwner()` (`src/lib/platform/owner.ts`).
5. **Proprietário = `PLATFORM_OWNER_EMAILS` no `.env`** (não tabela). Sem a variável, o console **não existe**: `/admin` e `/api/platform/**` respondem **404** de propósito (nunca 401/503). Exige `getUser()` (não `getSession()`) e e-mail confirmado.
6. **Bloqueio em três camadas, nenhuma basta sozinha:** RLS (`is_account_member()` recusa conta/usuário bloqueado) · sessão (`getCurrentAccount()` lança `AccountBlockedError` → `/blocked` explica; lista vazia seria lida como perda de dados) · motores com `service_role` param de **enviar**. Ao redefinir `is_account_member`, mantenha `STABLE` e repita `ALTER FUNCTION … OWNER TO postgres`.
7. **A ingestão de mensagens continua** em conta bloqueada. Bloqueio é reversível e não apaga nada; `suspended` do plano é sinalização comercial e **não** bloqueia ([PRD 061](../prd-061-console-do-proprietario-e-ciclo-de-plano.md) §7).
8. **O proprietário não bloqueia nem apaga a si mesmo** (`guards.ts`). Saída de emergência: `UPDATE accounts SET blocked_at = NULL` por SQL.
9. **`/api/admin/**` exige `x-admin-secret` = `PLATFORM_ADMIN_SECRET`**; sem a variável, `503` (falha alto).
10. **Vencimento:** `addMonths` (31/01 não vira 03/03); troca de plano **herda** o vencimento; renovação externa idempotente por `paymentRef`; renovação atrasada soma do vencimento anterior, não de hoje; datas do console em `America/Sao_Paulo` **no banco** ([SPEC 078](../spec-078-vencimento-pagamento-manual-e-identidade-de-usuarios.md) D-2).
11. **Pagamento manual:** o identificador externo vai **literal** (sem prefixo), senão o mesmo Pix aplica duas vezes; `console:<uuid>` nasce ao abrir o diálogo, não no clique.
12. **Identidade de usuário (SPEC 078):** e-mail de cliente não pode virar o reservado do proprietário (`email_reserved_for_platform_owner` — se falhar é **incidente de segurança**); o proprietário não edita o próprio e-mail pelo console.
13. **Cascata de limites sem "ilimitado" por acidente** (SPEC 069 §3.4): valor ausente/torto desce um nível até o padrão de código; `NULL` = "não configurado aqui". Limite fora de `registry.ts` é limite escondido.
14. **Excluir conta ou usuário nunca por MCP nem por API de plataforma** ([SPEC 091](../spec-091-assistente-da-plataforma-e-mcp-do-proprietario.md) A-19, ratificada pelo mantenedor em 2026-11-26): nada de endpoint, escopo de chave ou ferramenta de exclusão de conta, usuário ou membro, com ou sem opt-in. A exclusão continua só pelo console e pela "Zona de risco" do titular. O resto da SPEC 091 está na seção "Assistente da plataforma e chaves de plataforma" abaixo.
15. **O assistente da plataforma não liga sozinho (A-18)** e **não liga em plano de cliente nenhum** antes da avaliação das 30 perguntas e da revisão de segurança da F6 (SPEC 091 §10). Recurso por plano é **estrito** (`platform_assistant_enabled` ausente = desligado) e a quota `assistant_messages_month` ausente vale **0**, ao contrário das demais quotas, onde ausente é ilimitado.
16. **Chave de API de plataforma só nasce e morre em `/admin/settings`** (sessão do proprietário); nenhuma chave cria ou revoga chave. Falha de autenticação em `/api/platform/v1` é **404 uniforme**; só chave válida sem o escopo recebe 403. Chave de conta nunca abre rota de plataforma e vice-versa. Escrita por chave grava `platform_audit_log` com `actor = api:<prefixo>`.

## Quotas de uso por trigger (referência)

Metadados do contador e do erro `QUOTA_EXCEEDED:<métrica>:<usado>:<limite>` em `src/lib/plans/errors.ts`. Quotas com trigger própria: `contacts` (067), `forms`, `form_responses_month` e `form_upload_mb` (098) e **`knowledge_documents`** (103, SPEC 089 D-20: documentos da base de conhecimento da IA; ausente = ilimitado; `AFTER INSERT OR DELETE` em `ai_knowledge_documents`, recontada por `recount_account_usage`) e **`ai_tool_calls_month`** (106, SPEC 089 F5: chamadas de ferramenta do agente no mês; contador `ai_tool_calls:YYYY-MM` em America/Sao_Paulo; decidida **dentro de `claim_ai_tool_call`**, que incrementa só se há vaga; ausente = ilimitado; não é recontada, como `form_responses_month`). Métrica nova de uso = trigger + `USAGE_QUOTA_KEYS` + `usedByKey` em `account-plan.ts` + rótulo `Plan.quotaLabel.*` nos dois dicionários.

## Assistente da plataforma e chaves de plataforma (SPEC 091)

Guia de operação: [`../guia-console-do-proprietario.md`](../guia-console-do-proprietario.md) (Parte 2, §21–31). Roteiro: [`../spec-091-teste-manual.md`](../spec-091-teste-manual.md). Números da F0 e decisões ratificadas: [`../spec-091-f0-estimativa-e-base.md`](../spec-091-f0-estimativa-e-base.md) e §10 da SPEC.

- **Chave de plano estrita:** `platform_assistant_enabled` (`FEATURE_KEYS`), lida por `plan_feature_strict()`: só `true` literal liga, a exceção da conta (`limit_overrides`) vence o plano. Espelho no app: `planIncludesAssistant` (`src/lib/platform/assistant/plan.ts`). Plano sem a chave não tem assistente; o catálogo do cliente (`/api/account/plan`) esconde recurso e quota enquanto o assistente não está disponível (ligado e configurado).
- **Quota `assistant_messages_month`** (`USAGE_QUOTA_KEYS`): mensagens do usuário por mês; contador `assistant_messages:YYYY-MM` (America/Sao_Paulo) em `account_usage_counters`. Decidida **dentro de `claim_platform_assistant_message`** (115), com incremento atômico, **ausente = 0** e **ignorando `quotas_enforced`**. `release_platform_assistant_message` (117) devolve a vaga quando o provedor falha. Valores ratificados: Grátis 20 (**fora do seed** `plans-seed-assistente.sql`: é o plano do autocadastro, liberá-lo libera cadastros anônimos), Essencial 100, Profissional 300, Empresarial 1.000, privados 300; entram pelo editor de planos (catálogo comercial nunca em migração).
- **Limites do assistente** (`src/lib/platform/assistant/limits.ts`, fora de `limits/registry.ts` de propósito): 10 mensagens/min por usuário (em memória, por instância), 40/dia por usuário (no banco, conta linhas de `platform_assistant_usage`), orçamento diário de 1.000.000 de tokens da plataforma (coluna `daily_token_budget`, editável no console), retenção 90 dias / 13 meses. Ordem da recusa no claim: configuração, conta bloqueada, papel, recurso do plano, teto diário do usuário, orçamento, quota mensal.
- **Tabelas** (115 e 117; RLS ligada, **zero policy**, só `service_role`): `platform_assistant_config` (linha única, chave cifrada), `platform_assistant_prompts` (versões), `platform_kb_documents` e `platform_kb_chunks` (`audience`: `{all}` ou lista de `plans.code`), `platform_assistant_tools`, `platform_assistant_threads`, `platform_assistant_messages`, `platform_assistant_usage` e `platform_assistant_escalations` (sobrevive à conversa apagada). **RPCs** (só `service_role`): `claim_platform_assistant_message`, `match_platform_kb_hybrid` (SECURITY INVOKER), `release_platform_assistant_message`, `record_platform_assistant_turn`, `escalate_platform_assistant_thread`, `purge_platform_assistant`.
- **Quem lê o quê:** o widget (`/api/assistant/**`, sessão do cliente) resolve conta, usuário e papel (`owner`/`admin`) pela **sessão**, nunca pelo corpo; qualquer recusa é **404 uniforme**, exceto `GET /availability` (200 `{available:false}`) e a falta de sessão (401). As ferramentas de diagnóstico rodam com o cliente de **sessão** (RLS), nunca com `service_role`.
- **Retenção:** conteúdo e escalada resolvida 90 dias, uso 13 meses, pela fase 10 de `/api/automations/cron` (`purge_platform_assistant`, até 1.000 linhas por tabela, no máximo 1×/h por processo). Cascata com a conta; `platform_assistant_usage.account_id` vira `NULL`. O usuário apaga a própria conversa (`DELETE /api/assistant/threads/{id}`, vale mesmo com o assistente desligado); a escalada fica. Só texto **mascarado** é gravado (`mask.ts`).
- **Escalada:** evento `assistant.escalated` na caixa de saída da SPEC 063 (e-mail e webhook, `dedupe_key = assistant.escalated:<id>`), **sem** resumo nem texto da conversa; o resumo mascarado fica em `platform_assistant_escalations`.
- **Chaves de plataforma** (116): `platform_api_keys` (SHA-256, prefixo `zapcrm_platform_`, escopos no CHECK: `platform:read`, `platform:accounts:write`, `platform:assistant:read`, `platform:assistant:write`; **nenhum** de exclusão), até 10 ativas, 60 chamadas/min por chave, vale só enquanto o criador está em `PLATFORM_OWNER_EMAILS`. O console oferece hoje só os dois primeiros escopos. Guarda A-17 pela API em `api-self-guard.ts` (`400 self_account`, mais larga que a do console). Teste de A-19: `src/app/api/platform/v1/a19.test.ts`.
- **Armadilhas:** reaplicar a 115 depois da 117 falha a asserção 12.4 (rode a 117 de novo em banco local; no `vn` nunca reaplicar). Sem `AUTOMATION_CRON_SECRET`/pinger, documento da base fica `pending` e a retenção não roda, sem erro. No OpenRouter, "Salvar" confere só a chave, não o modelo. Antes da 116 a API de plataforma responde 404 para qualquer chave.

## Exclusão da conta pelo titular (PRD 072 / SPEC 073)

Ordem canônica — **não troque**: guardas (papel `owner`, não ser a conta do proprietário, nome digitado idêntico, reautenticação) → leituras → `remove_account_member` por membro não-dono (client de **sessão**) → **`DELETE FROM accounts`** (uma instrução, sem retorno) → `auth.admin.deleteUser` do titular → Storage/VPS em melhor esforço → auditoria e evento. Após o `DELETE` o client de sessão está morto: o resto usa `supabaseAdmin()`. Sem carência nem desfazer ([SPEC 073](../spec-073-exclusao-da-conta-pelo-titular.md) §4, §7).

Excluir **usuário** (`auth.users`): `user_id ON DELETE CASCADE` já apagou 1.627 contatos de outra conta; a migração 088 reatribui as linhas ao dono da conta antes do delete.

## Armadilhas

- Conta nova sem plano: `handle_new_user` recriada de versão antiga.
- Uso diverge do `count(*)`: delete fora da trigger → `recount_account_usage`.

## Mais

[`../guia-console-do-proprietario.md`](../guia-console-do-proprietario.md) · [`../guia-operacao-planos-e-quotas.md`](../guia-operacao-planos-e-quotas.md) · [`../spec-091-teste-manual.md`](../spec-091-teste-manual.md) · [`catalogo-specs.md`](./catalogo-specs.md).
