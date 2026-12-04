# SPEC 090 — F0: inventário

| Campo  | Valor                                                                                                                                                                                                                                   |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPEC   | [spec-090-api-publica-e-mcp-gestao-de-recursos.md](./spec-090-api-publica-e-mcp-gestao-de-recursos.md) (M-1 a M-18 ratificadas em 2026-11-27)                                                                                           |
| Data   | 2026-12-03                                                                                                                                                                                                                              |
| Base   | `HEAD` = `f5ff6ee`. Linhas citadas são do `HEAD` nos arquivos que outras sessões não estavam editando. `scopes.ts`, `mcp-server/**`, `plan-feature.ts` e `rate-limit.ts` estavam em edição paralela: aqui só se cita o que o `HEAD` tem |
| `vn`   | `get_project_url` = `https://awylbfsywsrnkztvovud.supabase.co`. Só `SELECT` (catálogo de planos, `pg_proc`, `pg_constraint`, `information_schema`). Nenhum DML/DDL                                                                      |
| Escopo | Sem código de produção. Só este arquivo                                                                                                                                                                                                 |

---

## 0. O que muda a implementação (resumo)

1. **`requireApiKey` entrega o cliente `service_role`** (`src/lib/auth/api-context.ts:128-138`). Todo serviço chamado pela `/api/v1` precisa filtrar por `account_id` em **cada** consulta, inclusive nos `UPDATE`/`DELETE` por id. Hoje há funções reaproveitáveis que dependem da RLS para isso e quebrariam o isolamento se chamadas com a chave (item 2.6).
2. **Duas RPCs de formulário não funcionam com a chave de API.** `form_fields_replace` (INVOKER) e `form_responses_delete` (DEFINER) checam `is_account_member(…, 'admin')`, que lê `auth.uid()`. Com `service_role`, `auth.uid()` é nulo e as duas levantam `42501`. Conferido no `vn` (`pg_get_functiondef`). A F4 precisa de **migração** com variantes só para `service_role` que recebem `p_account_id` (proposta P-3).
3. **O registro de atividade de contato não vira `api`.** Criar, editar e apagar contato é registrado pelo gatilho `trg_log_contact_activity` (084), que grava `actor_kind = 'system'` quando `auth.uid()` é nulo (`084_account_activity_log.sql:251`). A SPEC §4.8 promete `actor_kind = 'api'` em toda escrita: para contato isso não sai de graça (P-6).
4. **O catálogo de atividade não tem as ações que a API vai gerar**: `flow.created/updated/deleted`, `form.updated/duplicated`, `broadcast.updated/deleted/unscheduled`, `automation.duplicated`, e nenhuma ação de configuração do agente (`src/lib/activity/types.ts:36-145`). Fluxos hoje não registram criação, edição nem exclusão nem pelo painel.
5. **Rascunho de disparo com destinatários e parâmetros por pessoa não cabe no modelo atual.** O `POST /api/v1/broadcasts` aceita `params` por destinatário; o rascunho guarda só `audience_filter` + `template_variables` (mapa único). `draft: true` só pode aceitar audiência por filtro ou lista de telefones sem parâmetro individual (P-9).
6. **`cancel` contra o cron é seguro**: os dois fazem `UPDATE … WHERE status = 'scheduled'`; um só casa. Mas o teste A/B tem **duas linhas**, e o `cancel` tem de desagendar a variante B junto (seção 2.2).
7. **O disparo novo (`/send`, `/schedule`) não pode copiar o `POST` atual**: o atual não confere a janela de horário, roda com `maxDuration = 60` sem cadência e só aceita até 1.000 destinatários. O caminho do painel (`planDashboardBroadcast` / `scheduleDashboardBroadcast`) tem janela, cota da Meta, opt-out e cadência, e é ele que deve ser reaproveitado (seção 2.3).
8. **`quota_exceeded` já é contrato público com HTTP 403** (`docs/public-api.md:185`, `src/lib/api/v1/contacts.ts:152-159`). A SPEC §5.2 fala em `402/409`. Usar 403 para não ter dois status para o mesmo código (P-5).
9. **Os endpoints `…/schema` precisam ser escritos à mão.** O app não tem `zod`, os tipos são interfaces TS (somem em tempo de execução) e os validadores são `switch` imperativos. A paridade sai de graça em tempo de compilação com `Record<União, …>` mais teste de exemplo (seção 3.3).
10. **Migração 109 está livre** (há 108, 110, 111, 112). A F4 precisa de uma migração própria (113) para as RPCs de formulário.

---

## 1. Fatia 0.1 — Onde mora a regra

### 1.1 O cliente da chave de API e o que ele exige

`requireApiKey(request, scope)` (`src/lib/auth/api-context.ts:86-143`):

- resolve a chave por hash, aplica `RATE_LIMITS.publicApi` por chave **antes** do escopo (`:105`), confere um escopo (`:110`), barra conta bloqueada (`:129`) e devolve `{ authType, supabase: supabaseAdmin(), accountId, keyId, scopes, createdBy }`;
- `supabase` é **`service_role`**: ignora RLS. Não existe `auth.uid()`.

Consequências para todo serviço chamado pela `/api/v1`:

| Exigência                                                                      | Por quê                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.eq('account_id', accountId)` em todo `select`, `update`, `delete` por id     | Sem RLS, um id de outra conta casaria                                                                                                                                                                                    |
| Filho sem `account_id` (passo, nó, campo) só depois de carregar o pai na conta | `automation_steps`, `flow_nodes`, `form_fields` não têm `account_id`; `replaceSteps` (`steps-tree.ts:36`) apaga por `automation_id`                                                                                      |
| Recurso de outra conta = **404** `not_found`, nunca 403                        | Já é a regra das rotas atuais (`v1/broadcasts/[id]/route.ts:35`)                                                                                                                                                         |
| Nada que use `auth.uid()` (RPC, gatilho, policy)                               | RPC INVOKER ou DEFINER que chama `is_account_member` recusa; gatilho que registra atividade grava `system`; `contact_consent_events.actor_user_id` fica nulo                                                             |
| `requireApiKey` aceita **um** escopo                                           | Endpoints com "escopo A **ou** B" (§4.4 `POST /broadcasts`, e a leitura de disparo, P-8) precisam de variante `requireApiKeyAny(request, [a, b])` ou de checagem de escopo depois de `requireApiKey(request)` sem escopo |
| Linhas com `user_id`/`created_by`                                              | Todas são anuláveis no `vn` (`automations`, `flows`, `forms`, `broadcasts`, `contacts`, `ai_*`). A API atual grava o **dono da conta** (`resolveAuditUserId`, `src/lib/api/v1/contacts.ts:83`). Manter                   |

### 1.2 Padrão de serviço proposto

Um módulo por recurso em `src/lib/<módulo>/service.ts`, sem `NextResponse` e sem `requireRole` dentro. A rota (interna ou `/api/v1`) autentica, escolhe o cliente e traduz o erro.

```ts
// src/lib/service/types.ts
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountRole } from '@/lib/auth/roles';

export type ServiceActor =
  | { kind: 'user'; userId: string; role: AccountRole }
  | { kind: 'api'; apiKeyId: string; auditUserId: string };
// auditUserId = dono da conta (resolveAuditUserId), para user_id/created_by.

export interface ServiceCtx {
  db: SupabaseClient; // sessão (rota interna) ou service_role (v1)
  accountId: string;
  actor: ServiceActor;
  dryRun?: boolean; // M-5: valida e devolve o que gravaria
}

export type ServiceErrorCode =
  | 'not_found'
  | 'bad_request'
  | 'validation_failed' // traz `issues`
  | 'invalid_state'
  | 'conflict' // ex.: slug, nome único
  | 'quota_exceeded'
  | 'feature_not_in_plan'
  | 'not_configured'
  | 'internal';

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode | string, // códigos de domínio (outside_send_window…)
    message: string, // inglês
    readonly status: number,
    readonly details?: Record<string, unknown> // issues, metric/used/limit, suggested_at…
  ) {
    super(message);
  }
}

// Assinatura de toda função de serviço
export type ServiceFn<I, O> = (ctx: ServiceCtx, input: I) => Promise<O>;
```

Regras do padrão:

- **Assinatura** `(ctx, input)`: é a mesma ideia de `(db, accountId, actor, input)` da SPEC §5.1, com os três primeiros num objeto para não crescer a lista quando entra `dryRun`.
- **Atividade** é gravada pelo serviço, com `toActivityActor(actor)` → `{ kind: 'user', userId, role }` ou `{ kind: 'api', keyId: apiKeyId }` (o tipo `ActivityActor` já aceita `api`, `src/lib/activity/record.ts:42-50`). Em `dryRun`, não grava nada.
- **Quota**: o serviço pega o erro do Postgres e chama `parseQuotaError` (`src/lib/plans/errors.ts:27`) num helper único `throwIfQuota(err)` → `ServiceError('quota_exceeded', …, 403, { metric, used, limit })`. A rota interna de formulário mantém o 409 dela (`mapFormsDbError`, `src/lib/forms/account-api.ts:61-71`) traduzindo o `ServiceError` no adaptador; a `/api/v1` usa 403 (P-5).
- **Item de plano** fica na **rota**, não no serviço (a rota interna já chama `requireFormsRole` / `requireAiFeature`; a v1 chama o helper da F1). O serviço não sabe de plano.
- **Adaptadores**: `toApiV1Response(err)` (envelope `{ error: { code, message } }` + `details` quando houver) e `toInternalResponse(err)` (formato `{ error, code }` atual de cada rota interna, para não mudar a UI).
- **`dryRun`**: o serviço roda o parse e as validações, monta a linha e devolve `{ dry_run: true, would_write: row, issues }` sem `insert/update`. Se a validação depender de banco (canal, etiqueta, quota), as leituras rodam; a quota **não** é testável em `dryRun` sem gravar (o gatilho só dispara no `INSERT`) — documentar.

### 1.3 Recurso a recurso

#### Contatos

| Item                     | Hoje                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotas internas           | Não há CRUD. Criar, editar e apagar é **no navegador** com o cliente de sessão: `src/app/(dashboard)/contacts/page.tsx:301-303` (um) e `:347` (em lote). Só `consent`, `export`, `check`, `form-responses` são rotas                                                                                                                                                  |
| `/api/v1` atual          | `GET/POST /contacts` (`src/app/api/v1/contacts/route.ts`), `GET/PATCH /contacts/{id}` (`[id]/route.ts`). Regra em `src/lib/api/v1/contacts.ts`: `findOrCreateContact` (`:112`), `setContactTags` (`:174`, substitui tudo com diff), `getContactById` (`:223`), `serializeContact` (`:49`)                                                                             |
| Filtros que já existem   | `?search=` (nome/telefone) e `?tag=<tagId>` (`route.ts:40-41`). A SPEC §4.3 lista `tag` e `q` como novos: **só `updated_since` é novo** (P-7)                                                                                                                                                                                                                         |
| Consentimento            | `setContactOptIn` (`src/lib/contacts/consent.ts:78`) → RPC `set_contact_opt_in` (INVOKER). Sob `service_role` a RPC **não** confere conta: faz `UPDATE contacts WHERE id = p_contact_id`. O serviço tem de carregar o contato na conta antes. Fonte `'api'` já é aceita pela RPC                                                                                      |
| Cascata ao apagar (`vn`) | `CASCADE`: `contact_tags`, `contact_custom_values`, `contact_notes`, `conversations` (→ mensagens), `automation_schedule_claims`, `contact_identities`, `contact_check_queue`, `contact_portal.access/codes`, **`form_responses`**. `SET NULL`: `deals`, `broadcast_recipients`, `flow_runs`, `automation_logs`, `ai_tool_calls`, `contact_consent_events` e outras 7 |
| Atividade                | Gatilho `trg_log_contact_activity` (084) para criar, editar (só nome, telefone, e-mail, empresa) e apagar, sempre `system` sob `service_role`; opt-in/out por `recordActivity` em `setContactOptIn` (ator `system`, `name: source`)                                                                                                                                   |
| Testes de regressão      | `src/lib/api/v1/contacts.test.ts`                                                                                                                                                                                                                                                                                                                                     |

O que vira serviço: `src/lib/contacts/service.ts` com `deleteContact` (conta antes, devolve contagem de conversas, mensagens, respostas de formulário e notas — tudo `CASCADE` — e então apaga com `.eq('account_id')`), `addContactTags` / `removeContactTag` (sem substituir as demais; reaproveitar `resolveImportTagIds`), `updateContact` (amplia o PATCH com `custom_fields` e `consent`) e `listContacts` (com `updated_since`). As funções de `src/lib/api/v1/contacts.ts` migram para lá sem mudar comportamento. O painel **não** migra (Q-6).

#### Disparos

| Item                | Hoje                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rota interna        | `POST /api/broadcasts/send` (576 linhas): `requireRole('agent')` (`:266`), limite `broadcast` por usuário (`:273`), parse (`:280-301`), adoção de rascunho (`resolveAdoptedDraft`, `:308`), **janela de horário** (`:340-371`), agendar (`:374-428`), A/B (`:440-514`), imediato (`:516-565`)                                       |
| Regra em `src/lib/` | `src/lib/whatsapp/broadcast-dispatch.ts` (1.516 linhas): `planDashboardBroadcast` (`:864`), `planAbTestBroadcast` (`:1018`), `scheduleDashboardBroadcast` (`:1278`), `materializeArm` (`:583`). `src/lib/whatsapp/broadcast-core.ts`: `createBroadcast` (`:264`), `deliverBroadcast` (`:512`), `assertAccountCanBroadcast` (`:226`) |
| Rascunho            | Criado **no navegador**: `broadcast-wizard.tsx:472-489` (`insert` com `total_recipients: 0` ou `update … eq('status','draft')`). Lido e salvo por `loadBroadcastDraft` (`draft.ts:324`) e `saveBroadcastDraft` (`draft.ts:435`), chamados do navegador (`broadcast-wizard.tsx:346`, `:640`)                                         |
| Exclusão            | **No navegador**, sem precondição de estado no banco: `src/app/(dashboard)/broadcasts/[id]/page.tsx:274-277`. A UI só desabilita o botão em `sending` e `streaming` (`:521-523`). Apagar a variante A leva a B (FK em cascata, 051)                                                                                                 |
| Desagendar          | **Não existe** no painel. Hoje, desfazer um agendamento é apagar a campanha                                                                                                                                                                                                                                                         |
| `/api/v1` atual     | `POST /broadcasts` (lança na hora) e `GET /broadcasts/{id}` — os dois exigem `broadcasts:send` (`[id]/route.ts:19`)                                                                                                                                                                                                                 |
| Atividade           | `logBroadcastAudit` (`src/lib/broadcasts/audit.ts`) grava `broadcast_audit_log` e espelha no registro de atividade. Catálogo tem `created`, `dispatched`, `scheduled`, `canceled`, `blocked`                                                                                                                                        |
| Testes de regressão | `src/app/api/broadcasts/send/route.test.ts`, `src/app/api/broadcasts/cron/route.test.ts`, `src/lib/broadcasts/draft.test.ts`, `partial-send.test.ts`, `ab-test.test.ts`                                                                                                                                                             |

O que vira serviço: `src/lib/broadcasts/service.ts` com `listBroadcasts`, `getBroadcast`, `createDraft`, `updateDraft`, `deleteDraft`, `scheduleDraft`, `sendDraft`, `unscheduleBroadcast`. `scheduleDraft` e `sendDraft` **envolvem** `scheduleDashboardBroadcast` / `planDashboardBroadcast` com `adoptBroadcastId` (não reescrevem). A rota interna `POST /api/broadcasts/send` não precisa migrar nesta SPEC: ela já chama as mesmas funções de `broadcast-dispatch.ts`; o que muda é só o filtro por conta (2.6).

#### Formulários

| Item                | Hoje                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rotas internas      | 15 rotas em `src/app/api/forms/**`; todas com `requireFormsRole(min)` (`account-api.ts:32`: papel **e** `forms_enabled` estrito)                                                                                                                                                                                                                                         |
| Regra em `src/lib/` | Quase tudo já está fora da rota: `account-api.ts` (`loadForm` `:108`, `loadFields` `:123`, `replaceFields` `:140`, `insertFormWithSlug` `:185`, `runTransition` `:237`), `account-input.ts` (`parseCreateBody` `:297`, `parseFormPatch` `:336`, `parseFieldsBody` `:539`, `parseLinkBody` `:572`, `parseDuplicateBody` `:582`), `validate.ts` (`validateFormForPublish`) |
| O que ainda prende  | `runTransition` recebe `AccountContext` (sessão) e devolve `NextResponse`. `DELETE` (`[id]/route.ts:119-155`) tem a regra "não apaga publicado nem com respostas" (`FORM_HAS_RESPONSES`) dentro da rota. `link/route.ts:65-108` monta a URL com `originOf(request)`                                                                                                      |
| Cliente             | **Sessão** em tudo (comentário `account-api.ts:4-7`): a escrita é autorizada pela policy (admin) e pela RPC `form_fields_replace`. `supabaseAdmin()` só na guarda de plano e em `form_upload_bytes_add`                                                                                                                                                                  |
| RPCs                | `form_fields_replace` (INVOKER, checa `is_account_member(…,'admin')`), `form_responses_delete` (DEFINER, mesma checagem), `forms_list_stats(p_account_id)` (INVOKER, filtra pela conta: funciona com `service_role`). **As duas primeiras falham com `service_role`**                                                                                                    |
| Atividade           | `recordFormActivity` (`src/lib/forms/activity.ts:28`), ator `user`. Catálogo: `created`, `published`, `unpublished`, `archived`, `restored`, `deleted`, `responses_deleted`, `exported`. **Não há `form.updated`**                                                                                                                                                       |
| Quota               | Gatilho `enforce_form_quota_trigger` (098) no `INSERT` e no restaurar; `mapFormsDbError` → `QUOTA_EXCEEDED` 409                                                                                                                                                                                                                                                          |
| Testes de regressão | `src/app/api/forms/routes.test.ts`, `responses-routes.test.ts`, `config/route.test.ts`, mais os `*.test.ts` de `src/lib/forms/`                                                                                                                                                                                                                                          |

O que vira serviço: `src/lib/forms/service.ts` recebendo `ServiceCtx`, com `runTransition`, `deleteForm`, `replaceFormFields`, `createForm`, `duplicateForm`, `createFormLink` tirados da rota; `account-api.ts` fica como adaptador da rota interna. Para a v1 funcionar, as RPCs precisam da migração da P-3.

#### Automações

| Item                | Hoje                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotas internas      | `GET/POST /api/automations` (`route.ts:22`, `:39`), `GET/PATCH/DELETE /api/automations/[id]` (`[id]/route.ts:25`, `:58-279`, `:281-326`), `POST …/[id]/duplicate` (104 linhas)                                                                                                                                                                                                                                                            |
| Regra **na rota**   | `PATCH`: cópia de campos permitidos (`:95-104`), canal normalizado e escopado (`:114-128`), estado efetivo e validação de ativação (`:134-174`), **reativação** depois de limpar o canal por causa do gatilho `deactivate_automation_on_channel_loss_trg` da 075 (`:187-237`), troca de passos (`:239-242`), atividade (`:251-276`). `POST`: modelo (`template`), validação se `is_active`, insert, passos, atividade (`route.ts:39-209`) |
| Regra em `src/lib/` | `validate.ts` (`validateStepsForActivation` `:67`, `validateTriggerForActivation` `:286`, `validateChannelForActivation` `:502`), `steps-tree.ts` (`replaceSteps` `:36`, `insertSteps` `:49`, `loadStepsTree` `:128`), `templates.ts` (`getTemplate` `:198`)                                                                                                                                                                              |
| Cliente             | Escritas já usam `supabaseAdmin()` (`automations/admin-client.ts`) com conta conferida à mão. `GET` lista com o cliente de sessão (RLS). `POST` resolve a conta lendo `profiles` pelo cliente de sessão (`route.ts:53-58`) e lê canal com ele                                                                                                                                                                                             |
| Achados             | `DELETE` responde `{ ok: true }` mesmo se nada foi apagado (sem 404). `replaceSteps` não é transação (apaga e insere). `POST` aceita `is_active: true` e cria ativa                                                                                                                                                                                                                                                                       |
| Atividade           | `recordActivity` com ator `user`: `created`, `updated`, `enabled`, `disabled`, `deleted`. Duplicar grava `created` (`duplicate/route.ts:93`)                                                                                                                                                                                                                                                                                              |
| Testes de regressão | `src/app/api/automations/[id]/route.test.ts` (282 linhas), `src/lib/automations/validate.test.ts`, `templates.test.ts`                                                                                                                                                                                                                                                                                                                    |

O que vira serviço: `src/lib/automations/service.ts` com `createAutomation`, `updateAutomation` (todo o miolo do `PATCH`, inclusive a reativação da 075), `setAutomationActive`, `duplicateAutomation`, `deleteAutomation`, `getAutomation`, `listAutomations`. É a extração mais delicada (M-2, F5 com Opus).

#### Fluxos

| Item                | Hoje                                                                                                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotas internas      | `GET/POST /api/flows` (`route.ts:39`, `:56`), `GET/PUT/DELETE /api/flows/[id]` (`:54`, `:95-283`, `:285-312`), `POST …/[id]/activate` (`status` = `draft`/`active`/`archived`), `GET …/[id]/runs`, `GET /api/flows/templates`                                         |
| Regra **na rota**   | `PUT`: monta o patch, escopo de canal com validação só se ativo, reativação após limpar canal (mesmo caso da 075), **troca de nós apagando e inserindo** (`:247-268`). `activate`: carrega nós, `validateFlowForActivation` + `validateFlowChannel`, 422 com `issues` |
| Regra em `src/lib/` | `validate.ts` (`validateFlowForActivation` `:57`, `validateFlowChannel` `:841`), `types.ts` (uniões de nó e gatilho), `templates.ts` (`getFlowTemplate` `:301`, `listFlowTemplates` `:305`)                                                                           |
| Cliente             | Posse por cliente de **sessão** (`requireOwnership`, `[id]/route.ts:26-52`), escrita por `supabaseAdmin()` só com `.eq('id', id)`. `runs` e `templates` só com sessão                                                                                                 |
| Achados             | `PUT` **não valida o grafo** nem quando o fluxo está ativo: um `PUT` com nós quebrados num fluxo `active` grava e segue ativo. `POST` sem modelo cria fluxo sem nós. Ativação devolve **422**, automação devolve **400** para o mesmo tipo de erro                    |
| Atividade           | Só `flow.activated` / `flow.deactivated` (em `activate/route.ts`). **Criar, editar e apagar não registram nada**                                                                                                                                                      |
| Testes de regressão | `src/app/api/flows/[id]/route.test.ts`, `src/lib/flows/validate.test.ts`, `edges.test.ts`                                                                                                                                                                             |

O que vira serviço: `src/lib/flows/service.ts` com `createFlow`, `replaceFlow` (o `PUT`), `setFlowStatus`, `deleteFlow`, `getFlow`, `listFlows`, `listFlowRuns`. Na API, `PUT` num fluxo ativo valida com `validateFlowForActivation` antes de gravar (P-11).

#### Agente de IA

| Item                | Hoje                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotas internas      | `src/app/api/ai/**` (31 rotas). Para a SPEC: `config` (GET/POST/DELETE, 365 linhas), `prompt-versions` (GET), `prompt-versions/[id]/restore`, `knowledge` (GET/POST), `knowledge/[id]` (GET/PATCH/DELETE, 226 linhas), `knowledge/reindex`, `knowledge/search`, `knowledge/import-url`, `tools` (GET/PUT), `examples`, `examples/[id]`, `playground`                                                    |
| Regra **na rota**   | `config POST` (`:109-339`) é um **upsert completo** que exige provedor, modelo e chave, valida credencial com o provedor quando muda modelo ou provedor (`:222-245`), e grava versão de prompt (`:326-333`). `restore` (`:19-91`) lê a versão, atualiza `ai_configs`, grava versão. `tools PUT` (`:106-198`) valida chaves de ferramenta e ids da conta (`idsInAccount`) e grava `tools_config` inteiro |
| Regra em `src/lib/` | `prompt-versions.ts` (`recordPromptVersion` `:43`, `promptChanged` `:32`; fonte `'api'` já aceita no tipo e no CHECK da 102), `ingest/documents.ts` (`createKnowledgeDocument` `:99`), `ingest/faq.ts`, `knowledge.ts` (`searchKnowledge` `:195`), `tools/config.ts`, `tuning/examples.ts` (CRUD completo `:209-457`), `config.ts` (`loadAiConfig` `:58`)                                               |
| Cliente             | Misto: `config` e `restore` leem/escrevem `ai_configs` com **sessão**; chaves (`api_key`, `embeddings_api_key`) só com `supabaseAdmin()` (111). Base, busca, exemplos e playground já usam `supabaseAdmin()` + conta                                                                                                                                                                                    |
| Guardas             | `requireRole('admin')` + `requireAiFeature` (estrito, ligado em todas as rotas — o cabeçalho de `src/lib/ai/plan-gate.ts` que diz "NÃO está ligado" está desatualizado)                                                                                                                                                                                                                                 |
| Atividade           | Nenhuma ação de configuração do agente no catálogo (só `ai.tool_*`, que são as ferramentas rodando)                                                                                                                                                                                                                                                                                                     |
| Testes de regressão | `src/app/api/ai/knowledge/routes.test.ts`, `knowledge/search/route.test.ts`, `tools/routes.test.ts`, `tuning-routes.test.ts`, `routes.openrouter.test.ts`, `custom-tools/routes.test.ts`                                                                                                                                                                                                                |

O que vira serviço: `src/lib/ai/agent-service.ts` com `getAgentSettings` (sem chave), `updateAgentSettings` (só `system_prompt`, `model`, `auto_reply_enabled`, `auto_reply_max_per_conversation`, `handoff_agent_id`; **exige config existente** → `not_configured` 409; ao mudar `model`, valida com a chave guardada como o painel faz), `restorePromptVersion`, `setToolsConfig` (sai da rota com `idsInAccount`). Base de conhecimento e exemplos já têm funções em `src/lib/`: o serviço só embrulha com `ServiceCtx` e atividade.

### 1.4 Atividade com ator `api`

| Fato                                                                                  | Onde                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------- |
| `ActivityActor` já tem `{ kind: 'api'; keyId }`; grava `actor_name = "API (<keyId>)"` | `src/lib/activity/record.ts:49`, `:173-175` |
| Único uso hoje: ingestão de contato                                                   | `src/lib/ingest/log.ts:97`                  |
| `account_activity_log.actor_kind` aceita `api` no CHECK                               | `084_account_activity_log.sql:76-77`        |
| Gatilho de contato e `log_account_activity` gravam `system` sem `auth.uid()`          | `084_account_activity_log.sql:222`, `:251`  |
| `recordActivity` descarta ação fora do catálogo (só `console.error`)                  | `record.ts` (`isValidActivityAction`)       |

Ações a acrescentar em `ACTIVITY_CATALOG` (e em `Activity.actions.*` nos dois dicionários):

| Recurso      | Ações novas                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------- |
| `flow`       | `flow.created`, `flow.updated`, `flow.deleted`                                                                        |
| `form`       | `form.updated` (metadados e campos), `form.duplicated` (ou manter `created` como a automação faz)                     |
| `broadcast`  | `broadcast.updated`, `broadcast.deleted`, `broadcast.unscheduled` (ou reusar `canceled`, P-10)                        |
| `automation` | nenhuma obrigatória (`duplicated` opcional)                                                                           |
| `ai`         | `ai.config_updated`, `ai.prompt_restored`, `ai.knowledge_created/updated/deleted`, `ai.tools_updated`, `ai.example_*` |

Sugestão: `actor_name` da chave usar o **nome** da chave (`api_keys.name`) em vez do UUID, para o feed ficar legível. Exige o `requireApiKey` devolver o nome (mudança pequena, F1).

### 1.5 Quem exige o cliente de sessão — decisão função a função

| Função                                                                   | Exige sessão por quê                                                                                              | Decisão                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loadBroadcastDraft` (`draft.ts:324`)                                    | Roda no **navegador** (wizard). Já filtra por `account_id` (`:336`)                                               | Fica como está. Funciona com `service_role` porque todo `select` filtra conta (inclusive `broadcast_audience_staging`, `:374-390`). A v1 pode chamá-la. Só atualizar o comentário do cabeçalho |
| `saveBroadcastDraft` (`draft.ts:435`)                                    | Navegador. `UPDATE … eq('account_id') … eq('status','draft')` (`:490-492`), canal conferido na conta (`:467-475`) | Fica. A v1 pode chamá-la com `service_role`: as precondições já estão na consulta. Exige `MessageTemplate` resolvido antes (o serviço resolve pelo WABA do canal)                              |
| `scheduleDashboardBroadcast` (`broadcast-dispatch.ts:1278`)              | Rota interna passa sessão. Adoção: `UPDATE … eq('id').eq('status','draft')` **sem conta** (`:1403-1409`)          | Acrescentar `.eq('account_id', accountId)` na adoção. Sem isso, com `service_role`, um `draftId` de outra conta seria adotado. Inofensivo para a sessão (RLS já filtra)                        |
| `materializeArm` / `planDashboardBroadcast` (`:583`, `:864`)             | Idem: adoção `UPDATE … eq('id', adoptId)` **sem conta** (`:694-712`; o comentário `:715-717` diz "RLS já escopa") | Mesmo acréscimo. O cron já chama com `supabaseAdmin()` mas só depois do próprio claim                                                                                                          |
| `resolveAudienceContacts` (`audience/resolve.ts:629`)                    | Não exige. `contactIdsForTags` não filtra conta, mas `contactsByIds(db, accountId, …)` filtra                     | Fica. Etiqueta de outra conta não vaza contato                                                                                                                                                 |
| `form_fields_replace`, `form_responses_delete` (RPC)                     | `is_account_member` lê `auth.uid()`                                                                               | **Migração** com variante `service_role` (P-3). A rota interna continua na RPC atual                                                                                                           |
| `forms_list_stats` (RPC)                                                 | Não exige (filtra `p_account_id`)                                                                                 | Usar como está                                                                                                                                                                                 |
| `runTransition`, `loadForm`, `insertFormWithSlug` (`account-api.ts`)     | Recebem sessão por convenção; consultas já filtram conta                                                          | Passam a receber `ServiceCtx`; funcionam com `service_role`                                                                                                                                    |
| `setContactOptIn` → `set_contact_opt_in` (INVOKER)                       | Sem `auth.uid()` grava `actor_user_id = NULL` e não confere conta                                                 | Serviço confere `contacts.account_id` antes; aceitar `actor_user_id` nulo (fonte `'api'` registra a origem)                                                                                    |
| `recordPromptVersion`                                                    | Policy de `INSERT` exige admin com sessão                                                                         | Chamar com `service_role` e `createdBy = null` (a tabela permite) e `source: 'api'`                                                                                                            |
| `ai_configs` (`config POST`, `restore`)                                  | Sessão + policy de admin                                                                                          | Serviço usa `service_role` + `.eq('account_id')`                                                                                                                                               |
| Rotas de fluxo (`requireOwnership`, `runs`, `templates`, `GET` de lista) | RLS decide posse                                                                                                  | Serviço usa `.eq('account_id')` explícito; `flow_nodes` e `flow_runs` só depois de carregar o fluxo na conta                                                                                   |

### 1.6 Ordem da extração

Mesma para os seis: (1) `service.ts` com teste ao lado, incluindo "recurso de outra conta → 404" com `service_role` mockado; (2) a rota interna passa a chamar o serviço com os testes de regressão verdes e **sem mudar o JSON de resposta**; (3) a rota `/api/v1` nasce.

Exceções: contatos (não há rota interna; passo 2 não existe) e disparos (a rota interna já usa `broadcast-dispatch.ts`; o passo 2 é só o filtro por conta da 1.5).

Ordem entre recursos, do mais simples ao mais arriscado: contatos → formulários (regra já fora da rota; depende da migração 113) → agente (funções já em `src/lib/`) → automações → fluxos → disparos.

---

## 2. Fatia 0.2 — Estados de disparo

### 2.1 `BroadcastStatus` × operações

`BroadcastStatus` = `draft`, `scheduled`, `sending`, `sent`, `failed`, `streaming`, `awaiting_check` (CHECK em `078_qr_enrichment_and_limits.sql:273`). Não há `cancelled`.

| Estado           | `PATCH`    | `cancel` (desagendar) | `DELETE`              | `schedule`        | `send`          |
| ---------------- | ---------- | --------------------- | --------------------- | ----------------- | --------------- |
| `draft`          | sim        | 409 `invalid_state`   | sim                   | sim → `scheduled` | sim → `sending` |
| `scheduled`      | sim (P-12) | sim → `draft`         | 409 (cancele antes)   | 409               | 409 (P-12)      |
| `sending`        | 409        | 409                   | 409                   | 409               | 409             |
| `sent`           | 409        | 409                   | 409 (M-10: histórico) | 409               | 409             |
| `failed`         | 409        | 409                   | 409 (histórico)       | 409               | 409             |
| `streaming`      | 409        | 409                   | 409                   | 409               | 409             |
| `awaiting_check` | 409        | 409                   | 409                   | 409               | 409             |

Restrições que valem em todas as colunas:

- `source = 'webhook'` (funil da SPEC 055): fora de `PATCH`, `DELETE`, `schedule`, `send` — mesmo motivo de `loadBroadcastDraft` (`draft.ts:351`).
- **Variante B** (`parent_broadcast_id` preenchido): 409 em toda operação; quem opera é a variante A, e a B acompanha (`cancel`, `DELETE`) ou é recusada (`PATCH`, porque o rascunho A/B não é editável pelo assistente: `draft.ts:352-354`).
- Rascunho com audiência `staged` (triada no painel): `PATCH` da audiência pela API apagaria a triagem. Aceitar `PATCH` de nome, template, variáveis; recusar troca de audiência com 409 `staged_audience` (ou deixar para o painel).

Toda transição é um `UPDATE … WHERE id = $1 AND account_id = $2 AND status = '<de>'` com `select('id')`: zero linhas = 409 `invalid_state` (ou 404 se o `SELECT` anterior não achou). É o mesmo padrão de `runTransition` dos formulários.

### 2.2 `cancel` contra o claim do cron

- O cron lê os vencidos (`src/app/api/broadcasts/cron/route.ts:156-166`) e reivindica com `UPDATE broadcasts SET status='sending' WHERE id=$1 AND status='scheduled'` (`:246-253`). Se não casar, pula (`:253`).
- O adiamento por janela também é condicional (`:206-214`).
- O `cancel` proposto é `UPDATE … SET status='draft' WHERE id=$1 AND account_id=$2 AND status='scheduled'`.

Os dois `UPDATE` condicionais no mesmo estado de origem: o Postgres serializa a linha, e o segundo vê o estado já mudado e não casa. **Só um vence.** Se o cron venceu, o `cancel` devolve 409 `invalid_state` com o status atual (`sending`), e o cliente sabe que saiu.

Dois cuidados que o código mostra:

1. **A/B**: o cron reivindica a variante B à parte (`:261-279`). O `cancel` tem de desagendar A e depois B (`.eq('parent_broadcast_id', id).eq('status','scheduled')`). Se o cron reivindicar A entre os dois `UPDATE`, o `cancel` de A já falhou e nada é tocado. Se o `cancel` de A venceu e o de B não (porque o cron a pegou), o cron só pega B depois de ter A (`:270`), então não há o caso. Ordem segura: **A primeiro**.
2. **`scheduled_at` e `scheduled_timezone`** ficam gravados no rascunho desagendado. Limpar no `cancel` (senão o rascunho mostra hora antiga) — ou manter para o reagendamento. Recomendação: limpar `scheduled_at`, manter `window_override = false`.

### 2.3 O `POST /api/v1/broadcasts` atual e o caminho novo

| Aspecto              | `POST /api/v1/broadcasts` (hoje)                                                               | Painel (`/api/broadcasts/send` + `broadcast-dispatch.ts`)                                         |
| -------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Cria a linha         | `createBroadcast` já com `status: 'sending'` (`broadcast-core.ts:414`) — não passa por `draft` | Adota rascunho ou insere; `materializeArm` grava `sending`                                        |
| Fan-out              | `after(() => deliverBroadcast(ctx.supabase, plan))` (`route.ts:94`), **sem cadência**          | `after()` com `SEND_BATCH_SIZE`/`SEND_BATCH_DELAY_MS` (`send/route.ts:548-553`)                   |
| Teto de tempo        | `maxDuration = 60` (`route.ts:42`)                                                             | `maxDuration = 300` (`send/route.ts:97`)                                                          |
| Destinatários        | Lista no corpo, até 1.000 (`broadcast-core.ts:209`)                                            | Filtro resolvido no servidor, até `MAX_DASHBOARD_RECIPIENTS` = 50.000 (`broadcasts/limits.ts:17`) |
| Janela de horário    | **Não confere**                                                                                | Confere; fora dela 409 `outside_send_window` com `suggestedAt` (`send/route.ts:340-371`)          |
| Opt-out              | Não exclui (lista explícita)                                                                   | Exclui por categoria do template (`resolveSendableAudience`, `broadcast-dispatch.ts:398`)         |
| Cota de 24 h da Meta | Não confere                                                                                    | `loadAccountQuota` → `batchLimit` (`send/route.ts:434-437`)                                       |
| Limite de taxa       | Só `publicApi` (120/min por chave)                                                             | `broadcast` (5/min por usuário, `send/route.ts:273`)                                              |
| Auditoria            | Nenhuma linha em `broadcast_audit_log`                                                         | `logBroadcastAudit` antes do fan-out                                                              |

Conclusão: `POST /broadcasts/{id}/send` e `…/schedule` chamam `planDashboardBroadcast` / `scheduleDashboardBroadcast` com `adoptBroadcastId = id`, a janela de horário (com `window_override` opcional no corpo, registrado na auditoria), `maxDuration = 300`, cadência, auditoria e limite `broadcast` por chave. O `POST /broadcasts` sem `draft` fica **inalterado** (M-11 diz "comportamento atual"), com a lacuna registrada (P-13).

### 2.4 Idempotência em `send` e `schedule`

- **Proteção que já existe**: `send` e `schedule` adotam o rascunho com `UPDATE … WHERE status = 'draft'`. Uma repetição sem `Idempotency-Key` cai em 409 `invalid_state` / `draft_not_found` — **nunca envia duas vezes**. O risco de duplicado real é só o `POST /broadcasts` atual, que insere uma campanha nova a cada chamada.
- **O que a chave acrescenta** em `send`/`schedule`: a repetição recebe o **mesmo 202** gravado em vez de um 409 que o cliente MCP leria como falha.
- **Ordem na rota**: reservar a chave (linha `in_progress`) **antes** de adotar o rascunho, gravar a resposta **depois** do 202 montado e **antes** de agendar o `after()`. Se o processo cair entre adotar e gravar a resposta, a repetição acha `in_progress` e deve devolver 409 `idempotency_key_in_progress` (não reexecutar).
- **Corpo da comparação**: para `send`/`schedule`, o "mesmo corpo" é o JSON do corpo **mais o id do caminho** (`/broadcasts/{id}/send`), senão a mesma chave em dois rascunhos diferentes seria "repetição".
- **MCP**: a nota da sessão do `mcp-server` diz que o cliente manda `Idempotency-Key` em todo `POST/PUT/PATCH/DELETE`. O servidor deve **ignorar** a chave onde não a honra (nunca 400 por cabeçalho a mais).

### 2.5 Reaproveitar `AudienceConfig`

- Tipo em `src/lib/audience/estimate.ts:43-74`; parse da rede em `parseAudienceConfig` (`src/lib/broadcasts/parse-audience.ts:62-138`), que aceita só os tipos de `AUDIENCE_TYPES` (`contact_ids` fica de fora de propósito, `estimate.ts:45-52`).
- Para a API: aceitar `{ type: 'all' }`, `{ type: 'tags', tagIds, excludeTagIds? }`, `{ type: 'custom_field', customField: { fieldId, operator, value } }`. Os nomes em camelCase são os do tipo interno; a API pública é snake_case (`tag_ids`, `exclude_tag_ids`, `custom_field: { field_id, operator, value }`) e o serviço converte. **Não** aceitar `staged` (é triagem do painel) nem `csv` pela API (P-9).
- A lista de telefones do `draft: true` vira `{ type: 'csv', csvContacts: [{ phone }] }` internamente — é o mesmo caminho que cria contato ausente (`upsertImportedContacts`, `resolve.ts:181`) e respeita a quota de contatos. Mas sem `params` por destinatário.
- Estimativa: `estimateAudience` (`src/lib/audience/estimate.ts`) pode servir ao `dry_run` do `PATCH`/`POST` de rascunho (devolver quantos sairiam, com opt-out e número morto descontados).

---

## 3. Fatia 0.3 — Listas finais e conferências

### 3.1 Endpoints

Legenda: **Plano** — `estrito` = chave ausente bloqueia (`plan_feature_strict`); `não estrito` = só `false` explícito bloqueia (`plan_feature` da 067, que também libera tudo se `quotas_enforced` estiver desligado); `—` = sem item. **Limite** — todo pedido já passa por `publicApi` dentro do `requireApiKey`; `config` = **mais** o balde `publicApiConfig`; `broadcast` = mais um balde de lançamento. **Idem** = aceita `Idempotency-Key`. **Muda** = muda comportamento de algo que existe.

#### Agente de IA (`ai_enabled` estrito em todos)

| Método e caminho                                  | Escopo        | Limite                    | `dry_run`  | Idem | Nasce desligado                      | Erros estáveis                                                                            | Muda |
| ------------------------------------------------- | ------------- | ------------------------- | ---------- | ---- | ------------------------------------ | ----------------------------------------------------------------------------------------- | ---- |
| `GET /api/v1/agent`                               | `agent:read`  | publicApi                 | —          | —    | —                                    | `not_configured`                                                                          | —    |
| `PATCH /api/v1/agent`                             | `agent:write` | config                    | não (P-14) | —    | —                                    | `not_configured`, `bad_request`, `invalid_reference` (handoff), `provider_error` (modelo) | —    |
| `GET /api/v1/agent/prompt-versions`               | `agent:read`  | publicApi                 | —          | —    | —                                    | —                                                                                         | —    |
| `POST /api/v1/agent/prompt-versions/{id}/restore` | `agent:write` | config                    | —          | —    | —                                    | `not_found`, `not_configured`                                                             | —    |
| `POST /api/v1/agent/test`                         | `agent:write` | config + `aiDraftAccount` | —          | —    | —                                    | `not_configured`, `provider_error`                                                        | —    |
| `GET /api/v1/knowledge/documents`                 | `agent:read`  | publicApi                 | —          | —    | —                                    | —                                                                                         | —    |
| `POST /api/v1/knowledge/documents`                | `agent:write` | config                    | —          | sim  | —                                    | `bad_request`, `quota_exceeded`, `unsafe_url` (URL)                                       | —    |
| `GET /api/v1/knowledge/documents/{id}`            | `agent:read`  | publicApi                 | —          | —    | —                                    | `not_found`                                                                               | —    |
| `PATCH /api/v1/knowledge/documents/{id}`          | `agent:write` | config                    | —          | —    | —                                    | `not_found`, `bad_request`                                                                | —    |
| `DELETE /api/v1/knowledge/documents/{id}`         | `agent:write` | config                    | —          | —    | —                                    | `not_found`                                                                               | —    |
| `POST /api/v1/knowledge/documents/{id}/reindex`   | `agent:write` | config                    | —          | —    | —                                    | `not_found`, `not_configured` (sem embeddings)                                            | —    |
| `POST /api/v1/knowledge/search`                   | `agent:read`  | config (P-15)             | —          | —    | —                                    | `bad_request`                                                                             | —    |
| `GET /api/v1/agent/tools`                         | `agent:read`  | publicApi                 | —          | —    | —                                    | `not_configured`                                                                          | —    |
| `PATCH /api/v1/agent/tools`                       | `agent:write` | config                    | —          | —    | ferramentas nascem desligadas (já é) | `unknown_tool`, `invalid_reference`, `not_configured`                                     | —    |
| `GET /api/v1/agent/examples`                      | `agent:read`  | publicApi                 | —          | —    | —                                    | —                                                                                         | —    |
| `POST /api/v1/agent/examples`                     | `agent:write` | config                    | —          | sim  | candidato, não aprovado              | `bad_request`                                                                             | —    |
| `PATCH /api/v1/agent/examples/{id}`               | `agent:write` | config                    | —          | —    | —                                    | `not_found`, `invalid_state`                                                              | —    |
| `DELETE /api/v1/agent/examples/{id}`              | `agent:write` | config                    | —          | —    | —                                    | `not_found`                                                                               | —    |

#### Contatos (sem item de plano)

| Método e caminho                          | Escopo            | Limite    | `dry_run` | Idem | Nasce desligado | Erros estáveis                                          | Muda                                |
| ----------------------------------------- | ----------------- | --------- | --------- | ---- | --------------- | ------------------------------------------------------- | ----------------------------------- |
| `GET /api/v1/contacts`                    | `contacts:read`   | publicApi | —         | —    | —               | `bad_request` (data inválida)                           | **sim**: `updated_since`            |
| `POST /api/v1/contacts`                   | `contacts:write`  | publicApi | —         | sim  | —               | `quota_exceeded` (403), `bad_request`                   | só passa a aceitar a chave          |
| `PATCH /api/v1/contacts/{id}`             | `contacts:write`  | publicApi | —         | —    | —               | `not_found`, `bad_request`, `invalid_reference` (campo) | **sim**: `custom_fields`, `consent` |
| `DELETE /api/v1/contacts/{id}`            | `contacts:delete` | publicApi | —         | —    | —               | `not_found`                                             | novo                                |
| `POST /api/v1/contacts/{id}/tags`         | `contacts:write`  | publicApi | —         | —    | —               | `not_found`, `bad_request`                              | novo                                |
| `DELETE /api/v1/contacts/{id}/tags/{tag}` | `contacts:write`  | publicApi | —         | —    | —               | `not_found`                                             | novo                                |

#### Disparos (`broadcasts_enabled` não estrito em todos os novos)

| Método e caminho                        | Escopo                                                   | Limite                                                               | `dry_run`      | Idem | Nasce desligado              | Erros estáveis                                                                                         | Muda                                                 |
| --------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------- | -------------- | ---- | ---------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `GET /api/v1/broadcasts`                | `broadcasts:read`                                        | publicApi                                                            | —              | —    | —                            | `bad_request` (status)                                                                                 | novo                                                 |
| `GET /api/v1/broadcasts/{id}`           | `broadcasts:read` **ou** `broadcasts:send`               | publicApi                                                            | —              | —    | —                            | `not_found`                                                                                            | **sim**: aceita `broadcasts:read` (P-8)              |
| `POST /api/v1/broadcasts`               | `broadcasts:send`; com `draft: true`, `broadcasts:write` | publicApi + broadcast (sem `draft`) ou publicApiConfig (com `draft`) | só com `draft` | sim  | `draft` quando `draft: true` | `bad_request`, `channel_not_capable`, `template_waba_mismatch`, `account_blocked`, `quota_exceeded`    | **sim**: `draft`, `audience`; sem `draft` inalterado |
| `PATCH /api/v1/broadcasts/{id}`         | `broadcasts:write`                                       | publicApi + publicApiConfig                                          | sim            | —    | —                            | `not_found`, `invalid_state`, `staged_audience`, `bad_request`                                         | novo                                                 |
| `POST /api/v1/broadcasts/{id}/schedule` | `broadcasts:send`                                        | publicApi + broadcast                                                | sim            | sim  | —                            | `not_found`, `invalid_state`, `outside_send_window`, `bad_request` (data)                              | novo                                                 |
| `POST /api/v1/broadcasts/{id}/send`     | `broadcasts:send`                                        | publicApi + broadcast                                                | sim            | sim  | —                            | `not_found`, `invalid_state`, `outside_send_window`, `messaging_limit_exceeded`, `channel_not_capable` | novo                                                 |
| `POST /api/v1/broadcasts/{id}/cancel`   | `broadcasts:write`                                       | publicApi                                                            | —              | —    | —                            | `not_found`, `invalid_state`                                                                           | novo                                                 |
| `DELETE /api/v1/broadcasts/{id}`        | `broadcasts:write`                                       | publicApi                                                            | —              | —    | —                            | `not_found`, `invalid_state`                                                                           | novo                                                 |

#### Formulários (`forms_enabled` estrito em todos)

| Método e caminho                           | Escopo         | Limite    | `dry_run` | Idem | Nasce desligado | Erros estáveis                                                                 | Muda |
| ------------------------------------------ | -------------- | --------- | --------- | ---- | --------------- | ------------------------------------------------------------------------------ | ---- |
| `GET /api/v1/forms`                        | `forms:read`   | publicApi | —         | —    | —               | —                                                                              | novo |
| `POST /api/v1/forms`                       | `forms:write`  | config    | sim       | sim  | `draft`         | `bad_request`, `quota_exceeded`, `slug_taken`                                  | novo |
| `GET /api/v1/forms/{id}`                   | `forms:read`   | publicApi | —         | —    | —               | `not_found`                                                                    | novo |
| `PUT /api/v1/forms/{id}`                   | `forms:write`  | config    | sim       | —    | —               | `not_found`, `bad_request`, `validation_failed` (se publicado), `slug_taken`   | novo |
| `DELETE /api/v1/forms/{id}`                | `forms:delete` | config    | —         | —    | —               | `not_found`, `invalid_state` (publicado), `form_has_responses`                 | novo |
| `PUT /api/v1/forms/{id}/fields`            | `forms:write`  | config    | sim       | —    | —               | `not_found`, `bad_request`, `validation_failed`                                | novo |
| `POST /api/v1/forms/{id}/publish`          | `forms:write`  | config    | sim       | —    | —               | `not_found`, `invalid_state`, `validation_failed`                              | novo |
| `POST /api/v1/forms/{id}/unpublish`        | `forms:write`  | config    | —         | —    | —               | `not_found`, `invalid_state`                                                   | novo |
| `POST /api/v1/forms/{id}/archive`          | `forms:write`  | config    | —         | —    | —               | `not_found`, `invalid_state`                                                   | novo |
| `POST /api/v1/forms/{id}/restore`          | `forms:write`  | config    | —         | —    | volta a `draft` | `not_found`, `invalid_state`, `quota_exceeded`                                 | novo |
| `POST /api/v1/forms/{id}/duplicate`        | `forms:write`  | config    | sim       | sim  | `draft`         | `not_found`, `quota_exceeded`                                                  | novo |
| `GET /api/v1/forms/{id}/responses`         | `forms:read`   | publicApi | —         | —    | —               | `not_found`                                                                    | novo |
| `GET /api/v1/forms/{id}/responses/{rid}`   | `forms:read`   | publicApi | —         | —    | —               | `not_found`                                                                    | novo |
| `POST /api/v1/forms/{id}/responses/delete` | `forms:delete` | config    | —         | —    | —               | `not_found`, `bad_request`                                                     | novo |
| `POST /api/v1/forms/{id}/links`            | `forms:write`  | publicApi | —         | —    | —               | `not_found`, `invalid_state` (não publicado), `form_link_secret_missing` (503) | novo |
| `GET /api/v1/forms/schema`                 | `forms:read`   | publicApi | —         | —    | —               | —                                                                              | novo |

#### Automações (sem item de plano)

| Método e caminho                           | Escopo              | Limite    | `dry_run` | Idem | Nasce desligado                        | Erros estáveis                                              | Muda |
| ------------------------------------------ | ------------------- | --------- | --------- | ---- | -------------------------------------- | ----------------------------------------------------------- | ---- |
| `GET /api/v1/automations`                  | `automations:read`  | publicApi | —         | —    | —                                      | —                                                           | novo |
| `POST /api/v1/automations`                 | `automations:write` | config    | sim       | sim  | **inativa** (ignora `is_active`, P-16) | `bad_request`, `channel_not_in_account`, `unknown_template` | novo |
| `GET /api/v1/automations/{id}`             | `automations:read`  | publicApi | —         | —    | —                                      | `not_found`                                                 | novo |
| `PATCH /api/v1/automations/{id}`           | `automations:write` | config    | sim       | —    | não aceita `is_active`                 | `not_found`, `bad_request`, `validation_failed` (se ativa)  | novo |
| `DELETE /api/v1/automations/{id}`          | `automations:write` | config    | —         | —    | —                                      | `not_found`                                                 | novo |
| `POST /api/v1/automations/{id}/duplicate`  | `automations:write` | config    | —         | sim  | inativa (já é)                         | `not_found`                                                 | novo |
| `POST /api/v1/automations/{id}/activate`   | `automations:write` | config    | sim       | —    | —                                      | `not_found`, `validation_failed`                            | novo |
| `POST /api/v1/automations/{id}/deactivate` | `automations:write` | config    | —         | —    | —                                      | `not_found`                                                 | novo |
| `GET /api/v1/automations/schema`           | `automations:read`  | publicApi | —         | —    | —                                      | —                                                           | novo |

#### Fluxos (`flows_enabled` não estrito em todos)

| Método e caminho                     | Escopo        | Limite    | `dry_run` | Idem | Nasce desligado | Erros estáveis                                                   | Muda |
| ------------------------------------ | ------------- | --------- | --------- | ---- | --------------- | ---------------------------------------------------------------- | ---- |
| `GET /api/v1/flows`                  | `flows:read`  | publicApi | —         | —    | —               | —                                                                | novo |
| `POST /api/v1/flows`                 | `flows:write` | config    | sim       | sim  | `draft` (já é)  | `bad_request`, `unknown_template`, `channel_not_in_account`      | novo |
| `GET /api/v1/flows/{id}`             | `flows:read`  | publicApi | —         | —    | —               | `not_found`                                                      | novo |
| `PUT /api/v1/flows/{id}`             | `flows:write` | config    | sim       | —    | —               | `not_found`, `bad_request`, `validation_failed` (se ativo, P-11) | novo |
| `DELETE /api/v1/flows/{id}`          | `flows:write` | config    | —         | —    | —               | `not_found`                                                      | novo |
| `POST /api/v1/flows/{id}/activate`   | `flows:write` | config    | sim       | —    | —               | `not_found`, `validation_failed`                                 | novo |
| `POST /api/v1/flows/{id}/deactivate` | `flows:write` | config    | —         | —    | volta a `draft` | `not_found`                                                      | novo |
| `GET /api/v1/flows/{id}/runs`        | `flows:read`  | publicApi | —         | —    | —               | `not_found`                                                      | novo |
| `GET /api/v1/flows/templates`        | `flows:read`  | publicApi | —         | —    | —               | —                                                                | novo |
| `GET /api/v1/flows/schema`           | `flows:read`  | publicApi | —         | —    | —               | —                                                                | novo |

#### Catálogos de apoio (`account:read`, sem item de plano, só leitura)

`GET /api/v1/templates` (aprovados, filtrados pelo WABA do canal: `?channel_id=`), `GET /api/v1/tags`, `GET /api/v1/custom-fields`, `GET /api/v1/pipelines` (com etapas), `GET /api/v1/members` (só `user_id`, nome e papel; sem e-mail). Todos `publicApi`, sem `dry_run`, sem chave de idempotência, erro só `bad_request`.

Códigos de erro: todos em **minúsculas com sublinhado**, como os de hoje (`respond.ts:20-28`). Os da rota interna de formulário (`QUOTA_EXCEEDED`, `FORM_HAS_RESPONSES`, `INVALID_STATE`, `INVALID_FORM`, `SLUG_TAKEN`) são traduzidos no adaptador v1. `validation_failed` sempre traz `issues: [{ path, message, severity? }]` (o formato de `automations/validate.ts:34` e `flows/validate.ts:34`).

### 3.2 Ferramentas MCP

Categorias e opt-ins como em `mcp-server/src/toolsets.ts` (sessão paralela): `read` sempre; `write` ← `ZAPCRM_ENABLE_WRITES`; `config` ← `ZAPCRM_ENABLE_CONFIG`; `delete` ← `ZAPCRM_ENABLE_DELETES`; `broadcast` ← `ZAPCRM_ENABLE_BROADCASTS`. **Confirm** = exige `confirm: true` e leva `destructiveHint`. **Nome** = exige `expected_name` igual ao nome lido (o MCP faz o `GET` antes e compara; sem campo novo na API).

| Ferramenta                   | Conjunto    | Categoria | Confirm                           | Nome                     | Endpoint                                      |
| ---------------------------- | ----------- | --------- | --------------------------------- | ------------------------ | --------------------------------------------- |
| `whoami`                     | core        | read      | —                                 | —                        | `GET /me`                                     |
| `list_contacts`              | core        | read      | —                                 | —                        | `GET /contacts`                               |
| `get_contact`                | core        | read      | —                                 | —                        | `GET /contacts/{id}`                          |
| `list_conversations`         | core        | read      | —                                 | —                        | `GET /conversations`                          |
| `get_conversation`           | core        | read      | —                                 | —                        | `GET /conversations/{id}`                     |
| `list_messages`              | core        | read      | —                                 | —                        | `GET /conversations/{id}/messages`            |
| `get_broadcast`              | core        | read      | —                                 | —                        | `GET /broadcasts/{id}`                        |
| `send_message`               | core        | write     | —                                 | —                        | `POST /messages`                              |
| `create_contact`             | core        | write     | —                                 | —                        | `POST /contacts`                              |
| `update_contact`             | core        | write     | —                                 | —                        | `PATCH /contacts/{id}`                        |
| `send_broadcast`             | core        | broadcast | sim (já é)                        | —                        | `POST /broadcasts`                            |
| `list_templates`             | (P-17)      | read      | —                                 | —                        | `GET /templates`                              |
| `list_tags`                  | (P-17)      | read      | —                                 | —                        | `GET /tags`                                   |
| `list_custom_fields`         | (P-17)      | read      | —                                 | —                        | `GET /custom-fields`                          |
| `list_pipelines`             | (P-17)      | read      | —                                 | —                        | `GET /pipelines`                              |
| `list_members`               | (P-17)      | read      | —                                 | —                        | `GET /members`                                |
| `add_contact_tags`           | contacts    | write     | —                                 | —                        | `POST /contacts/{id}/tags`                    |
| `remove_contact_tag`         | contacts    | write     | —                                 | —                        | `DELETE /contacts/{id}/tags/{tag}`            |
| `set_contact_consent`        | contacts    | write     | —                                 | —                        | `PATCH /contacts/{id}` (`consent`)            |
| `delete_contact`             | contacts    | delete    | sim                               | nome ou telefone         | `DELETE /contacts/{id}`                       |
| `list_broadcasts`            | broadcasts  | read      | —                                 | —                        | `GET /broadcasts`                             |
| `create_broadcast_draft`     | broadcasts  | write     | —                                 | —                        | `POST /broadcasts` (`draft: true`)            |
| `update_broadcast_draft`     | broadcasts  | write     | —                                 | —                        | `PATCH /broadcasts/{id}`                      |
| `cancel_broadcast`           | broadcasts  | write     | —                                 | —                        | `POST /broadcasts/{id}/cancel`                |
| `delete_broadcast_draft`     | broadcasts  | delete    | sim                               | sim                      | `DELETE /broadcasts/{id}`                     |
| `schedule_broadcast`         | broadcasts  | broadcast | sim                               | —                        | `POST /broadcasts/{id}/schedule`              |
| `send_broadcast_draft`       | broadcasts  | broadcast | sim                               | —                        | `POST /broadcasts/{id}/send`                  |
| `list_forms`                 | forms       | read      | —                                 | —                        | `GET /forms`                                  |
| `get_form`                   | forms       | read      | —                                 | —                        | `GET /forms/{id}`                             |
| `get_form_schema`            | forms       | read      | —                                 | —                        | `GET /forms/schema` (também _resource_)       |
| `list_form_responses`        | forms       | read      | —                                 | —                        | `GET /forms/{id}/responses`                   |
| `get_form_response`          | forms       | read      | —                                 | —                        | `GET /forms/{id}/responses/{rid}`             |
| `create_form`                | forms       | config    | —                                 | —                        | `POST /forms`                                 |
| `update_form`                | forms       | config    | —                                 | —                        | `PUT /forms/{id}`                             |
| `update_form_fields`         | forms       | config    | —                                 | —                        | `PUT /forms/{id}/fields`                      |
| `publish_form`               | forms       | config    | sim                               | —                        | `POST /forms/{id}/publish`                    |
| `unpublish_form`             | forms       | config    | —                                 | —                        | `POST /forms/{id}/unpublish`                  |
| `archive_form`               | forms       | config    | —                                 | —                        | `POST /forms/{id}/archive`                    |
| `restore_form`               | forms       | config    | —                                 | —                        | `POST /forms/{id}/restore`                    |
| `duplicate_form`             | forms       | config    | —                                 | —                        | `POST /forms/{id}/duplicate`                  |
| `create_form_link`           | forms       | write     | —                                 | —                        | `POST /forms/{id}/links`                      |
| `delete_form`                | forms       | delete    | sim                               | sim                      | `DELETE /forms/{id}`                          |
| `delete_form_responses`      | forms       | delete    | sim                               | nome do formulário       | `POST /forms/{id}/responses/delete`           |
| `list_automations`           | automations | read      | —                                 | —                        | `GET /automations`                            |
| `get_automation`             | automations | read      | —                                 | —                        | `GET /automations/{id}`                       |
| `get_automation_schema`      | automations | read      | —                                 | —                        | `GET /automations/schema` (também _resource_) |
| `create_automation`          | automations | config    | —                                 | —                        | `POST /automations`                           |
| `update_automation`          | automations | config    | —                                 | —                        | `PATCH /automations/{id}`                     |
| `duplicate_automation`       | automations | config    | —                                 | —                        | `POST /automations/{id}/duplicate`            |
| `activate_automation`        | automations | config    | sim                               | —                        | `POST /automations/{id}/activate`             |
| `deactivate_automation`      | automations | config    | —                                 | —                        | `POST /automations/{id}/deactivate`           |
| `delete_automation`          | automations | delete    | sim                               | sim                      | `DELETE /automations/{id}`                    |
| `list_flows`                 | flows       | read      | —                                 | —                        | `GET /flows`                                  |
| `get_flow`                   | flows       | read      | —                                 | —                        | `GET /flows/{id}`                             |
| `list_flow_runs`             | flows       | read      | —                                 | —                        | `GET /flows/{id}/runs`                        |
| `list_flow_templates`        | flows       | read      | —                                 | —                        | `GET /flows/templates`                        |
| `get_flow_schema`            | flows       | read      | —                                 | —                        | `GET /flows/schema` (também _resource_)       |
| `create_flow`                | flows       | config    | —                                 | —                        | `POST /flows`                                 |
| `update_flow`                | flows       | config    | —                                 | —                        | `PUT /flows/{id}`                             |
| `activate_flow`              | flows       | config    | sim                               | —                        | `POST /flows/{id}/activate`                   |
| `deactivate_flow`            | flows       | config    | —                                 | —                        | `POST /flows/{id}/deactivate`                 |
| `delete_flow`                | flows       | delete    | sim                               | sim                      | `DELETE /flows/{id}`                          |
| `get_agent`                  | agent       | read      | —                                 | —                        | `GET /agent`                                  |
| `list_prompt_versions`       | agent       | read      | —                                 | —                        | `GET /agent/prompt-versions`                  |
| `list_knowledge_documents`   | agent       | read      | —                                 | —                        | `GET /knowledge/documents`                    |
| `get_knowledge_document`     | agent       | read      | —                                 | —                        | `GET /knowledge/documents/{id}`               |
| `search_knowledge`           | agent       | read      | —                                 | —                        | `POST /knowledge/search`                      |
| `get_agent_tools`            | agent       | read      | —                                 | —                        | `GET /agent/tools`                            |
| `list_agent_examples`        | agent       | read      | —                                 | —                        | `GET /agent/examples`                         |
| `update_agent`               | agent       | config    | quando liga `auto_reply_enabled`  | —                        | `PATCH /agent`                                |
| `restore_prompt_version`     | agent       | config    | —                                 | —                        | `POST /agent/prompt-versions/{id}/restore`    |
| `test_agent`                 | agent       | config    | —                                 | —                        | `POST /agent/test`                            |
| `create_knowledge_document`  | agent       | config    | —                                 | —                        | `POST /knowledge/documents`                   |
| `update_knowledge_document`  | agent       | config    | —                                 | —                        | `PATCH /knowledge/documents/{id}`             |
| `reindex_knowledge_document` | agent       | config    | —                                 | —                        | `POST /knowledge/documents/{id}/reindex`      |
| `update_agent_tools`         | agent       | config    | quando liga ferramenta de escrita | —                        | `PATCH /agent/tools`                          |
| `create_agent_example`       | agent       | config    | —                                 | —                        | `POST /agent/examples`                        |
| `update_agent_example`       | agent       | config    | —                                 | —                        | `PATCH /agent/examples/{id}` (aprovar é aqui) |
| `delete_knowledge_document`  | agent       | delete    | sim                               | título                   | `DELETE /knowledge/documents/{id}`            |
| `delete_agent_example`       | agent       | delete    | sim                               | — (exemplo não tem nome) | `DELETE /agent/examples/{id}`                 |

Total: 11 do `core` atual + 5 catálogos + 71 novas = **87 ferramentas** com `all`. `update_agent_prompt` da SPEC §5.3 vira `update_agent` (um endpoint, uma ferramenta; o prompt é um dos campos). Se o mantenedor preferir manter o nome, ela pode ser um atalho que manda só `system_prompt`.

Confirmação condicional (`update_agent`, `update_agent_tools`): o MCP decide pelo corpo — se o pedido liga `auto_reply_enabled` ou habilita uma ferramenta de escrita (as de `TOOL_KEYS`, `src/lib/ai/tools/types.ts:172`, que passam por `guardWrite`), exige `confirm`; senão, não.

### 3.3 Viabilidade dos endpoints `…/schema` (M-6)

| Fonte citada na SPEC                  | O que tem                                                                                                                         | Dá para gerar JSON Schema?                                                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/lib/automations/trigger-meta.ts` | `TRIGGER_META: Record<AutomationTriggerType, { label, pillClass }>` (`:10-47`): rótulo e cor, **nenhum campo**                    | Não. Serve só para a lista de tipos                                                                                                  |
| `src/lib/automations/validate.ts`     | `switch (step.step_type)` com 13 casos (`:136-281`) e checagens imperativas (texto, limites da Meta, janela, capacidade de canal) | Não. É código, não declaração                                                                                                        |
| `src/lib/flows/types.ts`              | Interfaces TS por nó (`:25-195`) e gatilho (`:201-220`)                                                                           | Só com gerador de build (`ts-json-schema-generator`) — dependência nova, e não captura as regras de `flows/validate.ts` (858 linhas) |
| `src/lib/forms/types.ts`              | `FIELD_TYPES` como `const` (`:19-36`), interfaces                                                                                 | Lista de tipos sim; campos não                                                                                                       |
| `zod` no app                          | **Não existe** (só no `mcp-server/`)                                                                                              | —                                                                                                                                    |

**Conclusão: tabela escrita à mão, com teste de paridade.** Proposta concreta:

- `src/lib/automations/schema.ts`, `src/lib/flows/schema.ts`, `src/lib/forms/schema.ts` exportando objetos JSON Schema (draft 2020-12) como `const`.
- **Paridade de tipos em tempo de compilação**: `export const STEP_SCHEMAS = { … } satisfies Record<AutomationStepType, JsonSchema>` (idem `AutomationTriggerType`, `FlowNodeType`, `FieldType`). Tipo novo na união sem entrada no esquema quebra o `typecheck` — é o mesmo truque que `TRIGGER_META` já usa.
- **Paridade de conteúdo em teste** (`schema.test.ts` ao lado): (1) cada esquema traz um `examples[0]` válido, e o teste roda o exemplo pelo validador real (`validateStepsForActivation`, `validateTriggerForActivation`, `validateFlowForActivation`, `validateFormForPublish`) e exige zero bloqueios; (2) para cada `required` do esquema, apagar o campo do exemplo faz o validador apontar um `issue` naquele `path`. O teste pega campo obrigatório que o esquema esqueceu de declarar ou declarou à toa.
- Limites da Meta (botões, linhas de lista, tamanhos) entram como `maxItems`/`maxLength` lidos das mesmas constantes que o validador usa, nunca números repetidos.
- Regras que dependem do estado da conta (capacidade do canal, etiqueta existe) ficam fora do esquema e são ditas na `description`: só o `dry_run` as confere.

### 3.4 Catálogo de planos do `vn` (lido em 2026-12-03)

`platform_settings.quotas_enforced = true`.

| Plano                | Contas | Com override | Chaves ativas | `ai_enabled` | `api_v1_enabled` | `flows_enabled` | `broadcasts_enabled` | `forms_enabled` |
| -------------------- | ------ | ------------ | ------------- | ------------ | ---------------- | --------------- | -------------------- | --------------- |
| Grátis               | 3      | 0            | 0             | true         | false            | true            | true                 | true            |
| Inicial              | 1      | 0            | 0             | true         | ausente          | ausente         | ausente              | **false**       |
| Valen Ranch Personal | 1      | 1            | 0             | true         | true             | true            | true                 | true            |
| VN Personal          | 1      | 1            | **1**         | true         | false            | ausente         | true                 | true            |
| Essencial            | 0      | 0            | 0             | false        | true             | false           | true                 | false           |
| Profissional         | 0      | 0            | 0             | true         | true             | true            | true                 | true            |

Overrides (só chaves de recurso): Valen Ranch Personal `{ forms: 3, contacts: 150, forms_enabled: true, form_upload_mb: 100, form_responses_month: 200 }`; VN Personal `{ contact_portal_enabled: true }` (status `past_due`). A única chave ativa tem `ingest:write`, `contacts:write`, `contacts:read`, `messages:read`, `messages:send`; último uso em 2026-11-25. Há uma segunda chave, revogada.

Efeito de M-12 hoje: `ai_enabled` estrito não corta nenhuma conta; `flows_enabled` e `broadcasts_enabled` não estritos não cortam nenhuma (ausente libera; o `false` está só no Essencial, sem conta); `forms_enabled` estrito corta a conta do plano Inicial — igual ao painel. Diferença com o §3 da SPEC: lá diz "nenhum override"; hoje há **dois**.

### 3.5 Migrações

- `ls supabase/migrations/`: `…108_ai_tuning.sql`, `110_ai_agent_hardening.sql`, `111_ai_configs_secret_columns.sql`, `112_secret_columns_whatsapp_webhooks.sql`. **109 livre**, como a SPEC espera. A próxima livre depois dela é **113**.
- A F4 precisa de migração própria (P-3). Não juntar à 109: a 109 é da idempotência e outra sessão a escreve agora.

---

## 4. Propostas de ajuste à SPEC

| #    | Proposta                                                                                                                                                                                                                                                                                                                                                                                                                                           | Motivo                                                                                                                                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-1  | **§5.1**: escrever que `requireApiKey` entrega `service_role` e que o serviço filtra por `account_id` em todo `UPDATE`/`DELETE` por id, não só nas leituras. Acrescentar na F1 o filtro por conta na adoção de rascunho (`broadcast-dispatch.ts:694-712` e `:1403-1409`)                                                                                                                                                                           | Hoje a adoção confia na RLS; com a chave, um id de outra conta seria adotado (1.5)                                                                    |
| P-2  | **§5.1**: trocar `(db, accountId, actor, input)` por `(ctx: ServiceCtx, input)` com `dryRun` em `ctx`, e fixar o formato `ServiceError` da seção 1.2                                                                                                                                                                                                                                                                                               | O `dry_run` (M-5) precisa atravessar o serviço; um objeto evita mudar a assinatura de todas as funções quando surgir outro campo                      |
| P-3  | **Migração 113 na F4** (formulários): `form_fields_replace_for_account(p_account_id, p_form_id, p_fields)` e `form_responses_delete_for_account(p_account_id, p_form_id, p_ids)`, `SECURITY DEFINER`, `REVOKE … FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE … TO service_role`, com `WHERE account_id = p_account_id` no lugar de `is_account_member`. As RPCs atuais ficam para o painel. Atualizar a linha "Migração" do cabeçalho da SPEC | As duas atuais recusam `service_role` (`auth.uid()` nulo); conferido no `vn`                                                                          |
| P-4  | **§3**: atualizar o fato de `plan-gate.ts` (o cabeçalho de `src/lib/ai/plan-gate.ts` ainda diz que não está ligado, mas 15 rotas de `/api/ai/**`, o `tuningGuard` e o auto-reply o chamam) e o do catálogo (há 2 overrides, não zero)                                                                                                                                                                                                              | Fato desatualizado na SPEC e no código                                                                                                                |
| P-5  | **§5.2 (Quota)**: `quota_exceeded` com **HTTP 403** e `details: { metric, used, limit }` em toda a `/api/v1`, em vez de `402/409`                                                                                                                                                                                                                                                                                                                  | Já é contrato público com 403 (`docs/public-api.md:185`, `:404`, `:736`)                                                                              |
| P-6  | **§4.8 (Atividade)**: para **contato**, aceitar que criar, editar e apagar pela API apareçam como `system` (o gatilho da 084 decide) e registrar só o que o app grava à mão (opt-in/out, etiquetas) com ator `api`. Alternativa (mais cara): RPCs de escrita de contato que fazem `set_config('app.api_key_id', …, true)` e o `log_account_activity` ler esse valor — migração e mudança de gatilho                                                | O gatilho não tem como saber da chave; a ingestão de contato já sai como `system` hoje, não é regressão                                               |
| P-7  | **§4.3**: `GET /contacts` já tem `?search=` e `?tag=`; o único filtro novo é `updated_since`. Manter `search` (não criar `q`)                                                                                                                                                                                                                                                                                                                      | `q` duplicaria `search`, que já é contrato                                                                                                            |
| P-8  | **§4.4**: `GET /broadcasts/{id}` passa a aceitar `broadcasts:read` **ou** `broadcasts:send`; e a F1 cria `requireApiKeyAny(request, scopes[])`                                                                                                                                                                                                                                                                                                     | Hoje exige `broadcasts:send` (`[id]/route.ts:19`): uma chave só de leitura não leria o disparo. Tirar o `send` quebraria quem já usa                  |
| P-9  | **§4.4 (Audiência)**: com `draft: true`, aceitar `audience` por filtro (`all`, `tags`, `custom_field`) **ou** `recipients: [{ to }]` **sem** `params` por destinatário (variáveis vêm de `template_variables`, o mapa do assistente). `params` por destinatário fica só no `POST` imediato atual. Não aceitar `staged` nem `csv` pela API                                                                                                          | O rascunho guarda filtro + um mapa de variáveis; não há onde guardar parâmetro por pessoa                                                             |
| P-10 | **§4.4 (`cancel`)**: na atividade, reusar `broadcast.canceled` (já está no catálogo) para o desagendamento; limpar `scheduled_at` e `scheduled_timezone`; desagendar a variante B junto, A primeiro                                                                                                                                                                                                                                                | Seção 2.2                                                                                                                                             |
| P-11 | **§4.6**: `PUT /flows/{id}` num fluxo **ativo** valida o grafo (`validateFlowForActivation`) e recusa com `validation_failed`; inativo aceita incompleto. Também padronizar **422** para `validation_failed` em automação e fluxo na v1 (hoje a rota interna de automação usa 400 e a de fluxo 422)                                                                                                                                                | Hoje um `PUT` quebra um fluxo ativo sem aviso (`[id]/route.ts:247-268`); pela API, um assistente faria isso com facilidade                            |
| P-12 | **§4.4**: `PATCH` em `scheduled` só se mantiver o estado (não troca audiência `staged`) e **`send` não aceita `scheduled`** — para mandar agora um agendado, `cancel` e depois `send`                                                                                                                                                                                                                                                              | Evita uma terceira transição concorrente com o cron (`scheduled → sending` fora do claim)                                                             |
| P-13 | **Registrar como pendência (Q-9)**: o `POST /broadcasts` imediato atual não confere janela de horário, opt-out nem cota da Meta, não grava `broadcast_audit_log` e tem só o limite `publicApi`. M-11 mantém o comportamento; a lacuna fica escrita                                                                                                                                                                                                 | Seção 2.3. Corrigir mudaria o contrato de quem já integra                                                                                             |
| P-14 | **§4.8 (`dry_run`)**: dizer que `dry_run` não vale para contatos nem para o agente (o `PATCH /agent` só valida campo; o efeito de mudar modelo é a chamada ao provedor, que não se simula), e que a **quota não é testada** em `dry_run` (o gatilho só roda no `INSERT`)                                                                                                                                                                           | Evita prometer o que não dá para cumprir                                                                                                              |
| P-15 | **§4.2**: `POST /knowledge/search` no balde `publicApiConfig`, não `publicApi`                                                                                                                                                                                                                                                                                                                                                                     | Gera embedding com a chave da conta (gasta dinheiro do cliente), como o `agent/test`                                                                  |
| P-16 | **§4.6 / §4.8**: `POST /automations` ignora (ou recusa com 400) `is_active`; `PATCH /automations/{id}` não aceita `is_active` (ativar é `…/activate`). Recomendo **recusar** com 400 `bad_request` para o cliente não achar que ativou                                                                                                                                                                                                             | A rota interna aceita `is_active: true` na criação (`route.ts:181`) e no `PATCH`; M-4 exige que ligar seja chamada à parte                            |
| P-17 | **§5.3 (Conjuntos)**: onde moram as 5 ferramentas de catálogo (`account:read`). Recomendo registrá-las quando **qualquer** conjunto além do `core` estiver ligado (a ferramenta declara `toolsets: [...]` e entra se um deles estiver ativo). Alternativa: `core` (muda instalação existente de 11 para 16 ferramentas, que falham com 403 sem `account:read`)                                                                                     | `automations`, `flows`, `broadcasts` e `agent` precisam de ids de etiqueta, campo, funil e template; `toolsets.ts` hoje dá uma casa só por ferramenta |
| P-18 | **§5.3 (Ferramentas)**: `update_agent_prompt` vira `update_agent` (uma por endpoint); a lista final é a da seção 3.2 (87 com `all`)                                                                                                                                                                                                                                                                                                                | A SPEC pede "uma por linha das tabelas do §4"                                                                                                         |
| P-19 | **§4.2 (`PATCH /agent`)**: sem configuração (`ai_configs` ausente) devolve 409 `not_configured`; a API **não cria** a configuração (exigiria chave, M-7)                                                                                                                                                                                                                                                                                           | O `POST /api/ai/config` interno é um upsert que exige chave                                                                                           |
| P-20 | **§4.5**: `DELETE /forms/{id}` mantém a regra do painel (não apaga publicado; com respostas devolve 409 `form_has_responses` com a contagem). Apagar tudo = `responses/delete` e depois `DELETE`. O link (`…/links`) usa a origem pública do deploy (`resolveRequestOrigin` / `NEXT_PUBLIC_SITE_URL`), não `originOf(request)`                                                                                                                     | Regra em `[id]/route.ts:127-136`; a origem da requisição de API pode ser um proxy ou o próprio servidor MCP                                           |
| P-21 | **§4.8 (Atividade)**: ampliar o catálogo (seção 1.4) e passar o **nome** da chave para `actor_name`                                                                                                                                                                                                                                                                                                                                                | Sem as ações, `recordActivity` descarta o evento em silêncio; "API (uuid)" não diz nada ao dono da conta                                              |
| P-22 | **§4.8 (`Idempotency-Key`)**: o servidor **ignora** o cabeçalho onde não o honra; em `send`/`schedule`, a comparação de corpo inclui o id do caminho; repetição com a primeira ainda em curso devolve 409 `idempotency_key_in_progress`                                                                                                                                                                                                            | O cliente MCP manda a chave em todo `POST/PUT/PATCH/DELETE` (nota da sessão do `mcp-server`); seção 2.4                                               |
| P-23 | **§7 (Fases)**: ordem recomendada F1 → F2 (contatos + catálogos) → F4 (formulários, com a 113) → F3 (agente) → F5 (automações) → F6 (fluxos) → F7 (disparos) → F8                                                                                                                                                                                                                                                                                  | Do menos ao mais arriscado (seção 1.6); F3 não está bloqueada (SPEC 089 concluída)                                                                    |
| P-24 | **Validação local**: acrescentar `npm --prefix mcp-server test` à cadeia do `AGENTS.md` e `mcp-server/dist` ao `.prettierignore` da raiz                                                                                                                                                                                                                                                                                                           | Vem da nota da sessão do `mcp-server`; sem isso a §8 ("teste de registro do MCP") não roda na validação obrigatória                                   |
| P-25 | **§4.4 (erros)**: na v1, a cota de 24 h da Meta (`assertFitsQuota`, `broadcast-dispatch.ts:505-513`, hoje `quota_exceeded` **409**) sai como `messaging_limit_exceeded` 409                                                                                                                                                                                                                                                                        | O mesmo código `quota_exceeded` já significa quota de **plano** com 403 na API pública; dois sentidos para um código confundem quem integra           |

### Decidido em 2026-12-03

O mantenedor aprovou as 25 propostas, todas incorporadas na SPEC 090. Desfecho das seis que dependiam de decisão:

- **P-6**: atividade de contato pela API fica como `system` (é o gatilho da 084 que registra). O ator `api` vale só no que o app grava à mão (opt-in, opt-out, etiquetas). Sem migração; a alternativa ficou na SPEC como Q-10.
- **P-9**: rascunho **sem** parâmetro por destinatário; as variáveis vêm de `template_variables`.
- **P-12**: `send` não aceita `scheduled`. Para mandar agora um agendado, `cancel` e depois `send`.
- **P-16**: `is_active` na criação ou no `PATCH` de automação é **recusado** com 400 `bad_request`.
- **P-17**: as 5 ferramentas de catálogo entram quando **qualquer** conjunto além do `core` estiver ligado.
- **P-3**: migração **113**, na F4, com `form_fields_replace_for_account` e `form_responses_delete_for_account`, só para `service_role`.
