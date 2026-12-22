# Agentes de IA — Anexo A: SQL literal das migrações

> **O que é.** A cópia literal, em ordem de aplicação, das 16 migrações de banco da feature de Agentes de IA do ZAP CRM BR, mais o índice que diz qual definição de cada função vale no fim e de que objetos de fora elas dependem.
>
> **Para que serve.** Reconstruir o banco em outro projeto sem abrir o repositório de origem. **Quando pular:** se você só quer entender o desenho, leia a seção 8 de [`agentes-ia-referencia.md`](./agentes-ia-referencia.md) e a seção 6 de [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md); volte aqui na hora de escrever as suas migrações.
>
> **Situação.** `[implementado e verificado]` quanto ao **texto**: cada bloco abaixo é o arquivo de `supabase/migrations/` copiado por script, sem edição, no commit `2043a73` (2026-11-30), e comparado de novo com a origem em 2026-11-30 sobre o commit `93b047d` e em 2026-12-22 sobre o commit `09624b1` (as correções do código de origem, SPEC 092, não criaram migração: os 16 blocos continuam idênticos). Depois disso, um comentário da migração 030 (linha 99 do arquivo) passou a citar o ZAP CRM BR pelo nome; o bloco foi atualizado junto e segue idêntico à origem (`scripts/verificar-anexos.mjs`). A única normalização foi o fim de linha de dois arquivos (102 e 111 estavam em CRLF e saíram em LF). `[implementado, não verificado nesta revisão]` quanto ao **banco**: o banco de produção do projeto original **não foi consultado**. Este anexo diz o que as migrações mandam fazer, não o que está aplicado em algum banco.
>
> **Conjunto.** [`agentes-ia-referencia.md`](./agentes-ia-referencia.md) (por onde começar) · [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md) (como cada peça funciona) · Anexo A (este) · [`agentes-ia-anexo-b-codigo.md`](./agentes-ia-anexo-b-codigo.md) (código literal) · [`agents-ai-components-architecture.md`](./agents-ai-components-architecture.md) (interface).

---

## Sumário

- [Como usar este anexo](#como-usar-este-anexo)
- [Ordem de dependência e de deploy](#ordem-de-dependência-e-de-deploy)
- [Índice de estado final](#índice-de-estado-final)
- [O que vem de fora destas migrações](#o-que-vem-de-fora-destas-migrações)
- [O que é do CRM](#o-que-é-do-crm)
- [Limitações conhecidas do SQL](#limitações-conhecidas-do-sql)
- [A.1 Base: configuração, vaga, base de conhecimento, uso (029 a 033)](#a1-base-configuração-vaga-base-de-conhecimento-uso-029-a-033)
  - [A.1.1 `supabase/migrations/029_ai_reply.sql`](#a11-supabasemigrations029_ai_replysql)
  - [A.1.2 `supabase/migrations/030_ai_knowledge.sql`](#a12-supabasemigrations030_ai_knowledgesql)
  - [A.1.3 `supabase/migrations/031_ai_reply_slot_grant.sql`](#a13-supabasemigrations031_ai_reply_slot_grantsql)
  - [A.1.4 `supabase/migrations/032_fix_ai_knowledge_membership.sql`](#a14-supabasemigrations032_fix_ai_knowledge_membershipsql)
  - [A.1.5 `supabase/migrations/033_ai_reply_polish.sql`](#a15-supabasemigrations033_ai_reply_polishsql)
- [A.2 OpenRouter, fontes, recuperação híbrida, ferramentas (102 a 105)](#a2-openrouter-fontes-recuperação-híbrida-ferramentas-102-a-105)
  - [A.2.1 `supabase/migrations/102_ai_openrouter_prompt_versions.sql`](#a21-supabasemigrations102_ai_openrouter_prompt_versionssql)
  - [A.2.2 `supabase/migrations/103_ai_knowledge_sources.sql`](#a22-supabasemigrations103_ai_knowledge_sourcessql)
  - [A.2.3 `supabase/migrations/104_ai_knowledge_hybrid.sql`](#a23-supabasemigrations104_ai_knowledge_hybridsql)
  - [A.2.4 `supabase/migrations/104b_ai_knowledge_drop_legacy_rpcs.sql`](#a24-supabasemigrations104b_ai_knowledge_drop_legacy_rpcssql)
  - [A.2.5 `supabase/migrations/105_ai_tools_config.sql`](#a25-supabasemigrations105_ai_tools_configsql)
- [A.3 Auditoria, ferramenta HTTP, ajuste do agente (106 a 108)](#a3-auditoria-ferramenta-http-ajuste-do-agente-106-a-108)
  - [A.3.1 `supabase/migrations/106_ai_tool_calls.sql`](#a31-supabasemigrations106_ai_tool_callssql)
  - [A.3.2 `supabase/migrations/107_ai_custom_tools.sql`](#a32-supabasemigrations107_ai_custom_toolssql)
  - [A.3.3 `supabase/migrations/108_ai_tuning.sql`](#a33-supabasemigrations108_ai_tuningsql)
- [A.4 Endurecimento (110 a 112)](#a4-endurecimento-110-a-112)
  - [A.4.1 `supabase/migrations/110_ai_agent_hardening.sql`](#a41-supabasemigrations110_ai_agent_hardeningsql)
  - [A.4.2 `supabase/migrations/111_ai_configs_secret_columns.sql`](#a42-supabasemigrations111_ai_configs_secret_columnssql)
  - [A.4.3 `supabase/migrations/112_secret_columns_whatsapp_webhooks.sql`](#a43-supabasemigrations112_secret_columns_whatsapp_webhookssql)

---

## Como usar este anexo

1. **Não aplique os 16 arquivos como estão num projeto novo.** Eles contam uma história: três funções foram escritas, tiveram uma falha de segurança corrigida e depois foram reescritas ou removidas. Num projeto novo, escreva as suas migrações com o **estado final** de cada objeto (tabela do [índice](#índice-de-estado-final)) e descarte as versões intermediárias.
2. **Os números são do projeto original.** Reagrupe numa sequência própria. A 109 não existe como arquivo neste conjunto.
3. **Troque o que é do CRM** ([lista](#o-que-é-do-crm)) e providencie o que vem de fora ([lista](#o-que-vem-de-fora-destas-migrações)).
4. **Leia os cabeçalhos.** O comentário no topo de cada migração explica a decisão e, nas de correção, descreve o ataque. É a parte que mais vale para quem porta.
5. **Mantenha o hábito do bloco final.** Da 103 em diante, cada migração termina com um bloco que confere privilégios e estrutura e lança `RAISE EXCEPTION ... USING ERRCODE = '55006'` se algo não ficou como deveria (a 105 confere sem o código de erro; 029 a 033 e 102 não têm bloco).

## Ordem de dependência e de deploy

A ordem numérica é a ordem de aplicação. As dependências que não são óbvias:

| Migração | Precisa de                                                                      | Relação com o código                                                                                                                               |
| -------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 103      | 030; e, de fora, `plan_limit` e `account_usage_counters`                        | Antes do código: as rotas da base selecionam as colunas novas                                                                                      |
| 104      | 103                                                                             | Antes do código que chama a função híbrida                                                                                                         |
| 104b     | 104, **e o código que usa a híbrida já em produção**                            | **Depois do código.** Aplicada antes, a recuperação falha em silêncio e o agente responde sem a base                                               |
| 105      | 029, 033                                                                        | Antes ou depois: `loadAiConfig` relê sem `tools_config` se a coluna não existir (`src/lib/ai/config.ts:36-43`)                                     |
| 106      | 029; e, de fora, `plan_limit`, `account_usage_counters`, `account_activity_log` | Antes de ligar qualquer ferramenta                                                                                                                 |
| 110      | 103, 106, 107, 108; e, de fora, `deals`                                         | Junto com o código da mesma entrega: `match_ai_examples` passa a exigir administrador na sessão, e o código passa a chamá-la com service role      |
| 111      | 102 e 105 (o `GRANT` por coluna cita colunas criadas nelas)                     | **Depois do código** que lê as chaves com service role. Aplicada com o código antigo, toda leitura de `ai_configs` pela sessão passa a dar `42501` |
| 112      | —                                                                               | **Depois do código.** Aplicada com o código antigo, derruba o envio de mensagens do projeto original                                               |

Regra geral: **migração que acrescenta pode vir antes do código; migração que tira privilégio ou remove objeto vem depois.**

## Índice de estado final

Depois de aplicar tudo em ordem, vale a definição da coluna "definição final". As demais são história.

### Funções

| Função                                                                   | Definição final (arquivo: linhas)               | Versões superadas              | Segurança no fim                                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| `claim_ai_reply_slot(uuid, integer)`                                     | 110: 42-61 (privilégios 63-67)                  | 029: 118-131; 031 (só `GRANT`) | `SECURITY DEFINER`, `search_path = public, pg_temp`, sem guarda de conta, só `service_role`        |
| `match_ai_knowledge_hybrid(uuid, text, text, text, integer, real)`       | 104: 90-236 (238-241)                           | —                              | `SECURITY DEFINER`, guarda de conta no corpo, `authenticated` e `service_role`                     |
| `match_ai_examples(uuid, text, text, integer, real)`                     | 110: 235-290 (292-295)                          | 108: 301-357                   | `SECURITY DEFINER`, guarda de conta **e de papel administrador**, `authenticated` e `service_role` |
| `claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer)` | 110: 79-223 (225-230)                           | 106: 102-234                   | `SECURITY DEFINER`, guarda de papel no corpo, só `service_role`                                    |
| `finish_ai_tool_call(uuid, text, text, text, integer)`                   | 106: 246-281 (283-287)                          | —                              | idem                                                                                               |
| `purge_ai_tool_calls(integer, integer)`                                  | 110: 356-388 (390-394)                          | —                              | idem                                                                                               |
| `ai_unaccent(text)`                                                      | 104: 41-50 (57-59)                              | —                              | `IMMUTABLE`, `SECURITY INVOKER`                                                                    |
| `enforce_knowledge_document_quota()` (trigger)                           | 103: 127-162; `search_path` trocado em 110: 402 | —                              | `SECURITY DEFINER`, interna                                                                        |
| `recount_account_usage(uuid)`                                            | 103: 183-226; `search_path` trocado em 110: 403 | versões de fora do conjunto    | `SECURITY DEFINER`, só `service_role`. **Do CRM**                                                  |
| `enforce_ai_custom_tool_limit()` (trigger)                               | 107: 119-137                                    | —                              | `SECURITY INVOKER`, interna                                                                        |
| `update_ai_custom_tools_updated_at()` (trigger)                          | 107: 152-161                                    | —                              | interna                                                                                            |
| `clear_deal_ai_dedupe_key()` (trigger)                                   | 110: 325-336                                    | —                              | interna. **Do CRM**                                                                                |
| `update_ai_configs_updated_at()` (trigger)                               | 029: 83-89                                      | —                              | sem `REVOKE` nestas migrações                                                                      |
| `update_ai_knowledge_documents_updated_at()` (trigger)                   | 030: 75-81                                      | —                              | idem                                                                                               |
| `match_ai_knowledge_fts`, `match_ai_knowledge_semantic`                  | **removidas** em 104b: 20-21                    | 030, 032, 103, 104             | não existem no fim                                                                                 |

A guarda de papel no corpo das três funções de auditoria é `COALESCE(auth.role(), '') <> 'service_role' AND session_user NOT IN ('postgres', 'supabase_admin')` (110: 105-108). `auth.role()` e os nomes de papel são do Supabase: **fora do Supabase, reescreva essa guarda** para o seu modelo de papéis, senão a função recusa todo mundo ou aceita todo mundo.

### Triggers

| Trigger                                    | Tabela                   | Evento                                                                                     | Arquivo: linhas |
| ------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------ | --------------- |
| `ai_configs_updated_at`                    | `ai_configs`             | `BEFORE UPDATE`                                                                            | 029: 91-95      |
| `ai_knowledge_documents_updated_at`        | `ai_knowledge_documents` | `BEFORE UPDATE`                                                                            | 030: 83-87      |
| `enforce_knowledge_document_quota_trigger` | `ai_knowledge_documents` | `AFTER INSERT OR DELETE`                                                                   | 103: 169-172    |
| `enforce_ai_custom_tool_limit_trigger`     | `ai_custom_tools`        | `BEFORE INSERT`                                                                            | 107: 144-147    |
| `ai_custom_tools_updated_at`               | `ai_custom_tools`        | `BEFORE UPDATE`                                                                            | 107: 168-171    |
| `clear_deal_ai_dedupe_key_trigger`         | `deals` (do CRM)         | `BEFORE INSERT OR UPDATE OF status, ai_dedupe_key`, `WHEN (NEW.ai_dedupe_key IS NOT NULL)` | 110: 343-348    |

`ai_examples` e `ai_eval_cases` têm `updated_at` **sem trigger**: o código grava a coluna à mão.

### Policies e privilégios de tabela

| Tabela                   | Policies (arquivo: linhas)                         | `TO`            | Privilégio de tabela no fim                                                                         |
| ------------------------ | -------------------------------------------------- | --------------- | --------------------------------------------------------------------------------------------------- |
| `ai_configs`             | 4, em 029: 65-80                                   | **sem `TO`**    | `SELECT` por coluna, sem `api_key` nem `embeddings_api_key` (111: 57-75); `anon` sem nada (111: 48) |
| `ai_knowledge_documents` | 4, em 030: 59-73                                   | **sem `TO`**    | padrão do banco para `authenticated`; `anon` sem nada (111: 49)                                     |
| `ai_knowledge_chunks`    | 4, em 030: 130-144                                 | **sem `TO`**    | idem (111: 50)                                                                                      |
| `ai_usage_log`           | 1 (`SELECT`), em 033: 80-82                        | **sem `TO`**    | idem (111: 51). A escrita "só por service role" vale por ausência de policy, não por privilégio     |
| `ai_prompt_versions`     | 2, em 102: 102-113                                 | `authenticated` | `SELECT, INSERT` (102: 115-119)                                                                     |
| `ai_tool_calls`          | 1 (`SELECT`), em 106: 78-81                        | `authenticated` | só `SELECT`, **inclusive para `service_role`** (106: 85-90)                                         |
| `ai_custom_tools`        | 1 (`SELECT`), em 107: 100-103                      | `authenticated` | `SELECT` por coluna, sem `headers_encrypted` (107: 105-114)                                         |
| `ai_examples`            | 4, em 108: 89-108                                  | `authenticated` | 108: 110-114                                                                                        |
| `ai_drafts`              | nenhuma (RLS ligada), 108: 138-145                 | —               | só `service_role`                                                                                   |
| `ai_eval_cases`          | 4, em 108: 238-254                                 | `authenticated` | 108: 271-275                                                                                        |
| `ai_eval_runs`           | 1 (`SELECT`), em 108: 256-259                      | `authenticated` | só `SELECT` (108: 277-281)                                                                          |
| `ai_eval_results`        | `SELECT` em 108: 261-264; `UPDATE` em 110: 429-436 | `authenticated` | `SELECT` e `UPDATE (verdict, judged_by, judged_at)` (108: 283-289)                                  |

**Atenção às quatro primeiras linhas.** As tabelas criadas em 029, 030 e 033 nunca receberam `REVOKE ALL ... FROM authenticated`, e as policies delas valem para `PUBLIC`. O padrão mais estrito (`REVOKE ALL` de `PUBLIC`, `anon` e `authenticated`, concessão explícita, policies `TO authenticated`) só aparece da 102 em diante. **Num projeto novo, aplique o padrão novo a todas as tabelas.**

## O que vem de fora destas migrações

Objetos que as migrações usam e não criam. O seu projeto precisa de um equivalente de cada um.

| Objeto                                                                       | Uso                                                                  | No seu projeto                                                                                       |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `accounts(id)`                                                               | chave estrangeira de toda tabela de IA                               | a tabela de inquilinos                                                                               |
| `auth.users(id)`, `auth.uid()`, `auth.role()`                                | autoria, policies, guardas                                           | do Supabase; fora dele, o seu modelo de identidade                                                   |
| papéis `anon`, `authenticated`, `service_role`; `postgres`, `supabase_admin` | `GRANT`, `REVOKE`, `OWNER TO`, guardas com `session_user`            | do Supabase                                                                                          |
| `conversations(id, account_id, contact_id, assigned_agent_id)`               | vaga, auditoria, uso                                                 | a sua unidade de interação                                                                           |
| `messages(id)`                                                               | `ai_generated`; origem de exemplo                                    | a sua tabela de mensagens                                                                            |
| `contacts(id)`                                                               | auditoria                                                            | o sujeito da interação                                                                               |
| `deals(account_id, status)`                                                  | só a 110 (duplicata de negócio)                                      | do CRM; remova se não tiver equivalente                                                              |
| `is_account_member(uuid, account_role_enum)` e o enum                        | toda policy e as guardas de conta                                    | o seu predicado de membro (texto literal abaixo)                                                     |
| `plan_limit(uuid, text)`, `account_usage_counters`                           | quota de documentos (103) e de chamadas de ferramenta (106, 110)     | o seu sistema de planos, ou remova as chamadas (referência, seção 14.4)                              |
| `plan_feature_strict(uuid, text)`                                            | não é chamada pelo SQL daqui; é chamada pelo código (`plan-gate.ts`) | o seu portão de recurso                                                                              |
| `account_activity_log`                                                       | a 106 recria um `CHECK` dela                                         | o seu registro de auditoria de negócio, ou remova o bloco                                            |
| `forms`, `form_responses`, `form_month_metric()`                             | dentro de `recount_account_usage` (103)                              | do CRM; corte esses blocos                                                                           |
| `whatsapp_config`, `webhook_endpoints`                                       | só a 112                                                             | do CRM                                                                                               |
| extensão `vector` (pgvector, com HNSW)                                       | 030, 104, 108                                                        | obrigatória para a busca por sentido. `hnsw.iterative_scan` (pgvector 0.8) é usado em melhor esforço |
| extensão `unaccent`                                                          | 104 (instala no schema `extensions`)                                 | obrigatória para `fts_pt`                                                                            |

`pg_trgm` e `pg_cron` **não** são usadas por estas migrações.

Texto literal das quatro definições de fora que as migrações de IA chamam, para você saber o contrato exato (cópia de `supabase/migrations/069_platform_console.sql:109-140`, `067_plans_and_quotas.sql:212-218`, `067:271-289` e `067:294-301`, e `096_contact_portal_plan_gate_strict.sql:52-69`):

```sql
-- Predicado de membro (069). account_role_enum = ('owner', 'admin', 'agent', 'viewer').
CREATE OR REPLACE FUNCTION is_account_member(
  target_account_id UUID,
  min_role account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
    WHERE p.user_id = auth.uid()
      AND p.account_id = target_account_id
      AND p.blocked_at IS NULL          -- usuário bloqueado
      AND a.blocked_at IS NULL          -- conta bloqueada
      AND CASE p.account_role
            WHEN 'owner'  THEN 4
            WHEN 'admin'  THEN 3
            WHEN 'agent'  THEN 2
            WHEN 'viewer' THEN 1
          END
        >=
          CASE min_role
            WHEN 'owner'  THEN 4
            WHEN 'admin'  THEN 3
            WHEN 'agent'  THEN 2
            WHEN 'viewer' THEN 1
          END
  );
$$;

-- Contadores de uso (067).
CREATE TABLE IF NOT EXISTS account_usage_counters (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  metric     TEXT NOT NULL,
  value      INTEGER NOT NULL DEFAULT 0 CHECK (value >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, metric)
);

-- Limites efetivos e limite de uma chave (067). NULL = ilimitado.
CREATE OR REPLACE FUNCTION account_effective_limits(p_account_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN NOT (SELECT quotas_enforced FROM platform_settings) THEN '{}'::jsonb
    ELSE COALESCE(
      (
        SELECT p.limits || ap.limit_overrides
        FROM account_plans ap
        JOIN plans p ON p.id = ap.plan_id
        WHERE ap.account_id = p_account_id
      ),
      '{}'::jsonb
    )
  END;
$$;

CREATE OR REPLACE FUNCTION plan_limit(p_account_id UUID, p_key TEXT)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NULLIF(account_effective_limits(p_account_id) ->> p_key, '')::INTEGER;
$$;

-- Portão de recurso estrito (096). Chave ausente = FALSE; conta sem plano = FALSE.
CREATE OR REPLACE FUNCTION public.plan_feature_strict(p_account_id UUID, p_key TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- Sem CASE sobre a chave de quotas, de propósito (PRD 082 D-2).
  SELECT COALESCE(
    (
      SELECT ((p.features || ap.limit_overrides) ->> p_key)::boolean
      FROM account_plans ap
      JOIN plans p ON p.id = ap.plan_id
      WHERE ap.account_id = p_account_id
    ),
    FALSE
  );
$$;
```

As três funções de plano são executáveis só por `service_role` no original. Os comentários das linhas `--` que começam cada bloco acima são deste anexo; o resto é cópia.

## O que é do CRM

| Trecho                                                             | Onde         | O que fazer                                                                                                                                    |
| ------------------------------------------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Colunas em `conversations` e `messages`                            | 029, 033     | Crie as equivalentes na sua unidade de interação (referência, seção 8.3)                                                                       |
| `recount_account_usage` com blocos de formulários                  | 103: 183-226 | Corte os blocos de `forms` e `form_responses`, ou a função inteira se não tiver recontagem de quotas                                           |
| `CHECK` de `account_activity_log.resource_type` com a lista do CRM | 106: 293-313 | Remova, ou adapte ao seu registro de auditoria. A lista é fixa: cada recurso novo exige migração                                               |
| `deals.ai_dedupe_key`, índice único parcial e trigger              | 110: 300-348 | Só faz sentido se o agente cria um registro que não pode duplicar. Reaproveite a **ideia** (chave + índice único parcial)                      |
| `CHECK ai_custom_tools_name_not_native` com 11 nomes               | 110: 415-422 | Troque pelos nomes das **suas** ferramentas nativas. A lista é fixa e inclui um nome (`send_form_link`) de ferramenta que não existe no código |
| Isenção de `handoff_to_human` por nome em `claim_ai_tool_call`     | 110: 137-148 | Mantenha, com o nome da sua ferramenta de entrega a humano                                                                                     |
| Fuso `America/Sao_Paulo` na métrica mensal                         | 110: 163-164 | O fuso do seu faturamento                                                                                                                      |
| Dicionário `portuguese` em `fts_pt`                                | 104: 64-66   | O idioma do seu conteúdo (referência, seção 14.9)                                                                                              |
| Migração 112 inteira                                               | 112          | Não copie; leia como exemplo da regra das colunas secretas                                                                                     |

## Limitações conhecidas do SQL

Observações de leitura. Nenhuma foi corrigida aqui (este anexo não altera o código de origem) e nenhuma foi reproduzida em banco.

1. **O teto de escritas por conversa conta as linhas que existem.** `claim_ai_tool_call` conta as linhas `write` não recusadas de `ai_tool_calls` (110: 167-173), e `purge_ai_tool_calls` apaga as com mais de 90 dias. Na prática o teto vira "10 escritas nos últimos 90 dias". A contagem também inclui `handoff_to_human`, que nunca é recusado mas ocupa lugar no teto das escritas seguintes.
2. **Listas fixas dentro de `CHECK`.** Os recursos do registro de atividade (106) e os nomes de ferramenta nativa (110) estão escritos por extenso. Acrescentar um exige migração nova. O cabeçalho da 107 ainda descreve a situação anterior.
3. **`BEGIN` e `COMMIT` explícitos** em 110, 111 e 112. Num executor que já abre transação, o `COMMIT` fecha a de fora antes da hora.
4. **`hnsw.iterative_scan` pode ficar ligado até o fim da transação.** Se o parâmetro não tinha valor na sessão, a restauração no fim da função híbrida é pulada (104: 148 e 228-234). Impacto baixo.
5. **Comentário defasado na 103** (linhas 344-345): diz que as funções de busca antigas são `SECURITY DEFINER`, e a asserção logo abaixo exige o contrário. O código está certo.
6. **Funções de trigger de `updated_at` das duas tabelas antigas não recebem `REVOKE`** (029: 83-89, 030: 75-81). Uma migração de fora deste conjunto fixa o `search_path` delas.
7. **Os scripts de conferência do projeto original não estão neste anexo.** São oito (`scripts/verify-103`, `104`, `106`, `107`, `108`, `110`, `111` e `112`), cada um um bloco `DO` que cria dados de teste, confere e termina em `RAISE EXCEPTION`, de modo que o banco desfaz tudo. Não há script para 102, 104b nem 105. O `verify-106` ficou defasado pela 110: escolhe a conversa mais recente sem limpar a pausa nem a atribuição, e acusa falha falsa se ela estiver pausada ou atribuída. Escreva os seus no mesmo formato (referência, seção 8.5).

---

## A.1 Base: configuração, vaga, base de conhecimento, uso (029 a 033)

As cinco primeiras migrações. Três delas contêm versões de funções que foram substituídas depois: leia o [índice de estado final](#índice-de-estado-final) antes de copiar uma função daqui.

### A.1.1 `supabase/migrations/029_ai_reply.sql`

**Cópia literal** (141 linhas). `ai_configs`, duas colunas em `conversations`, `claim_ai_reply_slot` (**versão superada** pela 110). As policies daqui não têm `TO authenticated`.

```sql
-- ============================================================
-- 029_ai_reply.sql — AI reply assistant (bring-your-own-key)
--
-- Adds the account-level config for the AI reply assistant plus the
-- two per-conversation columns the auto-reply bot needs to stay
-- bounded.
--
-- Design notes
--   - `ai_configs` is account-scoped and UNIQUE(account_id) — one AI
--     setup per workspace, exactly like `whatsapp_config`. Teammates
--     inside an account share it.
--   - `api_key` is the caller's own OpenAI / Anthropic key. We call
--     the provider *with* it on every draft/auto-reply, so we need the
--     plaintext at call time — stored AES-256-GCM-encrypted at rest
--     (same `encrypt()`/`decrypt()` as `whatsapp_config.access_token`
--     and `webhook_endpoints.secret`) and never returned to the client
--     after save (the settings UI shows a masked placeholder).
--   - `created_by` records who saved it (audit); ON DELETE SET NULL so
--     removing a teammate doesn't drop the workspace's AI config.
--   - `is_active` is the master switch (draft + auto-reply both off
--     when false). `auto_reply_enabled` gates only the inbound bot;
--     `auto_reply_max_per_conversation` caps how many times the bot
--     will answer one thread before going quiet (prevents runaway
--     loops / bill blowout on a chatty customer).
--
--   - `conversations.ai_autoreply_disabled` — set true when the model
--     signals a human handoff, or when someone turns the bot off for
--     that one thread. Sticky: once a conversation is handed off it
--     stays off until explicitly re-enabled.
--   - `conversations.ai_reply_count` — running count of bot auto-
--     replies in the thread, checked against
--     `auto_reply_max_per_conversation`.
--
-- RLS
--   Settings-class, mirroring `whatsapp_config` / `webhook_endpoints`:
--   any member (viewer+) may read the config — the inbox draft button
--   needs to know whether AI is on — but only admin+ may create /
--   update / delete it. The auto-reply path runs under the service-role
--   client (a webhook has no `auth.uid()`), so RLS guards dashboard
--   reads, not the engine.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS ai_configs (
  id                                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id                        uuid NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  created_by                        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  provider                          text NOT NULL CHECK (provider IN ('openai', 'anthropic')),
  model                             text NOT NULL,
  api_key                           text NOT NULL,            -- AES-256-GCM-encrypted BYO provider key
  system_prompt                     text,                     -- business context / persona / tone
  is_active                         boolean NOT NULL DEFAULT false,
  auto_reply_enabled                boolean NOT NULL DEFAULT false,
  auto_reply_max_per_conversation   integer NOT NULL DEFAULT 3
                                      CHECK (auto_reply_max_per_conversation BETWEEN 1 AND 20),
  created_at                        timestamptz NOT NULL DEFAULT now(),
  updated_at                        timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ai_configs ENABLE ROW LEVEL SECURITY;

-- SELECT: any member of the account (viewer+) can see the config so
-- the inbox knows whether the "Draft with AI" affordance is live.
DROP POLICY IF EXISTS ai_configs_select ON ai_configs;
CREATE POLICY ai_configs_select ON ai_configs FOR SELECT
  USING (is_account_member(account_id));

-- INSERT / UPDATE / DELETE: admin+ only (settings-class).
DROP POLICY IF EXISTS ai_configs_insert ON ai_configs;
CREATE POLICY ai_configs_insert ON ai_configs FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_configs_update ON ai_configs;
CREATE POLICY ai_configs_update ON ai_configs FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_configs_delete ON ai_configs;
CREATE POLICY ai_configs_delete ON ai_configs FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- Keep updated_at fresh on every write.
CREATE OR REPLACE FUNCTION public.update_ai_configs_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_configs_updated_at ON ai_configs;
CREATE TRIGGER ai_configs_updated_at
  BEFORE UPDATE ON ai_configs
  FOR EACH ROW
  EXECUTE FUNCTION public.update_ai_configs_updated_at();

-- ============================================================
-- Per-conversation auto-reply control.
-- ============================================================
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_autoreply_disabled boolean NOT NULL DEFAULT false;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_reply_count integer NOT NULL DEFAULT 0;

-- ============================================================
-- Atomic auto-reply slot claim.
--
-- The bot claims a reply slot through this function rather than a
-- read-then-write from the app: two inbound messages on one
-- conversation can be processed concurrently, and a client-side
-- "read count, check < cap, then increment" would let both pass the
-- check and overshoot the per-conversation cap. Here the cap check and
-- the `+ 1` happen in a single UPDATE, so exactly `max_replies` slots
-- can ever be claimed. Returns true when a slot was claimed (the caller
-- may send), false when the cap is already reached (skip).
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_ai_reply_slot(
  conversation_id uuid,
  max_replies integer
)
RETURNS boolean AS $$
  WITH claimed AS (
    UPDATE conversations
    SET ai_reply_count = ai_reply_count + 1
    WHERE id = conversation_id
      AND ai_reply_count < max_replies
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM claimed);
$$ LANGUAGE sql SECURITY DEFINER SET search_path = public;

-- The auto-reply bot claims slots under the service-role client (the
-- inbound webhook has no auth.uid()), so it needs EXECUTE. SECURITY
-- DEFINER alone is not enough — it sets the privileges the function runs
-- *with*, not who may call it. Without this grant the RPC fails with
-- permission-denied on instances where the default PUBLIC execute
-- privilege has been revoked (hardened / self-hosted Supabase), and the
-- bot silently never replies. Only the service role claims slots, so we
-- grant to it alone (mirrors 007 / 012). See migration 031 / issue #345.
GRANT EXECUTE ON FUNCTION public.claim_ai_reply_slot(uuid, integer) TO service_role;
```

### A.1.2 `supabase/migrations/030_ai_knowledge.sql`

**Cópia literal** (204 linhas). Extensão `vector`, `ai_knowledge_documents`, `ai_knowledge_chunks`, índice HNSW. As duas funções de busca daqui são `SECURITY DEFINER` **sem guarda de conta** (a falha que a 032 corrige) e foram removidas na 104b: **não copie**.

```sql
-- ============================================================
-- 030_ai_knowledge.sql — AI knowledge base (RAG grounding)
--
-- Gives the AI assistant (migration 029) an account-owned knowledge
-- base — FAQ / policy / product text — that it retrieves into every
-- draft and auto-reply, so it can answer business-specific questions
-- instead of handing off.
--
-- Hybrid retrieval:
--   - Lexical: a generated `fts` tsvector on each chunk, ranked with
--     ts_rank. Works for every account with no extra credentials.
--   - Semantic: an optional pgvector `embedding` per chunk (OpenAI
--     text-embedding-3-small, 1536 dims), populated only when the
--     account configures an embeddings key. Anthropic-only accounts
--     (Anthropic has no embeddings API) keep the lexical path with
--     zero extra setup.
--
-- pgvector: `CREATE EXTENSION IF NOT EXISTS vector` works on a stock
-- Postgres. On hosted Supabase the extension usually lives in the
-- `extensions` schema — if your project pins that, run
-- `create extension if not exists vector with schema extensions;`
-- once, then this file is a no-op for the extension.
--
-- RLS: settings-class, mirroring `ai_configs` / `whatsapp_config` —
-- any member may read the knowledge base; only admin+ may change it.
-- The retrieval RPCs and the ingest path run under the service-role
-- client (the auto-reply bot has no auth.uid()), so RLS guards
-- dashboard reads.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- Optional embeddings key (OpenAI-compatible). When set, the KB is
-- embedded and semantic search turns on. Stored AES-256-GCM-encrypted,
-- same as ai_configs.api_key.
ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS embeddings_api_key text;

-- ============================================================
-- Documents — one row per KB entry the user pastes (title + body).
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_knowledge_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title       text NOT NULL,
  content     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_knowledge_documents_account_id_idx
  ON ai_knowledge_documents (account_id);

ALTER TABLE ai_knowledge_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_knowledge_documents_select ON ai_knowledge_documents;
CREATE POLICY ai_knowledge_documents_select ON ai_knowledge_documents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_knowledge_documents_insert ON ai_knowledge_documents;
CREATE POLICY ai_knowledge_documents_insert ON ai_knowledge_documents FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_knowledge_documents_update ON ai_knowledge_documents;
CREATE POLICY ai_knowledge_documents_update ON ai_knowledge_documents FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_knowledge_documents_delete ON ai_knowledge_documents;
CREATE POLICY ai_knowledge_documents_delete ON ai_knowledge_documents FOR DELETE
  USING (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION public.update_ai_knowledge_documents_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_knowledge_documents_updated_at ON ai_knowledge_documents;
CREATE TRIGGER ai_knowledge_documents_updated_at
  BEFORE UPDATE ON ai_knowledge_documents
  FOR EACH ROW
  EXECUTE FUNCTION public.update_ai_knowledge_documents_updated_at();

-- ============================================================
-- Chunks — retrieval units. `account_id` is denormalized off the
-- document so the match RPCs and RLS filter without a join.
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id  uuid NOT NULL REFERENCES ai_knowledge_documents(id) ON DELETE CASCADE,
  account_id   uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  chunk_index  integer NOT NULL DEFAULT 0,
  content      text NOT NULL,
  -- Language-neutral FTS config: ZAP CRM BR is used in many languages
  -- (its markets include BR / LATAM / IN), and this lexical path is the
  -- fallback for accounts without an embeddings key. `'simple'` tokenizes
  -- + lowercases without English-only stemming/stopwords, so it degrades
  -- gracefully in any language. (Per-account language config is a
  -- follow-up; accounts wanting paraphrase/morphology matching add an
  -- embeddings key for the semantic path.)
  fts          tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  embedding    vector(1536),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_knowledge_chunks_account_id_idx
  ON ai_knowledge_chunks (account_id);
CREATE INDEX IF NOT EXISTS ai_knowledge_chunks_document_id_idx
  ON ai_knowledge_chunks (document_id);
CREATE INDEX IF NOT EXISTS ai_knowledge_chunks_fts_idx
  ON ai_knowledge_chunks USING gin (fts);
-- Cosine-distance ANN index for the semantic path. Rows with a NULL
-- embedding (lexical-only accounts) are simply absent from it.
--
-- HNSW (not IVFFlat): per-account knowledge bases start empty and grow
-- incrementally, and IVFFlat must be trained on existing rows — built
-- against an empty/tiny table its centroids are meaningless and recall
-- is poor until it's large and REINDEXed. HNSW needs no training and is
-- accurate from the first row.
CREATE INDEX IF NOT EXISTS ai_knowledge_chunks_embedding_idx
  ON ai_knowledge_chunks USING hnsw (embedding vector_cosine_ops);

ALTER TABLE ai_knowledge_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_knowledge_chunks_select ON ai_knowledge_chunks;
CREATE POLICY ai_knowledge_chunks_select ON ai_knowledge_chunks FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_knowledge_chunks_insert ON ai_knowledge_chunks;
CREATE POLICY ai_knowledge_chunks_insert ON ai_knowledge_chunks FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_knowledge_chunks_update ON ai_knowledge_chunks;
CREATE POLICY ai_knowledge_chunks_update ON ai_knowledge_chunks FOR UPDATE
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_knowledge_chunks_delete ON ai_knowledge_chunks;
CREATE POLICY ai_knowledge_chunks_delete ON ai_knowledge_chunks FOR DELETE
  USING (is_account_member(account_id, 'admin'));

-- ============================================================
-- Retrieval RPCs. Both SECURITY DEFINER and hard-scoped to the passed
-- account_id so the service-role caller can only ever read one
-- account's chunks.
-- ============================================================

-- Lexical: full-text rank. `plainto_tsquery` turns a raw customer
-- message into a query safely (no operator injection). Uses the same
-- language-neutral `'simple'` config as the stored `fts` column.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_fts(
  p_account_id  uuid,
  p_query       text,
  p_match_count integer
)
RETURNS TABLE (id uuid, content text, rank real) AS $$
  SELECT c.id,
         c.content,
         ts_rank(c.fts, plainto_tsquery('simple', p_query)) AS rank
  FROM ai_knowledge_chunks c
  WHERE c.account_id = p_account_id
    AND c.fts @@ plainto_tsquery('simple', p_query)
  ORDER BY rank DESC
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Semantic: cosine distance against the query embedding. Only rows
-- that actually have an embedding participate.
--
-- `p_query_embedding` is declared `text` (not `vector`) and cast inside:
-- the caller sends the canonical pgvector literal `[0.1,0.2,...]` as a
-- plain string, so there's no ambiguity in how PostgREST binds a JSON
-- value to a `vector` parameter. Casting a literal to a constant vector
-- still lets the HNSW index serve the `<=>` order-by.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(
  p_account_id      uuid,
  p_query_embedding text,
  p_match_count     integer
)
RETURNS TABLE (id uuid, content text, distance real) AS $$
  SELECT c.id,
         c.content,
         (c.embedding <=> p_query_embedding::vector(1536)) AS distance
  FROM ai_knowledge_chunks c
  WHERE c.account_id = p_account_id
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> p_query_embedding::vector(1536)
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- Lock down EXECUTE (mirrors migrations 018 / 025). These are
-- SECURITY DEFINER and would otherwise default to PUBLIC — i.e. the
-- anon role — which, since the function bypasses RLS and only gates on
-- the passed account_id, would let an unauthenticated caller read any
-- account's knowledge base. The draft path calls them as `authenticated`
-- and the auto-reply bot as `service_role`.
REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) TO authenticated, service_role;
```

### A.1.3 `supabase/migrations/031_ai_reply_slot_grant.sql`

**Cópia literal** (27 linhas). Só o `GRANT EXECUTE` que faltava ao service role. Fica como registro do defeito "função DEFINER sem GRANT".

```sql
-- ============================================================
-- 031_ai_reply_slot_grant.sql — fix: AI auto-reply never fires
--
-- Migration 029 created `claim_ai_reply_slot(uuid, integer)` as a
-- SECURITY DEFINER function but never GRANTed EXECUTE on it — the only
-- function in the schema missing its grant (cf. 007, 012, 018, 019,
-- 025, 030, which all grant EXECUTE explicitly).
--
-- SECURITY DEFINER changes the privileges a function runs *with*, not
-- who may *call* it: the caller still needs EXECUTE. On Postgres
-- instances where the default PUBLIC execute privilege on public-schema
-- functions has been revoked (standard on hardened / self-hosted
-- Supabase), `service_role` therefore cannot invoke it. The AI
-- auto-reply path runs entirely under the service-role client (the
-- inbound webhook has no auth.uid()), so `db.rpc('claim_ai_reply_slot')`
-- fails with permission-denied, the caller bails before sending, and the
-- bot silently never answers ANY inbound message — while the Playground
-- (which never claims a slot) keeps working. See issue #345.
--
-- Only the service role ever claims a slot, so we grant to it alone —
-- matching the increment-counter precedent in 007 / 012, and never
-- exposing a counter-mutating function to end users.
--
-- Idempotent — GRANT is a no-op when the privilege already exists.
-- ============================================================

GRANT EXECUTE ON FUNCTION public.claim_ai_reply_slot(uuid, integer) TO service_role;
```

### A.1.4 `supabase/migrations/032_fix_ai_knowledge_membership.sql`

**Cópia literal** (100 linhas). Correção do vazamento entre contas nas funções de busca antigas (removidas na 104b). Leia o cabeçalho: é a descrição do ataque.

```sql
-- ============================================================
-- 032_fix_ai_knowledge_membership.sql — stop cross-account KB
--                                        reads (GHSA-fg5p-2qc3-jmxr, H2)
--
-- The problem
--
--   `match_ai_knowledge_fts` and `match_ai_knowledge_semantic`
--   (migration 030) are SECURITY DEFINER, so they bypass RLS. They
--   filter only on the caller-supplied `p_account_id` and never
--   call `is_account_member()`, yet they are GRANTed to
--   `authenticated`. The 030 header assumed only the service-role
--   bot would call them, but any logged-in user can hit PostgREST
--   directly with a foreign `p_account_id` and read another
--   tenant's knowledge base:
--
--     POST /rest/v1/rpc/match_ai_knowledge_fts
--       { "p_account_id": "<victim>", "p_query": "price",
--         "p_match_count": 1000 }
--
-- The fix
--
--   Recreate both functions as SECURITY INVOKER — the only change
--   is the security mode; the bodies are byte-for-byte the same.
--   The existing SELECT policy
--     ai_knowledge_chunks_select = is_account_member(account_id)
--   then governs `authenticated` callers, so a foreign
--   `p_account_id` returns zero rows, while the auto-reply bot
--   (service_role) still bypasses RLS and works unchanged. This
--   mirrors the deliberate SECURITY INVOKER choice in
--   `filter_contacts_by_tags` (migration 025).
--
--   The legitimate draft path already passes the caller's *own*
--   accountId (see src/lib/ai/knowledge.ts → retrieveKnowledge),
--   so it keeps returning that account's chunks under RLS.
--
-- NOTE FOR MAINTAINER
--
--   This migration was not run against a live database. Validate
--   the two checks at the bottom in your own environment. If you
--   would rather keep these SECURITY DEFINER, the alternative is to
--   add `AND (auth.role() = 'service_role' OR
--   is_account_member(p_account_id))` to each WHERE clause instead.
-- ============================================================

-- Lexical: full-text rank. Body unchanged from migration 030 —
-- only SECURITY DEFINER → SECURITY INVOKER differs.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_fts(
  p_account_id  uuid,
  p_query       text,
  p_match_count integer
)
RETURNS TABLE (id uuid, content text, rank real) AS $$
  SELECT c.id,
         c.content,
         ts_rank(c.fts, plainto_tsquery('simple', p_query)) AS rank
  FROM ai_knowledge_chunks c
  WHERE c.account_id = p_account_id
    AND c.fts @@ plainto_tsquery('simple', p_query)
  ORDER BY rank DESC
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

-- Semantic: cosine distance. Body unchanged from migration 030 —
-- only SECURITY DEFINER → SECURITY INVOKER differs.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(
  p_account_id      uuid,
  p_query_embedding text,
  p_match_count     integer
)
RETURNS TABLE (id uuid, content text, distance real) AS $$
  SELECT c.id,
         c.content,
         (c.embedding <=> p_query_embedding::vector(1536)) AS distance
  FROM ai_knowledge_chunks c
  WHERE c.account_id = p_account_id
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> p_query_embedding::vector(1536)
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

-- Re-assert the EXECUTE grants (CREATE OR REPLACE preserves them,
-- but keep them explicit and re-runnable — mirrors migration 030).
REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) TO authenticated, service_role;

-- ============================================================
-- Manual validation (run against a live instance — no automated
-- SQL test harness exists in this repo):
--
--   1. As a non-member JWT, calling either RPC with a foreign
--      p_account_id must return zero rows:
--        POST /rest/v1/rpc/match_ai_knowledge_fts
--          { "p_account_id": "<other-account>", "p_query": "price",
--            "p_match_count": 1000 }              -> []
--   2. The draft flow (own accountId, authenticated) and the
--      auto-reply bot (service_role) must still return the
--      account's own chunks.
-- ============================================================
```

### A.1.5 `supabase/migrations/033_ai_reply_polish.sql`

**Cópia literal** (86 linhas). `messages.ai_generated`, `ai_configs.handoff_agent_id`, `conversations.ai_handoff_summary`, `ai_usage_log`.

```sql
-- ============================================================
-- 033_ai_reply_polish.sql — AI reply assistant polish
--
-- Follow-ups to 029_ai_reply / 030_ai_knowledge that make the
-- auto-reply bot visible and controllable from the inbox, complete the
-- handoff, and record token spend:
--
--   1. messages.ai_generated       — marks a reply the bot sent (vs a
--                                     deterministic Flow/bot send), so
--                                     the inbox can badge it "AI".
--   2. ai_configs.handoff_agent_id — where a handed-off conversation is
--                                     routed. NULL = leave unassigned
--                                     (drop into the shared queue).
--   3. conversations.ai_handoff_summary
--                                  — a short internal note the bot writes
--                                    when it hands off, surfaced to the
--                                    agent who takes over.
--   4. ai_usage_log                — per-run provider token usage, for
--                                    cost visibility on the account's BYO
--                                    key. Written by the service role from
--                                    the draft route + auto-reply bot.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- ============================================================
-- 1. Mark AI-generated messages.
--
-- Auto-replies are inserted as sender_type='bot' (same as Flow sends);
-- this column is the only thing that distinguishes an LLM reply from a
-- deterministic one, so the inbox can show the "AI" badge on the right
-- bubbles only.
-- ============================================================
ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS ai_generated boolean NOT NULL DEFAULT false;

-- ============================================================
-- 2. Handoff routing target + 3. handoff summary.
-- ============================================================
ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS handoff_agent_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS ai_handoff_summary text;

-- ============================================================
-- 4. Per-run token-usage log.
--
-- One row per LLM call (draft or auto-reply). Best-effort: the writer
-- never blocks a reply on a failed insert. Kept append-only; prune with
-- a scheduled job if it grows (an active account writes a handful of
-- rows per conversation).
--
-- RLS: admin+ read (spend is billing-class, not something a viewer/agent
-- needs). Writes come from the service-role client (webhook + route),
-- which bypasses RLS, so there is no INSERT policy for `authenticated`.
-- ============================================================
CREATE TABLE IF NOT EXISTS ai_usage_log (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id   uuid REFERENCES conversations(id) ON DELETE SET NULL,
  -- 'auto_reply' | 'draft' — which surface spent the tokens.
  mode              text NOT NULL CHECK (mode IN ('auto_reply', 'draft')),
  provider          text NOT NULL CHECK (provider IN ('openai', 'anthropic')),
  model             text NOT NULL,
  prompt_tokens     integer NOT NULL DEFAULT 0,
  completion_tokens integer NOT NULL DEFAULT 0,
  total_tokens      integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- Account-scoped, newest-first reads (usage dashboards, "spend this
-- month") — the only access pattern.
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_account_created
  ON ai_usage_log(account_id, created_at DESC);

ALTER TABLE ai_usage_log ENABLE ROW LEVEL SECURITY;

-- SELECT: admin+ only (spend visibility is settings/billing-class).
DROP POLICY IF EXISTS ai_usage_log_select ON ai_usage_log;
CREATE POLICY ai_usage_log_select ON ai_usage_log FOR SELECT
  USING (is_account_member(account_id, 'admin'));

-- No INSERT/UPDATE/DELETE policies for `authenticated`: the log is
-- written exclusively by the service role (webhook + draft route) and
-- is never mutated from the client.
```

## A.2 OpenRouter, fontes, recuperação híbrida, ferramentas (102 a 105)

### A.2.1 `supabase/migrations/102_ai_openrouter_prompt_versions.sql`

**Cópia literal** (119 linhas). Provedor `openrouter` nos `CHECK`, `embeddings_provider`, `provider_options`, `cost_usd`, `ai_prompt_versions`.

```sql
-- ============================================================
-- 102_ai_openrouter_prompt_versions.sql — SPEC 089 F1
--
-- OpenRouter como provedor de IA, custo por chamada e versões de prompt.
--
--   1. ai_configs.provider e ai_usage_log.provider aceitam 'openrouter'.
--   2. ai_configs.embeddings_provider ('openai' | 'openrouter'): quem
--      atende os embeddings da base de conhecimento (D-3). Com
--      provider = 'openrouter' e sem chave de embeddings própria, o
--      código reaproveita a chave do chat.
--   3. ai_configs.provider_options jsonb: opções do provedor. Hoje só
--      `deny_data_collection` (D-5): quando true, o chat do OpenRouter
--      leva `provider: { data_collection: "deny" }`. Nasce vazio = desligado.
--   4. ai_usage_log.cost_usd: custo da chamada em USD quando o provedor
--      informa (OpenRouter: `usage.cost`). Nulo nos demais (D-6).
--   5. ai_prompt_versions: histórico do `system_prompt` (append-only).
--      Uma linha por mudança do prompt; restaurar grava uma versão nova.
--
-- Privilégios (lição da 097): o privilégio padrão de tabela do dono dá
-- `arwdDxtm` a `authenticated` em `public`, então revogamos tudo e
-- concedemos só o necessário. `ai_prompt_versions`: o admin lê e insere
-- (RLS); ninguém altera nem apaga (a exclusão da conta cascateia pela FK).
-- Esta migração não cria função.
--
-- Fora desta migração (F2/F3 da SPEC 089 usam o próximo número livre, não
-- esta): colunas da base de conhecimento, `embedding_model` por fatia,
-- `fts_pt`, RPC híbrida e `unaccent`. Os vetores do OpenAI direto e do
-- OpenRouter são do mesmo modelo (`text-embedding-3-small`, 1536
-- dimensões), então trocar `embeddings_provider` não mistura vetores
-- incomparáveis.
--
-- Idempotente — pode rodar de novo. Nada de URL ou segredo do deploy aqui.
-- ============================================================

-- 1) CHECKs de provedor. O nome do CHECK inline é gerado pelo Postgres
--    (<tabela>_provider_check); descobrimos pelo catálogo para não depender
--    do nome.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass AS tbl, c.conname
      FROM pg_constraint c
     WHERE c.contype = 'c'
       AND c.conrelid IN ('public.ai_configs'::regclass, 'public.ai_usage_log'::regclass)
       AND pg_get_constraintdef(c.oid) ILIKE '%provider%'
       AND pg_get_constraintdef(c.oid) ILIKE '%anthropic%'
       AND pg_get_constraintdef(c.oid) NOT ILIKE '%embeddings_provider%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

ALTER TABLE public.ai_configs
  ADD CONSTRAINT ai_configs_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openrouter'));

ALTER TABLE public.ai_usage_log
  ADD CONSTRAINT ai_usage_log_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openrouter'));

-- 2) Provedor de embeddings.
ALTER TABLE public.ai_configs
  ADD COLUMN IF NOT EXISTS embeddings_provider text NOT NULL DEFAULT 'openai';

ALTER TABLE public.ai_configs
  DROP CONSTRAINT IF EXISTS ai_configs_embeddings_provider_check;
ALTER TABLE public.ai_configs
  ADD CONSTRAINT ai_configs_embeddings_provider_check
  CHECK (embeddings_provider IN ('openai', 'openrouter'));

-- 3) Opções do provedor (privacidade do OpenRouter, D-5).
ALTER TABLE public.ai_configs
  ADD COLUMN IF NOT EXISTS provider_options jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 4) Custo por chamada (USD). numeric: uma chamada custa frações de centavo.
ALTER TABLE public.ai_usage_log
  ADD COLUMN IF NOT EXISTS cost_usd numeric(14, 8);

-- 5) Versões de prompt.
CREATE TABLE IF NOT EXISTS public.ai_prompt_versions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Texto do prompt naquele momento. '' = prompt vazio (limpo).
  system_prompt text NOT NULL DEFAULT '',
  note          text,
  -- 'panel' (tela) | 'api' (API pública, SPEC 090).
  source        text NOT NULL DEFAULT 'panel' CHECK (source IN ('panel', 'api')),
  created_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_prompt_versions_account_created
  ON public.ai_prompt_versions (account_id, created_at DESC);

ALTER TABLE public.ai_prompt_versions ENABLE ROW LEVEL SECURITY;

-- O prompt é configuração da conta: só admin+ lê e grava (mesma régua de
-- `ai_configs` para escrita; leitura restrita porque o histórico pode
-- guardar instruções antigas que ninguém além do admin precisa ver).
DROP POLICY IF EXISTS ai_prompt_versions_select ON public.ai_prompt_versions;
CREATE POLICY ai_prompt_versions_select ON public.ai_prompt_versions
  FOR SELECT TO authenticated
  USING (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_prompt_versions_insert ON public.ai_prompt_versions;
CREATE POLICY ai_prompt_versions_insert ON public.ai_prompt_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    is_account_member(account_id, 'admin')
    AND (created_by IS NULL OR created_by = auth.uid())
  );

REVOKE ALL ON TABLE public.ai_prompt_versions FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_prompt_versions FROM anon;
REVOKE ALL ON TABLE public.ai_prompt_versions FROM authenticated;
GRANT SELECT, INSERT ON TABLE public.ai_prompt_versions TO authenticated;
GRANT ALL ON TABLE public.ai_prompt_versions TO service_role;
```

### A.2.2 `supabase/migrations/103_ai_knowledge_sources.sql`

**Cópia literal** (370 linhas). Fontes e máquina de estados da indexação, `content_hash`, etiquetas, `embedding_model` por fatia, quota de documentos. **Depende do CRM:** `recount_account_usage` referencia tabelas de formulários, e a quota usa `plan_limit` e `account_usage_counters`.

```sql
-- ============================================================
-- 103_ai_knowledge_sources.sql — SPEC 089 F2 (base de conhecimento)
--
-- Novas fontes (arquivo, URL, perguntas e respostas), estado de
-- indexação, interruptor e etiquetas por documento, modelo de embedding
-- por fatia e a quota de plano `knowledge_documents` (D-7, D-9, D-12,
-- D-4, D-20). Escrita LOCAL; aplicar no `vn` só com confirmação do
-- mantenedor. Idempotente.
--
-- NÃO cria `fts_pt`, `match_ai_knowledge_hybrid` nem limiar de distância:
-- isso é a F3. As duas RPCs antigas (030) continuam, com UM ajuste: agora
-- ignoram documento com `is_enabled = false` (o interruptor tem de valer
-- já na F2, antes de a RPC híbrida existir).
--
-- 1. ai_knowledge_documents: source_type, source_name, source_url,
--    mime_type, status (pending | indexing | ready | error), index_error,
--    index_attempts, index_started_at, chunk_count, char_count,
--    content_hash, is_enabled, tags, indexed_at. Linhas existentes viram
--    `text` + `ready`, com contagens e hash preenchidos.
-- 2. ai_knowledge_chunks: heading (título da seção prefixado à fatia,
--    D-12) e embedding_model (D-4).
-- 3. Quota `knowledge_documents`: trigger AFTER INSERT/DELETE no padrão
--    de `enforce_form_quota` (098); ausente = ilimitado. Contador em
--    `account_usage_counters`, recalculado por `recount_account_usage`.
-- 4. match_ai_knowledge_fts / _semantic: filtram `is_enabled`.
-- 5. Asserções.
--
-- Contrato com o TypeScript (`src/lib/ai/ingest/`, `src/lib/plans/`):
--   métrica `knowledge_documents` · erro `QUOTA_EXCEEDED:knowledge_documents:<usado>:<limite>`
--   status e source_type com os mesmos literais dos CHECKs abaixo.
-- ============================================================

-- ------------------------------------------------------------
-- 1) ai_knowledge_documents
-- ------------------------------------------------------------
ALTER TABLE ai_knowledge_documents
  ADD COLUMN IF NOT EXISTS source_type      TEXT        NOT NULL DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS source_name      TEXT,
  ADD COLUMN IF NOT EXISTS source_url       TEXT,
  ADD COLUMN IF NOT EXISTS mime_type        TEXT,
  ADD COLUMN IF NOT EXISTS status           TEXT        NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS index_error      TEXT,
  ADD COLUMN IF NOT EXISTS index_attempts   INTEGER     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS index_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS chunk_count      INTEGER     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS char_count       INTEGER     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS content_hash     TEXT,
  ADD COLUMN IF NOT EXISTS is_enabled       BOOLEAN     NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tags             TEXT[]      NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS indexed_at       TIMESTAMPTZ;

ALTER TABLE ai_knowledge_documents
  DROP CONSTRAINT IF EXISTS ai_knowledge_documents_source_type_check;
ALTER TABLE ai_knowledge_documents
  ADD CONSTRAINT ai_knowledge_documents_source_type_check
  CHECK (source_type IN ('text', 'file', 'url', 'faq'));

ALTER TABLE ai_knowledge_documents
  DROP CONSTRAINT IF EXISTS ai_knowledge_documents_status_check;
ALTER TABLE ai_knowledge_documents
  ADD CONSTRAINT ai_knowledge_documents_status_check
  CHECK (status IN ('pending', 'indexing', 'ready', 'error'));

ALTER TABLE ai_knowledge_documents
  DROP CONSTRAINT IF EXISTS ai_knowledge_documents_tags_check;
ALTER TABLE ai_knowledge_documents
  ADD CONSTRAINT ai_knowledge_documents_tags_check
  CHECK (cardinality(tags) <= 20);

-- Linhas anteriores à 103: texto colado, já indexado (ou lexical-only).
-- O trigger de `updated_at` fica desligado só durante o backfill, senão
-- todo documento antigo ganharia "atualizado agora" e a lista perderia
-- a ordem real.
ALTER TABLE ai_knowledge_documents
  DISABLE TRIGGER ai_knowledge_documents_updated_at;

UPDATE ai_knowledge_documents d
   SET char_count   = char_length(d.content),
       content_hash = encode(sha256(convert_to(d.content, 'UTF8')), 'hex'),
       chunk_count  = (SELECT count(*) FROM ai_knowledge_chunks c WHERE c.document_id = d.id),
       indexed_at   = d.updated_at
 WHERE d.content_hash IS NULL;

ALTER TABLE ai_knowledge_documents
  ENABLE TRIGGER ai_knowledge_documents_updated_at;

-- Varredura de reserva (D-9): só enxerga o que está em andamento.
CREATE INDEX IF NOT EXISTS ai_knowledge_documents_indexing_idx
  ON ai_knowledge_documents (created_at)
  WHERE status IN ('pending', 'indexing');

-- Idempotência por conteúdo (não único: contas antigas podem ter texto
-- repetido, e um UNIQUE derrubaria a migração).
CREATE INDEX IF NOT EXISTS ai_knowledge_documents_account_hash_idx
  ON ai_knowledge_documents (account_id, content_hash)
  WHERE content_hash IS NOT NULL;

COMMENT ON COLUMN ai_knowledge_documents.status IS
  'SPEC 089 D-9: pending (aguardando indexacao) | indexing | ready | error. Quem muda e o servidor (after() da rota e a fase de varredura do cron); o cliente nunca precisa escrever aqui.';
COMMENT ON COLUMN ai_knowledge_documents.content_hash IS
  'SHA-256 (hex) do texto de `content`. Mesmo hash na conta = mesmo documento (idempotencia, SPEC 089 §5.2).';
COMMENT ON COLUMN ai_knowledge_documents.is_enabled IS
  'FALSE tira o documento da recuperacao sem apagar (SPEC 089 §5.2).';

-- ------------------------------------------------------------
-- 2) ai_knowledge_chunks
-- ------------------------------------------------------------
ALTER TABLE ai_knowledge_chunks
  ADD COLUMN IF NOT EXISTS heading         TEXT,
  ADD COLUMN IF NOT EXISTS embedding_model TEXT;

-- Fatias antigas com vetor vieram todas do `text-embedding-3-small` da
-- OpenAI (único modelo até a F1). Sem isto, a F3 trataria como "outro
-- modelo" tudo que já existe.
UPDATE ai_knowledge_chunks
   SET embedding_model = 'text-embedding-3-small'
 WHERE embedding IS NOT NULL AND embedding_model IS NULL;

COMMENT ON COLUMN ai_knowledge_chunks.heading IS
  'SPEC 089 D-12: titulo da secao (cabecalho Markdown ou titulo do documento) que foi prefixado a `content`.';
COMMENT ON COLUMN ai_knowledge_chunks.embedding_model IS
  'SPEC 089 D-4: identificador PEDIDO ao provedor de embeddings (ex.: text-embedding-3-small; openai/text-embedding-3-small no OpenRouter). NULL = sem vetor.';

-- ------------------------------------------------------------
-- 3) Quota `knowledge_documents`
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_knowledge_document_quota()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_used  BIGINT;
  v_limit INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE account_usage_counters
       SET value = GREATEST(value - 1, 0), updated_at = NOW()
     WHERE account_id = OLD.account_id AND metric = 'knowledge_documents';
    RETURN OLD;
  END IF;

  -- INSERT: incrementa-depois-checa, porque o UPDATE do contador é o lock
  -- que serializa a corrida (mesmo padrão de enforce_form_quota, 098).
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  VALUES (NEW.account_id, 'knowledge_documents', 1, NOW())
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = account_usage_counters.value + 1, updated_at = NOW()
  RETURNING value INTO v_used;

  v_limit := plan_limit(NEW.account_id, 'knowledge_documents');

  IF v_limit IS NOT NULL AND v_used > v_limit THEN
    -- Contrato com src/lib/plans/errors.ts — mudou de um lado, muda dos dois.
    RAISE EXCEPTION 'QUOTA_EXCEEDED:knowledge_documents:%:%', v_used, v_limit
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_knowledge_document_quota() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_knowledge_document_quota() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_knowledge_document_quota() FROM anon;
REVOKE ALL ON FUNCTION public.enforce_knowledge_document_quota() FROM authenticated;

DROP TRIGGER IF EXISTS enforce_knowledge_document_quota_trigger ON ai_knowledge_documents;
CREATE TRIGGER enforce_knowledge_document_quota_trigger
  AFTER INSERT OR DELETE ON ai_knowledge_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_knowledge_document_quota();

-- Contador das contas que já têm documentos.
INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
SELECT account_id, 'knowledge_documents', count(*), NOW()
  FROM ai_knowledge_documents
 GROUP BY account_id
ON CONFLICT (account_id, metric)
DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

-- recount_account_usage — corpo da 098 + documentos da base.
CREATE OR REPLACE FUNCTION public.recount_account_usage(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  SELECT p_account_id, 'contacts', count(*), NOW()
  FROM contacts WHERE account_id = p_account_id
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  SELECT p_account_id, 'forms', count(*), NOW()
  FROM forms WHERE account_id = p_account_id AND status <> 'archived'
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

  -- Mês corrente em America/Sao_Paulo. Respostas apagadas não voltam ao
  -- contador por trigger; aqui o recálculo segue as linhas que existem.
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  SELECT p_account_id, form_month_metric(NOW()), count(*), NOW()
  FROM form_responses
  WHERE account_id = p_account_id
    AND status = 'completed'
    AND form_month_metric(completed_at) = form_month_metric(NOW())
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  SELECT p_account_id, 'form_upload_bytes', COALESCE(sum(upload_bytes), 0), NOW()
  FROM form_responses
  WHERE account_id = p_account_id AND status = 'completed'
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();

  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  SELECT p_account_id, 'knowledge_documents', count(*), NOW()
  FROM ai_knowledge_documents WHERE account_id = p_account_id
  ON CONFLICT (account_id, metric)
  DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
END;
$$;

ALTER FUNCTION public.recount_account_usage(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.recount_account_usage(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recount_account_usage(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.recount_account_usage(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.recount_account_usage(UUID) TO service_role;

-- ------------------------------------------------------------
-- 4) RPCs antigas de recuperação: respeitam `is_enabled`
-- ------------------------------------------------------------
-- Mesma assinatura e mesmas colunas de retorno da 030. A RPC híbrida
-- (F3) nasce já com o filtro.
-- SECURITY INVOKER (como a 032): a RLS de ai_knowledge_chunks decide quem
-- lê. A versão original desta migração as recriou como DEFINER, o que
-- desfazia a 032 (leitura entre contas); corrigido na 104.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_fts(
  p_account_id  uuid,
  p_query       text,
  p_match_count integer
)
RETURNS TABLE (id uuid, content text, rank real) AS $$
  SELECT c.id,
         c.content,
         ts_rank(c.fts, plainto_tsquery('simple', p_query)) AS rank
  FROM ai_knowledge_chunks c
  JOIN ai_knowledge_documents d ON d.id = c.document_id
  WHERE c.account_id = p_account_id
    AND d.account_id = p_account_id
    AND d.is_enabled
    AND c.fts @@ plainto_tsquery('simple', p_query)
  ORDER BY rank DESC
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(
  p_account_id      uuid,
  p_query_embedding text,
  p_match_count     integer
)
RETURNS TABLE (id uuid, content text, distance real) AS $$
  SELECT c.id,
         c.content,
         (c.embedding <=> p_query_embedding::vector(1536)) AS distance
  FROM ai_knowledge_chunks c
  JOIN ai_knowledge_documents d ON d.id = c.document_id
  WHERE c.account_id = p_account_id
    AND d.account_id = p_account_id
    AND d.is_enabled
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> p_query_embedding::vector(1536)
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 5) Asserções — falham alto
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  IF to_regclass('public.ai_knowledge_documents') IS NULL THEN
    RAISE EXCEPTION '103: ai_knowledge_documents ausente — rode a 030 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'plan_limit') THEN
    RAISE EXCEPTION '103: plan_limit() ausente — rode a 067 primeiro.' USING ERRCODE = '55006';
  END IF;

  -- Colunas novas.
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ai_knowledge_documents'
         AND column_name IN ('source_type','source_name','source_url','mime_type','status',
                             'index_error','index_attempts','index_started_at','chunk_count',
                             'char_count','content_hash','is_enabled','tags','indexed_at')) <> 14 THEN
    RAISE EXCEPTION '103: colunas de ai_knowledge_documents incompletas.' USING ERRCODE = '55006';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ai_knowledge_chunks'
         AND column_name IN ('heading','embedding_model')) <> 2 THEN
    RAISE EXCEPTION '103: colunas de ai_knowledge_chunks incompletas.' USING ERRCODE = '55006';
  END IF;

  -- F3 não entrou aqui.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'ai_knowledge_chunks'
                AND column_name = 'fts_pt') THEN
    RAISE EXCEPTION '103: fts_pt e da F3, nao da F2.' USING ERRCODE = '55006';
  END IF;

  -- Nenhuma linha antiga ficou sem hash nem em estado fora do esperado.
  IF EXISTS (SELECT 1 FROM ai_knowledge_documents WHERE content_hash IS NULL) THEN
    RAISE EXCEPTION '103: documento sem content_hash apos o backfill.' USING ERRCODE = '55006';
  END IF;

  -- Função interna da quota: ninguém além do dono.
  v_fn := 'public.enforce_knowledge_document_quota()';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '103: % executavel por anon/authenticated/PUBLIC.', v_fn USING ERRCODE = '55006';
  END IF;

  -- recount_account_usage continua só do service_role.
  v_fn := 'public.recount_account_usage(uuid)';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '103: privilegios de % errados.', v_fn USING ERRCODE = '55006';
  END IF;

  -- As duas RPCs de recuperação: anon sem EXECUTE, SECURITY DEFINER com
  -- search_path fixo, e o filtro de is_enabled presente.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.match_ai_knowledge_fts(uuid,text,integer)',
    'public.match_ai_knowledge_semantic(uuid,text,integer)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '103: % executavel por anon/PUBLIC.', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc
       WHERE oid = v_fn::regprocedure
         AND NOT prosecdef
         AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c = 'search_path=public')
         AND prosrc LIKE '%is_enabled%'
    ) THEN
      RAISE EXCEPTION '103: % e SECURITY DEFINER, ou sem search_path fixo ou filtro is_enabled.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgname = 'enforce_knowledge_document_quota_trigger' AND NOT tgisinternal) THEN
    RAISE EXCEPTION '103: enforce_knowledge_document_quota_trigger ausente.' USING ERRCODE = '55006';
  END IF;
END;
$$;
```

### A.2.3 `supabase/migrations/104_ai_knowledge_hybrid.sql`

**Cópia literal** (384 linhas). `unaccent`, `fts_pt`, **`match_ai_knowledge_hybrid`** (definição final), `ai_usage_log.knowledge_document_ids`. A parte final recria as funções antigas, removidas na 104b.

```sql
-- ============================================================
-- 104_ai_knowledge_hybrid.sql — SPEC 089 F3 (recuperação híbrida)
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor).
-- Idempotente. Depende da 103 (colunas `is_enabled`, `status`,
-- `embedding_model`) e da 102 (`ai_usage_log.cost_usd`).
--
-- 1. Extensão `unaccent` (schema `extensions`) e o wrapper IMMUTABLE
--    `ai_unaccent(text)`. `unaccent()` é STABLE (consulta o dicionário pelo
--    search_path), e coluna gerada exige expressão IMMUTABLE. O wrapper usa
--    a forma de 2 argumentos com o dicionário fixado
--    (`extensions.unaccent`), que é determinística para um dicionário
--    dado — é o padrão documentado para índice sobre `unaccent`.
-- 2. `ai_knowledge_chunks.fts_pt`: coluna gerada
--    `to_tsvector('portuguese', ai_unaccent(content))` + índice GIN, ao lado
--    da `fts` (`simple`) atual (D-11).
-- 3. `match_ai_knowledge_hybrid` (D-10): semântica + léxica, fusão RRF
--    `1/(60+posição)`, limiar de distância, só documento `is_enabled` e
--    `ready`, filtro por `embedding_model` na parte semântica (D-4).
--    SECURITY DEFINER com search_path fixo e guarda de vínculo com a conta
--    para quem não é `service_role`.
-- 4. `ai_usage_log.knowledge_document_ids` (D-14).
-- 5. Correção de segurança nas RPCs ANTIGAS (`match_ai_knowledge_fts` e
--    `_semantic`): a 103 as recriou como SECURITY DEFINER e desfez a 032
--    (GHSA-fg5p-2qc3-jmxr). No `vn` (conferido em 2026-11-27) qualquer
--    usuário autenticado lê fatias de outra conta chamando a RPC com o
--    `account_id` alheio. Voltam a SECURITY INVOKER (RLS decide), mantendo o
--    filtro `is_enabled`. Ficam até a F3 ser validada, depois somem.
-- 6. Asserções.
--
-- Depois de aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-104-ai-knowledge-hybrid.sql`.
-- ============================================================

-- ------------------------------------------------------------
-- 1) unaccent + wrapper IMMUTABLE
-- ------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.ai_unaccent(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT extensions.unaccent('extensions.unaccent'::regdictionary, p_text);
$$;

COMMENT ON FUNCTION public.ai_unaccent(text) IS
  'SPEC 089 D-11: unaccent IMMUTABLE (dicionario fixado) para a coluna gerada fts_pt. Nao use para outra coisa.';

-- Função pura, sem dado de conta. EXECUTE só a quem escreve fatias (a coluna
-- gerada é avaliada com o privilégio de quem faz o INSERT/UPDATE) e a RPC.
REVOKE ALL ON FUNCTION public.ai_unaccent(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ai_unaccent(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.ai_unaccent(text) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 2) fts_pt + GIN
-- ------------------------------------------------------------
ALTER TABLE public.ai_knowledge_chunks
  ADD COLUMN IF NOT EXISTS fts_pt tsvector
  GENERATED ALWAYS AS (to_tsvector('portuguese', public.ai_unaccent(content))) STORED;

CREATE INDEX IF NOT EXISTS ai_knowledge_chunks_fts_pt_idx
  ON public.ai_knowledge_chunks USING gin (fts_pt);

COMMENT ON COLUMN public.ai_knowledge_chunks.fts_pt IS
  'SPEC 089 D-11: tsvector portuguese + unaccent, ao lado de fts (simple).';

-- ------------------------------------------------------------
-- 3) match_ai_knowledge_hybrid
-- ------------------------------------------------------------
-- p_query            texto para a busca léxica, em sintaxe websearch
--                    (aspas, "or", "-"); o cliente (TS) monta "a or b or c".
-- p_query_embedding  literal pgvector '[0.1,...]' ou NULL (sem chave de
--                    embeddings: só a parte léxica).
-- p_embedding_model  identificador PEDIDO ao provedor; a comparação trata
--                    'openai/text-embedding-3-small' e 'text-embedding-3-small'
--                    como o mesmo modelo (mesmo modelo de 1536 dimensões por
--                    dois provedores), D-4.
-- p_max_distance     limiar de distância cosseno (0..2); NULL = sem limiar.
--                    Fatia semântica acima dele só entra se casar na léxica.
--
-- Retorno: uma linha por fatia, ordenada por `score` (soma RRF). `source` diz
-- de onde veio: 'semantic', 'lexical' ou 'both'.
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_hybrid(
  p_account_id      uuid,
  p_query           text,
  p_query_embedding text,
  p_embedding_model text,
  p_match_count     integer,
  p_max_distance    real
)
RETURNS TABLE (
  chunk_id     uuid,
  document_id  uuid,
  title        text,
  heading      text,
  content      text,
  distance     real,
  lexical_rank real,
  score        double precision,
  source       text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count    integer := LEAST(GREATEST(COALESCE(p_match_count, 5), 1), 20);
  v_pool     integer;
  v_query    text    := left(btrim(COALESCE(p_query, '')), 2000);
  v_max      real    := COALESCE(p_max_distance, 2);
  v_model    text    := regexp_replace(btrim(COALESCE(p_embedding_model, '')), '^openai/', '');
  v_vec      vector(1536);
  v_q_pt     tsquery := ''::tsquery;
  v_q_simple tsquery := ''::tsquery;
  v_prev_scan text;
BEGIN
  IF p_account_id IS NULL THEN
    RETURN;
  END IF;

  -- Guarda obrigatória: a função roda como o dono (RLS desligada). O motor
  -- (auto-reply) chama como service_role; a sessão do painel como
  -- authenticated, e precisa ser membro da conta pedida.
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT is_account_member(p_account_id) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  v_pool := LEAST(v_count * 4, 80);

  -- Semântica só com vetor E modelo. Vetor mal formado levanta erro (o
  -- cliente TS monta o literal; quem chama direto com lixo recebe o erro).
  IF p_query_embedding IS NOT NULL AND btrim(p_query_embedding) <> '' AND v_model <> '' THEN
    v_vec := p_query_embedding::vector(1536);
    -- O índice HNSW devolve os ef_search vizinhos de TODAS as contas e só
    -- depois filtra; a varredura iterativa (pgvector 0.8) continua até
    -- achar o suficiente da conta. Melhor esforço: GUC ausente não quebra.
    BEGIN
      v_prev_scan := current_setting('hnsw.iterative_scan', true);
      PERFORM set_config('hnsw.iterative_scan', 'strict_order', true);
    EXCEPTION WHEN OTHERS THEN
      v_prev_scan := NULL;
    END;
  END IF;

  IF v_query <> '' THEN
    v_q_pt     := websearch_to_tsquery('portuguese'::regconfig, public.ai_unaccent(v_query));
    v_q_simple := websearch_to_tsquery('simple'::regconfig, v_query);
  END IF;

  RETURN QUERY
  WITH sem AS (
    SELECT c.id AS cid,
           (c.embedding <=> v_vec)::real AS dist,
           row_number() OVER (ORDER BY c.embedding <=> v_vec, c.id) AS pos
      FROM ai_knowledge_chunks c
      JOIN ai_knowledge_documents d ON d.id = c.document_id
     WHERE v_vec IS NOT NULL
       AND c.account_id = p_account_id
       AND d.account_id = p_account_id
       AND d.is_enabled
       AND d.status = 'ready'
       AND c.embedding IS NOT NULL
       AND regexp_replace(COALESCE(c.embedding_model, ''), '^openai/', '') = v_model
     ORDER BY c.embedding <=> v_vec, c.id
     LIMIT v_pool
  ),
  lex AS (
    SELECT c.id AS cid,
           GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple))::real AS lrank,
           row_number() OVER (
             ORDER BY GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple)) DESC, c.id
           ) AS pos
      FROM ai_knowledge_chunks c
      JOIN ai_knowledge_documents d ON d.id = c.document_id
     WHERE v_query <> ''
       AND c.account_id = p_account_id
       AND d.account_id = p_account_id
       AND d.is_enabled
       AND d.status = 'ready'
       AND (c.fts_pt @@ v_q_pt OR c.fts @@ v_q_simple)
     ORDER BY GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple)) DESC, c.id
     LIMIT v_pool
  ),
  fused AS (
    SELECT COALESCE(s.cid, l.cid) AS cid,
           s.dist,
           l.lrank,
           (s.dist IS NOT NULL AND s.dist <= v_max) AS sem_ok,
           (l.cid IS NOT NULL) AS lex_ok,
           (CASE WHEN s.dist IS NOT NULL AND s.dist <= v_max
                 THEN 1.0 / (60 + s.pos) ELSE 0 END
            + CASE WHEN l.cid IS NOT NULL
                   THEN 1.0 / (60 + l.pos) ELSE 0 END)::double precision AS score
      FROM sem s
      FULL OUTER JOIN lex l ON l.cid = s.cid
  )
  SELECT c.id,
         c.document_id,
         d.title,
         c.heading,
         c.content,
         f.dist,
         f.lrank,
         f.score,
         CASE WHEN f.sem_ok AND f.lex_ok THEN 'both'
              WHEN f.sem_ok THEN 'semantic'
              ELSE 'lexical' END
    FROM fused f
    JOIN ai_knowledge_chunks c ON c.id = f.cid
    JOIN ai_knowledge_documents d ON d.id = c.document_id
   WHERE (f.sem_ok OR f.lex_ok)
     AND c.account_id = p_account_id
   ORDER BY f.score DESC, f.dist ASC NULLS LAST, c.id
   LIMIT v_count;

  -- set_config(..., true) vale até o fim da transação de quem chamou:
  -- devolve o valor anterior (RETURN QUERY já terminou a consulta).
  IF v_prev_scan IS NOT NULL THEN
    BEGIN
      PERFORM set_config('hnsw.iterative_scan', NULLIF(v_prev_scan, ''), true);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
END;
$$;

ALTER FUNCTION public.match_ai_knowledge_hybrid(uuid, text, text, text, integer, real) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_hybrid(uuid, text, text, text, integer, real) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_hybrid(uuid, text, text, text, integer, real) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_hybrid(uuid, text, text, text, integer, real) TO authenticated, service_role;

COMMENT ON FUNCTION public.match_ai_knowledge_hybrid(uuid, text, text, text, integer, real) IS
  'SPEC 089 D-10: recuperacao hibrida (semantica + lexical pt, fusao RRF 1/(60+pos), limiar de distancia). DEFINER: guarda de vinculo com a conta no corpo.';

-- ------------------------------------------------------------
-- 4) ai_usage_log.knowledge_document_ids (D-14)
-- ------------------------------------------------------------
ALTER TABLE public.ai_usage_log
  ADD COLUMN IF NOT EXISTS knowledge_document_ids uuid[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.ai_usage_log.knowledge_document_ids IS
  'SPEC 089 D-14: documentos da base cujas fatias entraram no prompt desta chamada.';

-- ------------------------------------------------------------
-- 5) RPCs antigas: de volta a SECURITY INVOKER (corrige a 103)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_ai_knowledge_fts(
  p_account_id  uuid,
  p_query       text,
  p_match_count integer
)
RETURNS TABLE (id uuid, content text, rank real) AS $$
  SELECT c.id,
         c.content,
         ts_rank(c.fts, plainto_tsquery('simple', p_query)) AS rank
  FROM ai_knowledge_chunks c
  JOIN ai_knowledge_documents d ON d.id = c.document_id
  WHERE c.account_id = p_account_id
    AND d.account_id = p_account_id
    AND d.is_enabled
    AND c.fts @@ plainto_tsquery('simple', p_query)
  ORDER BY rank DESC
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

CREATE OR REPLACE FUNCTION public.match_ai_knowledge_semantic(
  p_account_id      uuid,
  p_query_embedding text,
  p_match_count     integer
)
RETURNS TABLE (id uuid, content text, distance real) AS $$
  SELECT c.id,
         c.content,
         (c.embedding <=> p_query_embedding::vector(1536)) AS distance
  FROM ai_knowledge_chunks c
  JOIN ai_knowledge_documents d ON d.id = c.document_id
  WHERE c.account_id = p_account_id
    AND d.account_id = p_account_id
    AND d.is_enabled
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> p_query_embedding::vector(1536)
  LIMIT GREATEST(p_match_count, 0);
$$ LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public;

REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_fts(uuid, text, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_knowledge_semantic(uuid, text, integer) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 6) Asserções — falham alto
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'ai_knowledge_chunks'
                    AND column_name = 'embedding_model') THEN
    RAISE EXCEPTION '104: rode a 103 primeiro (ai_knowledge_chunks.embedding_model ausente).' USING ERRCODE = '55006';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'ai_knowledge_chunks'
                    AND column_name = 'fts_pt' AND is_generated = 'ALWAYS') THEN
    RAISE EXCEPTION '104: fts_pt ausente ou nao e coluna gerada.' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes
                  WHERE schemaname = 'public' AND indexname = 'ai_knowledge_chunks_fts_pt_idx') THEN
    RAISE EXCEPTION '104: indice GIN de fts_pt ausente.' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'ai_usage_log'
                    AND column_name = 'knowledge_document_ids') THEN
    RAISE EXCEPTION '104: ai_usage_log.knowledge_document_ids ausente.' USING ERRCODE = '55006';
  END IF;

  -- Sanidade do wrapper: acento some, e o resultado é o esperado.
  IF public.ai_unaccent('preço ação côr') <> 'preco acao cor' THEN
    RAISE EXCEPTION '104: ai_unaccent nao removeu acentos.' USING ERRCODE = '55006';
  END IF;
  -- "preços" e "preço" casam em portuguese (radical).
  IF NOT (to_tsvector('portuguese', public.ai_unaccent('o preço do plano'))
          @@ websearch_to_tsquery('portuguese'::regconfig, public.ai_unaccent('preços'))) THEN
    RAISE EXCEPTION '104: "precos" nao casou "preco" em portuguese.' USING ERRCODE = '55006';
  END IF;

  -- A RPC híbrida: DEFINER, search_path fixo, guarda no corpo, anon e PUBLIC
  -- sem EXECUTE, authenticated e service_role com.
  v_fn := 'public.match_ai_knowledge_hybrid(uuid,text,text,text,integer,real)';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '104: privilegios de % errados.', v_fn USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE oid = v_fn::regprocedure
       AND prosecdef
       AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%')
       AND prosrc LIKE '%is_account_member%'
       AND prosrc LIKE '%is_enabled%'
  ) THEN
    RAISE EXCEPTION '104: % sem SECURITY DEFINER, search_path fixo, guarda de conta ou filtro is_enabled.', v_fn USING ERRCODE = '55006';
  END IF;

  v_fn := 'public.ai_unaccent(text)';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '104: % executavel por anon/PUBLIC.', v_fn USING ERRCODE = '55006';
  END IF;

  -- As antigas: INVOKER (a RLS decide), sem anon.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.match_ai_knowledge_fts(uuid,text,integer)',
    'public.match_ai_knowledge_semantic(uuid,text,integer)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '104: % executavel por anon/PUBLIC.', v_fn USING ERRCODE = '55006';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef) THEN
      RAISE EXCEPTION '104: % ainda e SECURITY DEFINER (leitura entre contas).', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosrc LIKE '%is_enabled%') THEN
      RAISE EXCEPTION '104: % perdeu o filtro is_enabled.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;
END;
$$;
```

### A.2.4 `supabase/migrations/104b_ai_knowledge_drop_legacy_rpcs.sql`

**Cópia literal** (34 linhas). Remove as duas funções de busca antigas. Só depois de o código que usa a híbrida estar em produção.

```sql
-- ============================================================
-- 104b_ai_knowledge_drop_legacy_rpcs.sql — SPEC 089 F3 (limpeza)
--
-- Apaga as duas RPCs de recuperação anteriores à F3,
-- `match_ai_knowledge_fts` e `match_ai_knowledge_semantic` (030, 032, 103,
-- 104). A `match_ai_knowledge_hybrid` (104) as substitui, e o código deixou
-- de chamá-las (a reserva `retrieveLegacy` foi removida).
--
-- ⚠️ ORDEM DE APLICAÇÃO: só aplique DEPOIS de o código da F3 estar em
-- produção. O código da F2 (o que roda hoje em `zap.local.ia.br`) ainda chama
-- essas duas funções; apagá-las antes faz a recuperação da base falhar em
-- silêncio (melhor esforço: o agente passa a responder sem a base).
--
-- ⚠️ Reaplicar a 103 ou a 104 depois desta recria as duas funções (como INVOKER,
-- inofensivas, mas sem uso): apague-as de novo com esta migração.
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor. Idempotente.
-- ============================================================

DROP FUNCTION IF EXISTS public.match_ai_knowledge_fts(uuid, text, integer);
DROP FUNCTION IF EXISTS public.match_ai_knowledge_semantic(uuid, text, integer);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
                AND p.proname IN ('match_ai_knowledge_fts', 'match_ai_knowledge_semantic')) THEN
    RAISE EXCEPTION '104b: RPC antiga ainda existe (outra sobrecarga?).' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.match_ai_knowledge_hybrid(uuid,text,text,text,integer,real)') IS NULL THEN
    RAISE EXCEPTION '104b: match_ai_knowledge_hybrid ausente — rode a 104 primeiro.' USING ERRCODE = '55006';
  END IF;
END;
$$;
```

### A.2.5 `supabase/migrations/105_ai_tools_config.sql`

**Cópia literal** (79 linhas). `ai_configs.tools_config`, `ai_usage_log.steps` e `tool_calls`.

```sql
-- ============================================================
-- 105_ai_tools_config.sql — SPEC 089 F4 (motor de ferramentas)
--
--   1. ai_configs.tools_config jsonb: liga/desliga por ferramenta e as
--      listas permitidas da conta (D-16). Formato (snake_case):
--        { "search_knowledge":    { "enabled": true },
--          "get_contact_profile": { "enabled": true,
--                                   "visible_fields": ["email", "tags",
--                                                      "custom:<uuid>"] },
--          "list_contact_deals":  { "enabled": true,
--                                   "pipeline_ids": ["<uuid>"] } }
--      Nasce '{}' = toda ferramenta DESLIGADA. O código (parseToolsConfig)
--      descarta chave desconhecida e trata lista vazia como "nada
--      permitido". Sem tela até a F5 (aba Ferramentas): liga-se por SQL.
--   2. ai_usage_log.steps / tool_calls: só em turno com ferramentas.
--      Uma linha por resposta; os tokens e o custo já vêm somados dos
--      passos. Nulos = turno sem ferramentas (como antes).
--
-- Fica para a 105b (F5): ai_tool_calls (auditoria), quota
-- ai_tool_calls_month. Para a 105c (F6): ai_custom_tools.
--
-- Esta migração não cria função nem tabela: nenhum GRANT/REVOKE novo. As
-- colunas herdam a RLS e os privilégios de ai_configs e ai_usage_log
-- (o admin lê e grava a própria config; ai_usage_log não tem INSERT para
-- authenticated).
--
-- Pode ser aplicada antes ou depois do deploy do código da F4: sem a
-- coluna, loadAiConfig relê sem tools_config e loga (ferramentas
-- desligadas, o resto funciona). Para ligar ferramentas, aplique-a.
--
-- Idempotente — pode rodar de novo. Nada de URL ou segredo do deploy aqui.
-- ============================================================

-- 1) Configuração das ferramentas por conta.
ALTER TABLE public.ai_configs
  ADD COLUMN IF NOT EXISTS tools_config jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.ai_configs
  DROP CONSTRAINT IF EXISTS ai_configs_tools_config_object_check;
ALTER TABLE public.ai_configs
  ADD CONSTRAINT ai_configs_tools_config_object_check
  CHECK (jsonb_typeof(tools_config) = 'object');

COMMENT ON COLUMN public.ai_configs.tools_config IS
  'SPEC 089 D-16: per-tool on/off and allow-lists. {} = every tool off.';

-- 2) Passos e chamadas de ferramenta por resposta.
ALTER TABLE public.ai_usage_log
  ADD COLUMN IF NOT EXISTS steps smallint,
  ADD COLUMN IF NOT EXISTS tool_calls smallint;

ALTER TABLE public.ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_steps_check;
ALTER TABLE public.ai_usage_log
  ADD CONSTRAINT ai_usage_log_steps_check
  CHECK (steps IS NULL OR steps BETWEEN 1 AND 20);

ALTER TABLE public.ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_tool_calls_check;
ALTER TABLE public.ai_usage_log
  ADD CONSTRAINT ai_usage_log_tool_calls_check
  CHECK (tool_calls IS NULL OR tool_calls BETWEEN 0 AND 200);

-- 3) Asserções: a migração deixa o que promete.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ai_configs'
       AND column_name = 'tools_config' AND is_nullable = 'NO'
  ) THEN
    RAISE EXCEPTION '105: ai_configs.tools_config ausente ou anulavel';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ai_usage_log'
         AND column_name IN ('steps', 'tool_calls')) <> 2 THEN
    RAISE EXCEPTION '105: ai_usage_log.steps/tool_calls ausentes';
  END IF;
END $$;
```

## A.3 Auditoria, ferramenta HTTP, ajuste do agente (106 a 108)

### A.3.1 `supabase/migrations/106_ai_tool_calls.sql`

**Cópia literal** (345 linhas). `ai_tool_calls`, `claim_ai_tool_call` (**versão superada** pela 110), **`finish_ai_tool_call`** (definição final). **Depende do CRM:** recria o `CHECK` de `account_activity_log.resource_type` com a lista fixa de recursos do CRM mais `'ai'`.

```sql
-- ============================================================
-- 106_ai_tool_calls.sql — SPEC 089 F5 (ferramentas de escrita do agente)
--
--   1. ai_tool_calls: auditoria de TODA chamada de ferramenta de um turno
--      real do auto-reply (leitura e escrita), uma linha por chamada,
--      gravada ANTES de a ferramenta rodar (estado 'started') e fechada
--      depois ('ok' | 'error' | 'timeout'). Chamada recusada pelo banco
--      (teto de escritas por conversa, quota do plano) também vira linha,
--      com estado 'refused'. Só de inserção para o cliente: ninguém tem
--      INSERT/UPDATE/DELETE direto na tabela, nem o service_role; a
--      escrita passa pelas duas RPCs abaixo (SECURITY DEFINER).
--   2. claim_ai_tool_call(): reivindica a chamada de forma ATÔMICA — uma
--      só transação confere a conversa da conta (e a trava), a
--      idempotência (account_id, call_key), o teto de escritas por
--      conversa (SPEC 089 P-6: 10) e a quota mensal de plano
--      `ai_tool_calls_month` (D-20: ausente = ilimitado; o banco decide,
--      regra 1 de planos-quotas-admin.md), e insere a linha 'started'.
--      O contador do mês é `ai_tool_calls:YYYY-MM` em
--      account_usage_counters (America/Sao_Paulo, como form_responses).
--      EXCEÇÃO: `handoff_to_human` nunca é recusado pelo teto nem pela quota
--      (e não gasta quota): é a saída de emergência, e um agente que bateu
--      no limite ainda precisa conseguir passar a conversa a uma pessoa. A
--      chamada continua auditada (linha 'started').
--   3. finish_ai_tool_call(): fecha uma linha 'started' (uma vez).
--   4. account_activity_log.resource_type aceita 'ai' (o registro de
--      atividade da SPEC 075 ganha as ações `ai.tool_*`, ator 'system').
--
-- Privilégios (supabase-rls-mcp.md): as duas funções só dão EXECUTE a
-- service_role (REVOKE de PUBLIC, anon e authenticated); a tabela só dá
-- SELECT a authenticated, e a policy deixa admin+ ler o PRÓPRIO
-- histórico. A conta apagada leva as linhas junto (CASCADE); conversa ou
-- contato apagados viram NULL (a auditoria sobrevive).
--
-- Retenção (SPEC 089 P-5) ainda é pendência: nada apaga estas linhas.
--
-- Idempotente — pode rodar de novo. Nada de URL ou segredo do deploy aqui.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Tabela de auditoria
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_tool_calls (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  contact_id      uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  mode            text NOT NULL
                    CHECK (mode IN ('auto_reply', 'draft', 'playground', 'eval')),
  tool            text NOT NULL CHECK (char_length(tool) BETWEEN 1 AND 64),
  risk            text NOT NULL CHECK (risk IN ('read', 'write')),
  -- `<turno>:<id da chamada>`: o mesmo par nunca executa duas vezes.
  call_key        text NOT NULL CHECK (char_length(call_key) BETWEEN 1 AND 200),
  -- Argumentos JÁ com dado pessoal mascarado pelo código (SPEC 089 §8).
  input           jsonb NOT NULL DEFAULT '{}'::jsonb
                    CHECK (octet_length(input::text) <= 4096),
  output_summary  text CHECK (output_summary IS NULL OR char_length(output_summary) <= 500),
  status          text NOT NULL DEFAULT 'started'
                    CHECK (status IN ('started', 'ok', 'error', 'timeout', 'refused')),
  error_code      text CHECK (error_code IS NULL OR char_length(error_code) <= 64),
  duration_ms     integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);

COMMENT ON TABLE public.ai_tool_calls IS
  'SPEC 089 F5: auditoria append-only das chamadas de ferramenta do agente de IA (auto-reply). Escrita só pelas RPCs claim_ai_tool_call / finish_ai_tool_call.';

CREATE UNIQUE INDEX IF NOT EXISTS ai_tool_calls_account_call_key_idx
  ON public.ai_tool_calls (account_id, call_key);
CREATE INDEX IF NOT EXISTS ai_tool_calls_account_created_idx
  ON public.ai_tool_calls (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_tool_calls_conversation_writes_idx
  ON public.ai_tool_calls (conversation_id)
  WHERE risk = 'write' AND status <> 'refused';

ALTER TABLE public.ai_tool_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_tool_calls_select ON public.ai_tool_calls;
CREATE POLICY ai_tool_calls_select ON public.ai_tool_calls
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

-- Só leitura para o cliente; nenhum INSERT/UPDATE/DELETE direto, nem para
-- o service_role (a escrita é das RPCs, que rodam como o dono).
REVOKE ALL ON public.ai_tool_calls FROM PUBLIC;
REVOKE ALL ON public.ai_tool_calls FROM anon;
REVOKE ALL ON public.ai_tool_calls FROM authenticated;
REVOKE ALL ON public.ai_tool_calls FROM service_role;
GRANT SELECT ON public.ai_tool_calls TO authenticated;
GRANT SELECT ON public.ai_tool_calls TO service_role;

-- ------------------------------------------------------------
-- 2) claim_ai_tool_call — reivindicação atômica
-- ------------------------------------------------------------
-- outcome:
--   'claimed'               linha 'started' criada (call_id)
--   'duplicate'             o mesmo call_key já existe (call_id da existente)
--   'conversation_not_found' conversa inexistente ou de outra conta
--   'write_cap_reached'     teto de escritas da conversa (linha 'refused')
--   'quota_exceeded'        quota ai_tool_calls_month (linha 'refused')
-- `used`/`limit`: uso do mês e teto do plano (limit NULL = ilimitado).
CREATE OR REPLACE FUNCTION public.claim_ai_tool_call(
  p_account_id      uuid,
  p_conversation_id uuid,
  p_mode            text,
  p_tool            text,
  p_risk            text,
  p_call_key        text,
  p_input           jsonb,
  p_max_writes      integer
)
RETURNS TABLE (outcome text, call_id uuid, used integer, "limit" integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_contact_id uuid;
  v_existing   uuid;
  v_writes     integer;
  v_metric     text;
  v_limit      integer;
  v_used       integer;
  v_id         uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'claim_ai_tool_call: forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_risk NOT IN ('read', 'write') THEN
    RAISE EXCEPTION 'claim_ai_tool_call: invalid risk' USING ERRCODE = '22023';
  END IF;

  -- A conversa tem de ser DESTA conta. O contato é o da linha, nunca um
  -- parâmetro (D-16). FOR UPDATE serializa as chamadas da mesma conversa,
  -- então o teto de escritas não estoura por corrida.
  SELECT c.contact_id
    INTO v_contact_id
    FROM public.conversations c
   WHERE c.id = p_conversation_id
     AND c.account_id = p_account_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'conversation_not_found'::text, NULL::uuid, 0, NULL::integer;
    RETURN;
  END IF;

  SELECT t.id INTO v_existing
    FROM public.ai_tool_calls t
   WHERE t.account_id = p_account_id AND t.call_key = p_call_key;
  IF FOUND THEN
    RETURN QUERY SELECT 'duplicate'::text, v_existing, 0, NULL::integer;
    RETURN;
  END IF;

  -- A saída de emergência não passa pelo teto nem pela quota (ver o
  -- cabeçalho); segue auditada.
  IF p_tool = 'handoff_to_human' THEN
    INSERT INTO public.ai_tool_calls
      (account_id, conversation_id, contact_id, mode, tool, risk, call_key, input)
    VALUES
      (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
       p_call_key, COALESCE(p_input, '{}'::jsonb))
    RETURNING id INTO v_id;
    RETURN QUERY SELECT 'claimed'::text, v_id, 0, NULL::integer;
    RETURN;
  END IF;

  v_metric := 'ai_tool_calls:'
    || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_limit := public.plan_limit(p_account_id, 'ai_tool_calls_month');

  -- Teto de escritas por conversa (padrão 10, ratificado em P-6; o valor
  -- vem do código, limitado aqui a 0–100).
  IF p_risk = 'write' THEN
    SELECT count(*)::integer INTO v_writes
      FROM public.ai_tool_calls t
     WHERE t.conversation_id = p_conversation_id
       AND t.risk = 'write'
       AND t.status <> 'refused';
    IF v_writes >= GREATEST(0, LEAST(COALESCE(p_max_writes, 10), 100)) THEN
      INSERT INTO public.ai_tool_calls
        (account_id, conversation_id, contact_id, mode, tool, risk, call_key,
         input, status, error_code, finished_at)
      VALUES
        (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
         p_call_key, COALESCE(p_input, '{}'::jsonb), 'refused',
         'write_cap_reached', now())
      RETURNING id INTO v_id;
      RETURN QUERY SELECT 'write_cap_reached'::text, v_id, v_writes, NULL::integer;
      RETURN;
    END IF;
  END IF;

  -- Quota mensal: a linha do contador é o lock (como as demais quotas).
  -- Incremento condicional: só passa se ainda há vaga.
  INSERT INTO public.account_usage_counters (account_id, metric, value, updated_at)
  VALUES (p_account_id, v_metric, 0, now())
  ON CONFLICT (account_id, metric) DO NOTHING;

  UPDATE public.account_usage_counters
     SET value = value + 1, updated_at = now()
   WHERE account_id = p_account_id
     AND metric = v_metric
     AND (v_limit IS NULL OR value < v_limit)
  RETURNING value INTO v_used;

  IF NOT FOUND THEN
    SELECT value INTO v_used
      FROM public.account_usage_counters
     WHERE account_id = p_account_id AND metric = v_metric;
    INSERT INTO public.ai_tool_calls
      (account_id, conversation_id, contact_id, mode, tool, risk, call_key,
       input, status, error_code, finished_at)
    VALUES
      (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
       p_call_key, COALESCE(p_input, '{}'::jsonb), 'refused',
       'quota_exceeded', now())
    RETURNING id INTO v_id;
    RETURN QUERY SELECT 'quota_exceeded'::text, v_id, COALESCE(v_used, 0), v_limit;
    RETURN;
  END IF;

  INSERT INTO public.ai_tool_calls
    (account_id, conversation_id, contact_id, mode, tool, risk, call_key, input)
  VALUES
    (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
     p_call_key, COALESCE(p_input, '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN QUERY SELECT 'claimed'::text, v_id, v_used, v_limit;
END;
$$;

ALTER FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM anon;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) TO service_role;

-- ------------------------------------------------------------
-- 3) finish_ai_tool_call — fecha uma linha 'started' (uma vez)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finish_ai_tool_call(
  p_call_id        uuid,
  p_status         text,
  p_error_code     text,
  p_output_summary text,
  p_duration_ms    integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'finish_ai_tool_call: forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('ok', 'error', 'timeout') THEN
    RAISE EXCEPTION 'finish_ai_tool_call: invalid status' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ai_tool_calls
     SET status = p_status,
         error_code = LEFT(p_error_code, 64),
         output_summary = LEFT(p_output_summary, 500),
         duration_ms = GREATEST(p_duration_ms, 0),
         finished_at = now()
   WHERE id = p_call_id
     AND status = 'started';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$$;

ALTER FUNCTION public.finish_ai_tool_call(uuid, text, text, text, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.finish_ai_tool_call(uuid, text, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.finish_ai_tool_call(uuid, text, text, text, integer) FROM anon;
REVOKE ALL ON FUNCTION public.finish_ai_tool_call(uuid, text, text, text, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.finish_ai_tool_call(uuid, text, text, text, integer) TO service_role;

-- ------------------------------------------------------------
-- 4) Registro de atividade: recurso novo `ai` (SPEC 075 / 089 F5)
--    O CHECK da 084/097 é recriado por nome, como a 097 fez para `form`.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.account_activity_log'::regclass
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) LIKE '%resource_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.account_activity_log DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.account_activity_log
  ADD CONSTRAINT account_activity_log_resource_type_check
  CHECK (resource_type IN (
    'message','conversation','contact','deal','broadcast',
    'automation','flow','channel','member','export',
    'plan','tag','webhook','form','ai'));

-- ------------------------------------------------------------
-- 5) Asserções (falham alto se algo ficou pela metade)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_constraint
       WHERE conrelid = 'public.account_activity_log'::regclass
         AND contype = 'c'
         AND pg_get_constraintdef(oid) LIKE '%resource_type%') <> 1 THEN
    RAISE EXCEPTION '106: account_activity_log deve ter exatamente UM check de resource_type.' USING ERRCODE = '55006';
  END IF;

  IF has_table_privilege('authenticated', 'public.ai_tool_calls', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ai_tool_calls', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ai_tool_calls', 'DELETE')
     OR has_table_privilege('anon', 'public.ai_tool_calls', 'SELECT')
     OR has_table_privilege('service_role', 'public.ai_tool_calls', 'INSERT')
     OR has_table_privilege('service_role', 'public.ai_tool_calls', 'UPDATE')
     OR has_table_privilege('service_role', 'public.ai_tool_calls', 'DELETE') THEN
    RAISE EXCEPTION '106: privilegios de ai_tool_calls fora do desenho (so SELECT para authenticated/service_role).' USING ERRCODE = '55006';
  END IF;

  IF has_function_privilege('anon', 'public.claim_ai_tool_call(uuid,uuid,text,text,text,text,jsonb,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.claim_ai_tool_call(uuid,uuid,text,text,text,text,jsonb,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.finish_ai_tool_call(uuid,text,text,text,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.finish_ai_tool_call(uuid,text,text,text,integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.claim_ai_tool_call(uuid,uuid,text,text,text,text,jsonb,integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.finish_ai_tool_call(uuid,text,text,text,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION '106: EXECUTE das RPCs de auditoria fora do desenho (so service_role).' USING ERRCODE = '55006';
  END IF;
END $$;
```

### A.3.2 `supabase/migrations/107_ai_custom_tools.sql`

**Cópia literal** (193 linhas). `ai_custom_tools`, privilégio por coluna que esconde `headers_encrypted`, teto de 20 por conta com trava consultiva.

```sql
-- ============================================================
-- 107_ai_custom_tools.sql — SPEC 089 F6 (ferramenta HTTP definida pela conta)
--
--   1. ai_custom_tools: as ferramentas HTTP que o ADMIN da conta cria para o
--      agente de IA (estoque, pedido, agenda). Cada linha é uma chamada
--      FIXA: a URL e o método são do admin; o modelo só preenche os campos
--      do esquema de entrada (`input_schema`, um subconjunto simples de JSON
--      Schema validado pelo código). Nasce DESLIGADA (`is_active = false`,
--      D-16) e com risco `write` (o admin marca `read` de propósito).
--   2. Cabeçalhos (Authorization, X-Api-Key…) ficam CIFRADOS em
--      `headers_encrypted` (AES-GCM, `ENCRYPTION_KEY`, o mesmo mecanismo das
--      chaves de IA; formato `<iv>:<cifra>:<tag>` em hex). O CHECK só aceita
--      esse formato, então um valor em texto claro nunca entra por engano.
--      `header_names` guarda só os NOMES (sem valores) para a tela mostrar o
--      que está configurado.
--   3. Teto por conta: 20 ferramentas HTTP (trigger BEFORE INSERT com trava
--      consultiva por conta; erro `AI_CUSTOM_TOOL_LIMIT:20`). Não há quota
--      de plano nova: cada chamada já conta em `ai_tool_calls_month`
--      (migração 106), e o teto fixo impede que a lista cresça sem limite.
--   4. Nome: snake_case, 3 a 48 caracteres, único por conta. A colisão com as
--      ferramentas nativas é checada pelo código (a lista cresce com a SPEC;
--      um CHECK aqui ficaria velho) e, na execução, a nativa sempre vence.
--
-- Privilégios (supabase-rls-mcp.md; lição da 097): o privilégio padrão do
-- dono dá `arwdDxtm` a `authenticated`, então revogamos tudo.
--   - authenticated: SELECT só nas colunas SEM segredo (a coluna
--     `headers_encrypted` nunca é legível pelo navegador), e a policy deixa
--     admin+ ler as linhas da PRÓPRIA conta. Nenhum INSERT/UPDATE/DELETE.
--   - service_role: tudo (as rotas validam o papel `admin` antes e filtram
--     por `account_id`; o auto-reply lê os cabeçalhos só na hora da chamada).
--   - anon: nada.
-- A função (do trigger de teto e a de `updated_at`) é interna: REVOKE de
-- PUBLIC, anon e authenticated.
--
-- Idempotente — pode rodar de novo. Nada de URL ou segredo do deploy aqui.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Tabela
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_custom_tools (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- É o nome que o modelo vê. Em inglês e snake_case, como as nativas.
  name              text NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]{2,47}$'),
  -- Lida pelo modelo: diz QUANDO usar a ferramenta.
  description       text NOT NULL
                      CHECK (char_length(description) BETWEEN 10 AND 500),
  -- Subconjunto de JSON Schema (objeto plano de campos simples); o código
  -- valida a forma, o banco só limita tipo e tamanho.
  input_schema      jsonb NOT NULL
                      DEFAULT '{"type":"object","properties":{}}'::jsonb
                      CHECK (jsonb_typeof(input_schema) = 'object'
                             AND octet_length(input_schema::text) <= 4096),
  -- Sempre https e FIXA. O código recusa IP interno, credencial na URL,
  -- porta incomum e segredo na query string; a guarda SSRF roda de novo a
  -- cada chamada.
  url               text NOT NULL
                      CHECK (char_length(url) BETWEEN 12 AND 2000
                             AND url ~ '^https://'),
  method            text NOT NULL DEFAULT 'POST'
                      CHECK (method IN ('GET', 'POST')),
  -- `write` (padrão): só roda de verdade no auto-reply, simula no playground
  -- e nunca roda no rascunho. `read`: roda também no rascunho.
  risk              text NOT NULL DEFAULT 'write'
                      CHECK (risk IN ('read', 'write')),
  -- JSON `{ "Nome": "valor" }` cifrado com AES-GCM (`ENCRYPTION_KEY`).
  headers_encrypted text
                      CHECK (headers_encrypted IS NULL
                             OR (char_length(headers_encrypted) <= 20000
                                 AND headers_encrypted ~ '^[0-9a-f]{24}:[0-9a-f]+:[0-9a-f]{32}$')),
  -- Só os NOMES dos cabeçalhos, para a tela (nunca os valores).
  header_names      text[] NOT NULL DEFAULT '{}'
                      CHECK (cardinality(header_names) <= 10),
  timeout_ms        integer NOT NULL DEFAULT 8000
                      CHECK (timeout_ms BETWEEN 1000 AND 10000),
  is_active         boolean NOT NULL DEFAULT false,
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_custom_tools_account_name_key UNIQUE (account_id, name),
  -- Cabeçalho cifrado e lista de nomes andam juntos.
  CONSTRAINT ai_custom_tools_headers_consistent
    CHECK ((headers_encrypted IS NULL) = (cardinality(header_names) = 0))
);

COMMENT ON TABLE public.ai_custom_tools IS
  'SPEC 089 F6: ferramentas HTTP definidas pelo admin da conta para o agente de IA. URL fixa; o modelo so preenche os campos do esquema. Cabecalhos cifrados (AES-GCM).';
COMMENT ON COLUMN public.ai_custom_tools.headers_encrypted IS
  'SPEC 089 F6: JSON dos cabecalhos cifrado com AES-GCM (ENCRYPTION_KEY). NAO legivel por authenticated (privilegio por coluna); so o service_role le, na hora da chamada.';
COMMENT ON COLUMN public.ai_custom_tools.risk IS
  'SPEC 089 F6: write (padrao) roda de verdade so no auto-reply; read roda tambem no rascunho. No playground e na avaliacao nada roda (simulacao).';

CREATE INDEX IF NOT EXISTS ai_custom_tools_account_active_idx
  ON public.ai_custom_tools (account_id)
  WHERE is_active;

ALTER TABLE public.ai_custom_tools ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_custom_tools_select ON public.ai_custom_tools;
CREATE POLICY ai_custom_tools_select ON public.ai_custom_tools
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

REVOKE ALL ON public.ai_custom_tools FROM PUBLIC;
REVOKE ALL ON public.ai_custom_tools FROM anon;
REVOKE ALL ON public.ai_custom_tools FROM authenticated;
REVOKE ALL ON public.ai_custom_tools FROM service_role;
-- Tudo MENOS `headers_encrypted`: o navegador nunca lê o segredo cifrado.
GRANT SELECT (
  id, account_id, name, description, input_schema, url, method, risk,
  header_names, timeout_ms, is_active, created_by, created_at, updated_at
) ON public.ai_custom_tools TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_custom_tools TO service_role;

-- ------------------------------------------------------------
-- 2) Teto por conta (20) — trigger BEFORE INSERT
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_ai_custom_tool_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_max CONSTANT integer := 20;
  v_n   integer;
BEGIN
  -- Serializa as inserções da mesma conta: sem a trava, duas corridas
  -- passariam juntas do teto.
  PERFORM pg_advisory_xact_lock(hashtextextended('ai_custom_tools:' || NEW.account_id::text, 107));
  SELECT count(*) INTO v_n FROM public.ai_custom_tools WHERE account_id = NEW.account_id;
  IF v_n >= v_max THEN
    RAISE EXCEPTION 'AI_CUSTOM_TOOL_LIMIT:%', v_max USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_ai_custom_tool_limit() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_ai_custom_tool_limit() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_ai_custom_tool_limit() FROM anon;
REVOKE ALL ON FUNCTION public.enforce_ai_custom_tool_limit() FROM authenticated;

DROP TRIGGER IF EXISTS enforce_ai_custom_tool_limit_trigger ON public.ai_custom_tools;
CREATE TRIGGER enforce_ai_custom_tool_limit_trigger
  BEFORE INSERT ON public.ai_custom_tools
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ai_custom_tool_limit();

-- ------------------------------------------------------------
-- 3) updated_at
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_ai_custom_tools_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.update_ai_custom_tools_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_ai_custom_tools_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_ai_custom_tools_updated_at() FROM anon;
REVOKE ALL ON FUNCTION public.update_ai_custom_tools_updated_at() FROM authenticated;

DROP TRIGGER IF EXISTS ai_custom_tools_updated_at ON public.ai_custom_tools;
CREATE TRIGGER ai_custom_tools_updated_at
  BEFORE UPDATE ON public.ai_custom_tools
  FOR EACH ROW EXECUTE FUNCTION public.update_ai_custom_tools_updated_at();

-- ------------------------------------------------------------
-- 4) Conferência de fim de migração (falha alto se algo não ficou)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ai_custom_tools'::regclass) THEN
    RAISE EXCEPTION '107: RLS desligada em ai_custom_tools.' USING ERRCODE = '55006';
  END IF;
  IF has_column_privilege('authenticated', 'public.ai_custom_tools', 'headers_encrypted', 'SELECT') THEN
    RAISE EXCEPTION '107: authenticated le headers_encrypted.' USING ERRCODE = '55006';
  END IF;
  IF has_table_privilege('anon', 'public.ai_custom_tools', 'SELECT') THEN
    RAISE EXCEPTION '107: anon le ai_custom_tools.' USING ERRCODE = '55006';
  END IF;
  IF has_function_privilege('anon', 'public.enforce_ai_custom_tool_limit()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.enforce_ai_custom_tool_limit()', 'EXECUTE')
     OR has_function_privilege('public', 'public.enforce_ai_custom_tool_limit()', 'EXECUTE') THEN
    RAISE EXCEPTION '107: funcao do teto executavel por anon/authenticated/PUBLIC.' USING ERRCODE = '55006';
  END IF;
END
$$;
```

### A.3.3 `supabase/migrations/108_ai_tuning.sql`

**Cópia literal** (400 linhas). `ai_examples`, `ai_drafts`, `ai_eval_cases`, `ai_eval_runs`, `ai_eval_results`, `match_ai_examples` (**versão superada** pela 110).

```sql
-- ============================================================
-- 108_ai_tuning.sql — SPEC 089 F7 (ajuste do agente)
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor).
-- Idempotente. Depende da 102 (conta, `ai_prompt_versions`) e usa
-- `is_account_member`. Não depende da 107.
--
--   1. ai_examples: exemplos de "como este negócio responde" (mensagem do
--      cliente + resposta ideal), com estado candidate | approved |
--      rejected, origem, etiquetas e embedding 1536 com `embedding_model`
--      (D-4, como as fatias da base). SÓ `approved` entra no prompt. O
--      texto é gravado JÁ MASCARADO pelo código (SPEC 089 §8).
--   2. ai_drafts: o elo "rascunho da IA → mensagem enviada". O rascunho do
--      inbox (/api/ai/draft) grava aqui o texto (mascarado) e devolve o id;
--      o envio (/api/whatsapp/send) consome a linha, compara com o que o
--      atendente mandou e, se editou, cria um candidato. Só service_role.
--   3. ai_eval_cases / ai_eval_runs / ai_eval_results: conjunto de avaliação
--      (conversa de referência e o que se espera), rodadas contra a
--      configuração atual e o resultado por caso, com o veredito humano.
--   4. match_ai_examples(): os exemplos APROVADOS mais parecidos com a
--      consulta. SECURITY DEFINER, search_path fixo, guarda de vínculo com a
--      conta para quem não é service_role, limiar de distância. Sem índice
--      HNSW de propósito: são poucas centenas de linhas por conta, a busca
--      exata filtrada por conta é rápida e não sofre o problema de recall do
--      HNSW com filtro (o motivo do `iterative_scan` na RPC da base).
--
-- Privilégios (supabase-rls-mcp.md, lição da 097): tudo REVOKE de PUBLIC,
-- anon e authenticated, depois só o necessário.
--   ai_examples, ai_eval_cases: admin+ lê e escreve (RLS); service_role tudo.
--   ai_eval_runs: admin+ lê; escrita só service_role (a rodada é do servidor).
--   ai_eval_results: admin+ lê e SÓ pode alterar as colunas do veredito
--     (grant por coluna + policy); o resto é do service_role.
--   ai_drafts: nenhum acesso para authenticated (só service_role).
--
-- Exclusão em cascata com a conta (ON DELETE CASCADE). Conversa, mensagem e
-- usuário apagados viram NULL (o exemplo já é anônimo). Retenção (P-5):
-- varredura no cron (src/lib/ai/tuning/retention.ts), ver SPEC 089 §5.5.
--
-- Nada de URL ou segredo do deploy aqui.
-- ============================================================

-- ------------------------------------------------------------
-- 1) ai_examples
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_examples (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  -- Mensagem(ns) do cliente que abriram a troca, JÁ mascaradas.
  customer_message  text NOT NULL
                      CHECK (char_length(customer_message) BETWEEN 1 AND 1500),
  -- A resposta que o negócio quer dar, JÁ mascarada.
  ideal_response    text NOT NULL
                      CHECK (char_length(ideal_response) BETWEEN 1 AND 3500),
  -- O que a IA tinha sugerido (origem draft_edit), mascarado: serve à
  -- revisão ("o que mudou"). Nunca entra no prompt.
  ai_draft          text
                      CHECK (ai_draft IS NULL OR char_length(ai_draft) <= 3500),
  tags              text[] NOT NULL DEFAULT '{}'
                      CHECK (cardinality(tags) <= 10),
  status            text NOT NULL DEFAULT 'candidate'
                      CHECK (status IN ('candidate', 'approved', 'rejected')),
  source            text NOT NULL
                      CHECK (source IN ('manual', 'draft_edit', 'handoff_reply')),
  conversation_id   uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  source_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  embedding         vector(1536),
  -- Identificador PEDIDO ao provedor (D-4); a RPC trata
  -- 'openai/text-embedding-3-small' e 'text-embedding-3-small' como um só.
  embedding_model   text,
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.ai_examples IS
  'SPEC 089 F7: exemplos dinamicos (few-shot recuperado por similaridade). So status=approved entra no prompt. Texto ja mascarado.';

-- Uma mensagem enviada gera no máximo um candidato (idempotência da captura).
CREATE UNIQUE INDEX IF NOT EXISTS ai_examples_account_source_message_idx
  ON public.ai_examples (account_id, source_message_id)
  WHERE source_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ai_examples_account_status_idx
  ON public.ai_examples (account_id, status, created_at DESC);

ALTER TABLE public.ai_examples ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_examples_select ON public.ai_examples;
CREATE POLICY ai_examples_select ON public.ai_examples
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_examples_insert ON public.ai_examples;
CREATE POLICY ai_examples_insert ON public.ai_examples
  FOR INSERT TO authenticated
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_examples_update ON public.ai_examples;
CREATE POLICY ai_examples_update ON public.ai_examples
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_examples_delete ON public.ai_examples;
CREATE POLICY ai_examples_delete ON public.ai_examples
  FOR DELETE TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

REVOKE ALL ON TABLE public.ai_examples FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_examples FROM anon;
REVOKE ALL ON TABLE public.ai_examples FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_examples TO authenticated;
GRANT ALL ON TABLE public.ai_examples TO service_role;

-- ------------------------------------------------------------
-- 2) ai_drafts — elo rascunho → envio (só service_role)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_drafts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  conversation_id  uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Ambos JÁ mascarados.
  customer_message text NOT NULL CHECK (char_length(customer_message) <= 1500),
  draft_text       text NOT NULL CHECK (char_length(draft_text) <= 3500),
  created_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.ai_drafts IS
  'SPEC 089 F7: rascunho da IA servido ao atendente (mascarado), consumido no envio para detectar edicao. Vida curta (varredura apaga em 2 dias).';

CREATE INDEX IF NOT EXISTS ai_drafts_created_idx
  ON public.ai_drafts (created_at);
CREATE INDEX IF NOT EXISTS ai_drafts_account_conv_idx
  ON public.ai_drafts (account_id, conversation_id);

-- RLS ligada e SEM policy para authenticated: só o service_role (que ignora
-- a RLS) lê e escreve. O aviso "RLS sem policy" do advisor é o desenho.
ALTER TABLE public.ai_drafts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_drafts FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_drafts FROM anon;
REVOKE ALL ON TABLE public.ai_drafts FROM authenticated;
GRANT ALL ON TABLE public.ai_drafts TO service_role;

-- ------------------------------------------------------------
-- 3) Avaliação: casos, rodadas, resultados
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_eval_cases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  title          text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  -- [{ "role": "user" | "assistant", "content": "…" }, …] — mascarado pelo
  -- código; precisa terminar numa fala do cliente (o código confere).
  conversation   jsonb NOT NULL
                   CHECK (jsonb_typeof(conversation) = 'array'
                          AND jsonb_array_length(conversation) BETWEEN 1 AND 20
                          AND octet_length(conversation::text) <= 12000),
  -- Esperado: entregar a um humano (true) ou responder (false).
  expect_handoff boolean NOT NULL DEFAULT false,
  expected_notes text CHECK (expected_notes IS NULL OR char_length(expected_notes) <= 1000),
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_eval_cases_account_idx
  ON public.ai_eval_cases (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_eval_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  created_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status            text NOT NULL DEFAULT 'running'
                      CHECK (status IN ('running', 'done', 'error')),
  -- Configuração avaliada (foto do momento; sem chave).
  provider          text NOT NULL,
  model             text NOT NULL,
  prompt_hash       text NOT NULL,
  prompt_chars      integer NOT NULL DEFAULT 0 CHECK (prompt_chars >= 0),
  case_count        integer NOT NULL CHECK (case_count BETWEEN 1 AND 50),
  completed_count   integer NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  prompt_tokens     bigint NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens bigint NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens      bigint NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  -- Soma do que o provedor informou (OpenRouter); NULL = nenhum informou.
  cost_usd          numeric(12, 6),
  error_code        text CHECK (error_code IS NULL OR char_length(error_code) <= 64),
  created_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz
);

CREATE INDEX IF NOT EXISTS ai_eval_runs_account_idx
  ON public.ai_eval_runs (account_id, created_at DESC);
-- No máximo uma rodada "running" por conta (o teto de custo não vira N em
-- paralelo por corrida entre duas requisições).
CREATE UNIQUE INDEX IF NOT EXISTS ai_eval_runs_one_running_idx
  ON public.ai_eval_runs (account_id)
  WHERE status = 'running';

CREATE TABLE IF NOT EXISTS public.ai_eval_results (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id            uuid NOT NULL REFERENCES public.ai_eval_runs(id) ON DELETE CASCADE,
  account_id        uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  case_id           uuid REFERENCES public.ai_eval_cases(id) ON DELETE SET NULL,
  -- Foto do caso no momento da rodada (o caso pode ser editado ou apagado).
  case_title        text NOT NULL,
  conversation      jsonb NOT NULL,
  expect_handoff    boolean NOT NULL,
  expected_notes    text,
  -- Saída.
  response          text,
  handoff           boolean NOT NULL DEFAULT false,
  -- Conferência automática (handoff esperado × obtido); NULL = erro.
  auto_pass         boolean,
  error_code        text CHECK (error_code IS NULL OR char_length(error_code) <= 64),
  tool_calls        integer NOT NULL DEFAULT 0 CHECK (tool_calls >= 0),
  prompt_tokens     integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  cost_usd          numeric(12, 6),
  -- Julgamento humano (P-3: juiz por LLM fica fora).
  verdict           text CHECK (verdict IS NULL OR verdict IN ('pass', 'fail')),
  judged_by         uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  judged_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_eval_results_run_idx
  ON public.ai_eval_results (run_id);
CREATE INDEX IF NOT EXISTS ai_eval_results_account_idx
  ON public.ai_eval_results (account_id);

ALTER TABLE public.ai_eval_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_eval_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_eval_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_eval_cases_select ON public.ai_eval_cases;
CREATE POLICY ai_eval_cases_select ON public.ai_eval_cases
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS ai_eval_cases_insert ON public.ai_eval_cases;
CREATE POLICY ai_eval_cases_insert ON public.ai_eval_cases
  FOR INSERT TO authenticated
  WITH CHECK (public.is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS ai_eval_cases_update ON public.ai_eval_cases;
CREATE POLICY ai_eval_cases_update ON public.ai_eval_cases
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS ai_eval_cases_delete ON public.ai_eval_cases;
CREATE POLICY ai_eval_cases_delete ON public.ai_eval_cases
  FOR DELETE TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_eval_runs_select ON public.ai_eval_runs;
CREATE POLICY ai_eval_runs_select ON public.ai_eval_runs
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_eval_results_select ON public.ai_eval_results;
CREATE POLICY ai_eval_results_select ON public.ai_eval_results
  FOR SELECT TO authenticated
  USING (public.is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS ai_eval_results_update ON public.ai_eval_results;
CREATE POLICY ai_eval_results_update ON public.ai_eval_results
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (public.is_account_member(account_id, 'admin'));

REVOKE ALL ON TABLE public.ai_eval_cases FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_eval_cases FROM anon;
REVOKE ALL ON TABLE public.ai_eval_cases FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_eval_cases TO authenticated;
GRANT ALL ON TABLE public.ai_eval_cases TO service_role;

REVOKE ALL ON TABLE public.ai_eval_runs FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_eval_runs FROM anon;
REVOKE ALL ON TABLE public.ai_eval_runs FROM authenticated;
GRANT SELECT ON TABLE public.ai_eval_runs TO authenticated;
GRANT ALL ON TABLE public.ai_eval_runs TO service_role;

REVOKE ALL ON TABLE public.ai_eval_results FROM PUBLIC;
REVOKE ALL ON TABLE public.ai_eval_results FROM anon;
REVOKE ALL ON TABLE public.ai_eval_results FROM authenticated;
GRANT SELECT ON TABLE public.ai_eval_results TO authenticated;
-- Só o veredito é do painel; o resto do resultado é do servidor.
GRANT UPDATE (verdict, judged_by, judged_at) ON TABLE public.ai_eval_results TO authenticated;
GRANT ALL ON TABLE public.ai_eval_results TO service_role;

-- ------------------------------------------------------------
-- 4) match_ai_examples
-- ------------------------------------------------------------
-- p_query_embedding  literal pgvector '[0.1,...]'; NULL ou '' = nada a buscar
--                    (devolve vazio: sem embeddings não há similaridade).
-- p_embedding_model  identificador PEDIDO ao provedor; 'openai/' é ignorado
--                    na comparação (mesmo modelo de 1536 dimensões).
-- p_match_count      1..5 (padrão 3).
-- p_max_distance     limiar de distância cosseno (0..2); NULL = sem limiar.
-- Só `approved`, com embedding do mesmo modelo. Ordem: mais parecido primeiro.
CREATE OR REPLACE FUNCTION public.match_ai_examples(
  p_account_id      uuid,
  p_query_embedding text,
  p_embedding_model text,
  p_match_count     integer,
  p_max_distance    real
)
RETURNS TABLE (
  id               uuid,
  customer_message text,
  ideal_response   text,
  distance         real
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count integer := LEAST(GREATEST(COALESCE(p_match_count, 3), 1), 5);
  v_max   real    := COALESCE(p_max_distance, 2);
  v_model text    := regexp_replace(btrim(COALESCE(p_embedding_model, '')), '^openai/', '');
  v_vec   vector(1536);
BEGIN
  IF p_account_id IS NULL THEN
    RETURN;
  END IF;

  -- Guarda obrigatória: a função roda como o dono (RLS desligada). O motor
  -- (auto-reply) chama como service_role; a sessão do painel como
  -- authenticated, e precisa ser membro da conta pedida.
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT is_account_member(p_account_id) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_query_embedding IS NULL OR btrim(p_query_embedding) = '' OR v_model = '' THEN
    RETURN;
  END IF;
  v_vec := p_query_embedding::vector(1536);

  RETURN QUERY
  SELECT e.id,
         e.customer_message,
         e.ideal_response,
         (e.embedding <=> v_vec)::real AS dist
    FROM ai_examples e
   WHERE e.account_id = p_account_id
     AND e.status = 'approved'
     AND e.embedding IS NOT NULL
     AND regexp_replace(COALESCE(e.embedding_model, ''), '^openai/', '') = v_model
     AND (e.embedding <=> v_vec) <= v_max
   ORDER BY e.embedding <=> v_vec, e.id
   LIMIT v_count;
END;
$$;

ALTER FUNCTION public.match_ai_examples(uuid, text, text, integer, real) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) TO authenticated, service_role;

COMMENT ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) IS
  'SPEC 089 F7: exemplos aprovados mais parecidos (distancia cosseno, limiar). DEFINER: guarda de vinculo com a conta no corpo.';

-- ------------------------------------------------------------
-- 5) Asserções (falham alto se algo ficou pela metade)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF has_table_privilege('anon', 'public.ai_examples', 'SELECT')
     OR has_table_privilege('anon', 'public.ai_drafts', 'SELECT')
     OR has_table_privilege('anon', 'public.ai_eval_cases', 'SELECT')
     OR has_table_privilege('anon', 'public.ai_eval_runs', 'SELECT')
     OR has_table_privilege('anon', 'public.ai_eval_results', 'SELECT') THEN
    RAISE EXCEPTION '108: anon nao pode ter acesso as tabelas de ajuste.' USING ERRCODE = '55006';
  END IF;

  IF has_table_privilege('authenticated', 'public.ai_drafts', 'SELECT')
     OR has_table_privilege('authenticated', 'public.ai_drafts', 'INSERT') THEN
    RAISE EXCEPTION '108: ai_drafts e so do service_role.' USING ERRCODE = '55006';
  END IF;

  IF has_table_privilege('authenticated', 'public.ai_eval_runs', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ai_eval_runs', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.ai_eval_runs', 'DELETE')
     OR has_table_privilege('authenticated', 'public.ai_eval_results', 'INSERT')
     OR has_table_privilege('authenticated', 'public.ai_eval_results', 'DELETE')
     OR has_column_privilege('authenticated', 'public.ai_eval_results', 'response', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.ai_eval_results', 'verdict', 'UPDATE') THEN
    RAISE EXCEPTION '108: privilegios de ai_eval_runs/ai_eval_results fora do desenho.' USING ERRCODE = '55006';
  END IF;

  IF has_function_privilege('anon', 'public.match_ai_examples(uuid,text,text,integer,real)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.match_ai_examples(uuid,text,text,integer,real)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.match_ai_examples(uuid,text,text,integer,real)', 'EXECUTE') THEN
    RAISE EXCEPTION '108: EXECUTE de match_ai_examples fora do desenho.' USING ERRCODE = '55006';
  END IF;
END $$;
```

## A.4 Endurecimento (110 a 112)

Resultado da revisão de segurança. A 109 não existe como arquivo neste conjunto (número reservado a outra SPEC do projeto original). As três trazem `BEGIN` e `COMMIT` próprios: num executor de migração que já abre transação, retire-os.

### A.4.1 `supabase/migrations/110_ai_agent_hardening.sql`

**Cópia literal** (479 linhas). Definições **finais** de `claim_ai_reply_slot`, `claim_ai_tool_call` e `match_ai_examples`; `purge_ai_tool_calls`; `deals.ai_dedupe_key` (**do CRM**); nome de ferramenta nativa reservado (lista fixa de nomes do CRM); veredito assinado.

```sql
-- ============================================================
-- 110 — Endurecimento do agente de IA (SPEC 089 F8, revisão de segurança)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-110-ai-agent-hardening.sql e `get_advisors` (security).
-- A 109 é da SPEC 090: esta migração não depende dela.
--
-- O que muda, e por quê (achados da revisão adversarial da F8):
--   1) claim_ai_reply_slot só concede vaga em conversa sem humano: com a IA
--      pausada (`ai_autoreply_disabled`) ou com agente atribuído, a vaga é
--      recusada. Antes, uma rajada de mensagens ou um "Assumir" no meio de
--      um turno de até 60 s deixava o turno em curso escrever e responder
--      numa conversa que já era de um humano.
--   2) claim_ai_tool_call recusa (`conversation_paused`) ferramenta do
--      auto-reply em conversa pausada ou atribuída, exceto o
--      `handoff_to_human` (saída de emergência). Rascunho e demais modos não
--      mudam: neles o humano é quem opera.
--   3) match_ai_examples passa a exigir admin para a sessão (a tabela
--      `ai_examples` já é só de admin). O rascunho pedido por um agente
--      chama a RPC com o service role (código, mesma entrega).
--   4) deals.ai_dedupe_key + índice único parcial: o `create_deal` do agente
--      não cria dois negócios abertos iguais por corrida (duas mensagens em
--      rajada). Só o agente preenche a coluna; negócio criado por humano fica
--      NULL e não é afetado. Ao sair de `open`, a chave é limpa (trigger), então
--      reabrir um negócio nunca colide.
--   5) purge_ai_tool_calls: expurgo por idade da auditoria (retenção decidida
--      pelo mantenedor: 90 dias), com teto por chamada. A tabela não dá DELETE
--      a ninguém (106); a função é o único caminho e só o service_role a chama
--      (fase 9 do /api/automations/cron).
--   6) search_path com pg_temp nas duas funções SECURITY DEFINER da 103.
--   7) ai_custom_tools não aceita nome de ferramenta nativa (a isenção de
--      teto e quota do `handoff_to_human` no claim depende só do nome).
--   8) ai_eval_results: o veredito só pode ser assinado pelo próprio usuário
--      (`judged_by` = auth.uid() ou NULL).
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) claim_ai_reply_slot
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_ai_reply_slot(
  conversation_id uuid,
  max_replies     integer
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH claimed AS (
    UPDATE public.conversations c
       SET ai_reply_count = c.ai_reply_count + 1
     WHERE c.id = claim_ai_reply_slot.conversation_id
       AND c.ai_reply_count < claim_ai_reply_slot.max_replies
       AND NOT COALESCE(c.ai_autoreply_disabled, false)
       AND c.assigned_agent_id IS NULL
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM claimed);
$$;

ALTER FUNCTION public.claim_ai_reply_slot(uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_ai_reply_slot(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_ai_reply_slot(uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.claim_ai_reply_slot(uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_reply_slot(uuid, integer) TO service_role;

-- ------------------------------------------------------------
-- 2) claim_ai_tool_call (corpo da 106 + recusa em conversa pausada)
-- ------------------------------------------------------------
-- outcome:
--   'claimed'               linha 'started' criada (call_id)
--   'duplicate'             o mesmo call_key já existe (call_id da existente)
--   'conversation_not_found' conversa inexistente ou de outra conta
--   'conversation_paused'   (110) auto-reply em conversa pausada ou atribuída
--   'write_cap_reached'     teto de escritas da conversa (linha 'refused')
--   'quota_exceeded'        quota ai_tool_calls_month (linha 'refused')
CREATE OR REPLACE FUNCTION public.claim_ai_tool_call(
  p_account_id      uuid,
  p_conversation_id uuid,
  p_mode            text,
  p_tool            text,
  p_risk            text,
  p_call_key        text,
  p_input           jsonb,
  p_max_writes      integer
)
RETURNS TABLE (outcome text, call_id uuid, used integer, "limit" integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_contact_id uuid;
  v_paused     boolean;
  v_assigned   uuid;
  v_existing   uuid;
  v_writes     integer;
  v_metric     text;
  v_limit      integer;
  v_used       integer;
  v_id         uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'claim_ai_tool_call: forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_risk NOT IN ('read', 'write') THEN
    RAISE EXCEPTION 'claim_ai_tool_call: invalid risk' USING ERRCODE = '22023';
  END IF;

  -- A conversa tem de ser DESTA conta. O contato é o da linha, nunca um
  -- parâmetro (D-16). FOR UPDATE serializa as chamadas da mesma conversa.
  SELECT c.contact_id, COALESCE(c.ai_autoreply_disabled, false), c.assigned_agent_id
    INTO v_contact_id, v_paused, v_assigned
    FROM public.conversations c
   WHERE c.id = p_conversation_id
     AND c.account_id = p_account_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'conversation_not_found'::text, NULL::uuid, 0, NULL::integer;
    RETURN;
  END IF;

  SELECT t.id INTO v_existing
    FROM public.ai_tool_calls t
   WHERE t.account_id = p_account_id AND t.call_key = p_call_key;
  IF FOUND THEN
    RETURN QUERY SELECT 'duplicate'::text, v_existing, 0, NULL::integer;
    RETURN;
  END IF;

  -- A saída de emergência não passa pelo teto, pela quota nem pela pausa;
  -- segue auditada.
  IF p_tool = 'handoff_to_human' THEN
    INSERT INTO public.ai_tool_calls
      (account_id, conversation_id, contact_id, mode, tool, risk, call_key, input)
    VALUES
      (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
       p_call_key, COALESCE(p_input, '{}'::jsonb))
    RETURNING id INTO v_id;
    RETURN QUERY SELECT 'claimed'::text, v_id, 0, NULL::integer;
    RETURN;
  END IF;

  -- (110) Um humano assumiu (ou a IA já entregou) enquanto o turno rodava:
  -- o auto-reply não age mais nesta conversa.
  IF p_mode = 'auto_reply' AND (v_paused OR v_assigned IS NOT NULL) THEN
    INSERT INTO public.ai_tool_calls
      (account_id, conversation_id, contact_id, mode, tool, risk, call_key,
       input, status, error_code, finished_at)
    VALUES
      (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
       p_call_key, COALESCE(p_input, '{}'::jsonb), 'refused',
       'conversation_paused', now())
    RETURNING id INTO v_id;
    RETURN QUERY SELECT 'conversation_paused'::text, v_id, 0, NULL::integer;
    RETURN;
  END IF;

  v_metric := 'ai_tool_calls:'
    || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_limit := public.plan_limit(p_account_id, 'ai_tool_calls_month');

  IF p_risk = 'write' THEN
    SELECT count(*)::integer INTO v_writes
      FROM public.ai_tool_calls t
     WHERE t.conversation_id = p_conversation_id
       AND t.risk = 'write'
       AND t.status <> 'refused';
    IF v_writes >= GREATEST(0, LEAST(COALESCE(p_max_writes, 10), 100)) THEN
      INSERT INTO public.ai_tool_calls
        (account_id, conversation_id, contact_id, mode, tool, risk, call_key,
         input, status, error_code, finished_at)
      VALUES
        (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
         p_call_key, COALESCE(p_input, '{}'::jsonb), 'refused',
         'write_cap_reached', now())
      RETURNING id INTO v_id;
      RETURN QUERY SELECT 'write_cap_reached'::text, v_id, v_writes, NULL::integer;
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.account_usage_counters (account_id, metric, value, updated_at)
  VALUES (p_account_id, v_metric, 0, now())
  ON CONFLICT (account_id, metric) DO NOTHING;

  UPDATE public.account_usage_counters
     SET value = value + 1, updated_at = now()
   WHERE account_id = p_account_id
     AND metric = v_metric
     AND (v_limit IS NULL OR value < v_limit)
  RETURNING value INTO v_used;

  IF NOT FOUND THEN
    SELECT value INTO v_used
      FROM public.account_usage_counters
     WHERE account_id = p_account_id AND metric = v_metric;
    INSERT INTO public.ai_tool_calls
      (account_id, conversation_id, contact_id, mode, tool, risk, call_key,
       input, status, error_code, finished_at)
    VALUES
      (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
       p_call_key, COALESCE(p_input, '{}'::jsonb), 'refused',
       'quota_exceeded', now())
    RETURNING id INTO v_id;
    RETURN QUERY SELECT 'quota_exceeded'::text, v_id, COALESCE(v_used, 0), v_limit;
    RETURN;
  END IF;

  INSERT INTO public.ai_tool_calls
    (account_id, conversation_id, contact_id, mode, tool, risk, call_key, input)
  VALUES
    (p_account_id, p_conversation_id, v_contact_id, p_mode, p_tool, p_risk,
     p_call_key, COALESCE(p_input, '{}'::jsonb))
  RETURNING id INTO v_id;

  RETURN QUERY SELECT 'claimed'::text, v_id, v_used, v_limit;
END;
$$;

ALTER FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM anon;
REVOKE ALL ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer) TO service_role;

-- ------------------------------------------------------------
-- 3) match_ai_examples: sessão precisa ser admin
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.match_ai_examples(
  p_account_id      uuid,
  p_query_embedding text,
  p_embedding_model text,
  p_match_count     integer,
  p_max_distance    real
)
RETURNS TABLE (
  id               uuid,
  customer_message text,
  ideal_response   text,
  distance         real
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count integer := LEAST(GREATEST(COALESCE(p_match_count, 3), 1), 5);
  v_max   real    := COALESCE(p_max_distance, 2);
  v_model text    := regexp_replace(btrim(COALESCE(p_embedding_model, '')), '^openai/', '');
  v_vec   vector(1536);
BEGIN
  IF p_account_id IS NULL THEN
    RETURN;
  END IF;

  -- (110) Mesma régua da tabela `ai_examples` (admin). O motor (auto-reply,
  -- rascunho, playground, avaliação) chama como service_role.
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_account_member(p_account_id, 'admin'::public.account_role_enum) THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_query_embedding IS NULL OR btrim(p_query_embedding) = '' OR v_model = '' THEN
    RETURN;
  END IF;
  v_vec := p_query_embedding::vector(1536);

  RETURN QUERY
  SELECT e.id,
         e.customer_message,
         e.ideal_response,
         (e.embedding <=> v_vec)::real AS dist
    FROM public.ai_examples e
   WHERE e.account_id = p_account_id
     AND e.status = 'approved'
     AND e.embedding IS NOT NULL
     AND regexp_replace(COALESCE(e.embedding_model, ''), '^openai/', '') = v_model
     AND (e.embedding <=> v_vec) <= v_max
   ORDER BY e.embedding <=> v_vec, e.id
   LIMIT v_count;
END;
$$;

ALTER FUNCTION public.match_ai_examples(uuid, text, text, integer, real) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) FROM anon;
GRANT EXECUTE ON FUNCTION public.match_ai_examples(uuid, text, text, integer, real) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 4) deals.ai_dedupe_key + índice único parcial + limpeza ao sair de open
-- ------------------------------------------------------------
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS ai_dedupe_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.deals'::regclass
       AND conname = 'deals_ai_dedupe_key_len'
  ) THEN
    ALTER TABLE public.deals
      ADD CONSTRAINT deals_ai_dedupe_key_len
      CHECK (ai_dedupe_key IS NULL OR char_length(ai_dedupe_key) BETWEEN 1 AND 200);
  END IF;
END $$;

COMMENT ON COLUMN public.deals.ai_dedupe_key IS
  'SPEC 089 F8: chave do create_deal do agente de IA (contato, funil e título normalizado). NULL para negócio criado por humano. Limpa quando o negócio sai de open.';

-- Poucas linhas têm a chave: o índice é pequeno. Sem CONCURRENTLY porque a
-- migração roda numa transação (a tabela `deals` é pequena no `vn`).
CREATE UNIQUE INDEX IF NOT EXISTS deals_ai_dedupe_open_uidx
  ON public.deals (account_id, ai_dedupe_key)
  WHERE ai_dedupe_key IS NOT NULL AND status = 'open';

CREATE OR REPLACE FUNCTION public.clear_deal_ai_dedupe_key()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'open' THEN
    NEW.ai_dedupe_key := NULL;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.clear_deal_ai_dedupe_key() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.clear_deal_ai_dedupe_key() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_deal_ai_dedupe_key() FROM anon;
REVOKE ALL ON FUNCTION public.clear_deal_ai_dedupe_key() FROM authenticated;

DROP TRIGGER IF EXISTS clear_deal_ai_dedupe_key_trigger ON public.deals;
CREATE TRIGGER clear_deal_ai_dedupe_key_trigger
  BEFORE INSERT OR UPDATE OF status, ai_dedupe_key ON public.deals
  FOR EACH ROW
  WHEN (NEW.ai_dedupe_key IS NOT NULL)
  EXECUTE FUNCTION public.clear_deal_ai_dedupe_key();

-- ------------------------------------------------------------
-- 5) purge_ai_tool_calls — retenção da auditoria (90 dias)
-- ------------------------------------------------------------
-- p_older_than_days  idade mínima (limitada a 30..3650; padrão 90)
-- p_limit            linhas por chamada (limitado a 1..5000; padrão 1000)
-- Devolve quantas linhas apagou. Mais antigas primeiro.
CREATE OR REPLACE FUNCTION public.purge_ai_tool_calls(
  p_older_than_days integer DEFAULT 90,
  p_limit           integer DEFAULT 1000
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days  integer := LEAST(GREATEST(COALESCE(p_older_than_days, 90), 30), 3650);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000);
  v_count integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'purge_ai_tool_calls: forbidden' USING ERRCODE = '42501';
  END IF;

  WITH victims AS (
    SELECT t.id
      FROM public.ai_tool_calls t
     WHERE t.created_at < now() - make_interval(days => v_days)
     ORDER BY t.created_at
     LIMIT v_limit
  )
  DELETE FROM public.ai_tool_calls t
   USING victims v
   WHERE t.id = v.id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

ALTER FUNCTION public.purge_ai_tool_calls(integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purge_ai_tool_calls(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_ai_tool_calls(integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.purge_ai_tool_calls(integer, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.purge_ai_tool_calls(integer, integer) TO service_role;

CREATE INDEX IF NOT EXISTS ai_tool_calls_created_idx
  ON public.ai_tool_calls (created_at);

-- ------------------------------------------------------------
-- 6) search_path com pg_temp (funções DEFINER da 103)
-- ------------------------------------------------------------
ALTER FUNCTION public.enforce_knowledge_document_quota() SET search_path = public, pg_temp;
ALTER FUNCTION public.recount_account_usage(uuid) SET search_path = public, pg_temp;

-- ------------------------------------------------------------
-- 7) ai_custom_tools: nome de ferramenta nativa é reservado
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.ai_custom_tools'::regclass
       AND conname = 'ai_custom_tools_name_not_native'
  ) THEN
    ALTER TABLE public.ai_custom_tools
      ADD CONSTRAINT ai_custom_tools_name_not_native
      CHECK (name NOT IN (
        'search_knowledge', 'get_contact_profile', 'list_contact_deals',
        'update_contact_fields', 'add_contact_tags', 'remove_contact_tags',
        'create_deal', 'move_deal_stage', 'add_internal_note',
        'handoff_to_human', 'send_form_link'
      ));
  END IF;
END $$;

-- ------------------------------------------------------------
-- 8) ai_eval_results: veredito assinado pelo próprio usuário
-- ------------------------------------------------------------
DROP POLICY IF EXISTS ai_eval_results_update ON public.ai_eval_results;
CREATE POLICY ai_eval_results_update ON public.ai_eval_results
  FOR UPDATE TO authenticated
  USING (public.is_account_member(account_id, 'admin'))
  WITH CHECK (
    public.is_account_member(account_id, 'admin')
    AND (judged_by IS NULL OR judged_by = (SELECT auth.uid()))
  );

-- ------------------------------------------------------------
-- Asserções (falham a migração inteira se algo não ficou como deveria)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.claim_ai_reply_slot(uuid, integer)',
    'public.claim_ai_tool_call(uuid, uuid, text, text, text, text, jsonb, integer)',
    'public.purge_ai_tool_calls(integer, integer)',
    'public.clear_deal_ai_dedupe_key()'
  ] LOOP
    IF has_function_privilege('anon', v_fn::regprocedure, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn::regprocedure, 'EXECUTE') THEN
      RAISE EXCEPTION '110: % executavel por anon ou authenticated.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;

  IF has_function_privilege('anon', 'public.match_ai_examples(uuid, text, text, integer, real)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION '110: match_ai_examples executavel por anon.' USING ERRCODE = '55006';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
     WHERE oid = 'public.match_ai_examples(uuid, text, text, integer, real)'::regprocedure
       AND prosrc LIKE '%''admin''::public.account_role_enum%'
  ) THEN
    RAISE EXCEPTION '110: match_ai_examples sem a guarda de admin.' USING ERRCODE = '55006';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc
     WHERE oid IN ('public.enforce_knowledge_document_quota()'::regprocedure,
                   'public.recount_account_usage(uuid)'::regprocedure)
       AND NOT ('search_path=public, pg_temp' = ANY (proconfig))
  ) THEN
    RAISE EXCEPTION '110: funcao da 103 sem search_path com pg_temp.' USING ERRCODE = '55006';
  END IF;
END $$;

COMMIT;
```

### A.4.2 `supabase/migrations/111_ai_configs_secret_columns.sql`

**Cópia literal** (148 linhas). `SELECT` por coluna em `ai_configs`, sem as duas chaves cifradas; `anon` sem privilégio nas quatro tabelas antigas. **Aplicar depois do código** que lê as chaves com service role.

```sql
-- ============================================================
-- 111 — ai_configs: chaves cifradas fora do alcance do JWT (SPEC 089, P-14)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-111-ai-configs-secret-columns.sql e `get_advisors` (security).
-- Não depende da 109 (SPEC 090) nem da 110.
--
-- O problema (pré-existente, achado na revisão da F8)
--   A policy `ai_configs_select` (029) deixa QUALQUER membro da conta ler a
--   linha, `viewer` inclusive, e o `authenticated` tem SELECT de tabela. Pelo
--   PostgREST, com o JWT do usuário, saem `api_key` e `embeddings_api_key`.
--   São AES-256-GCM (`ENCRYPTION_KEY`), mas o texto cifrado não precisa sair
--   do servidor: quem decifra é o código de servidor (service role), e a rota
--   `GET /api/ai/config` nunca devolve a chave, só `has_key`.
--   Verificado no `vn` (2026-11-27): o admin da conta lê as duas colunas e a
--   `tools_config`; o papel `anon` é barrado (42501) porque a policy chama
--   `is_account_member`, que a 090 revogou dele.
--
-- O que esta migração faz
--   1) `authenticated` perde o SELECT de TABELA em `ai_configs` e ganha SELECT
--      POR COLUNA em todas as colunas, menos `api_key` e
--      `embeddings_api_key`. INSERT/UPDATE/DELETE seguem como estavam (a RLS
--      de admin+ decide; gravar uma chave nova continua possível).
--      Uma coluna nova em `ai_configs` NÃO nasce legível: precisa do GRANT
--      por coluna na migração que a cria (falha fechada; a asserção abaixo e
--      o verify listam o que falta).
--   2) `anon` perde TODO privilégio de tabela em `ai_configs`,
--      `ai_knowledge_documents`, `ai_knowledge_chunks` e `ai_usage_log`
--      (029/030 deram GRANT de tabela a `anon`; só a RLS fechava, porque
--      `anon` não executa `is_account_member`). Nenhum caminho do app usa
--      `anon` nessas tabelas.
--   O servidor lê as chaves com `supabaseAdmin()` (service role, ignora RLS e
--   privilégio de coluna, mantém o GRANT total). A mudança de código vai na
--   mesma entrega: `loadAiConfig`/`loadEmbeddingsTarget` recebem o cliente de
--   service role e `GET/POST /api/ai/config` + `POST /api/ai/test` leem a
--   chave por ele. `select('*')` em `ai_configs` com o cliente de sessão passa
--   a dar 42501 (de propósito).
--
-- Reverter (só se algo da tela quebrar e for preciso voltar ao estado antigo):
--   GRANT SELECT ON TABLE public.ai_configs TO authenticated;
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) anon sem privilégio nas tabelas antigas de IA
-- ------------------------------------------------------------
REVOKE ALL ON TABLE public.ai_configs            FROM anon;
REVOKE ALL ON TABLE public.ai_knowledge_documents FROM anon;
REVOKE ALL ON TABLE public.ai_knowledge_chunks    FROM anon;
REVOKE ALL ON TABLE public.ai_usage_log           FROM anon;

-- ------------------------------------------------------------
-- 2) authenticated: SELECT por coluna em ai_configs, sem as cifradas
--    (REVOKE de tabela também limpa privilégio de coluna que já existisse)
-- ------------------------------------------------------------
REVOKE SELECT ON TABLE public.ai_configs FROM authenticated;

GRANT SELECT (
  id,
  account_id,
  created_by,
  provider,
  model,
  system_prompt,
  is_active,
  auto_reply_enabled,
  auto_reply_max_per_conversation,
  created_at,
  updated_at,
  handoff_agent_id,
  embeddings_provider,
  provider_options,
  tools_config
) ON public.ai_configs TO authenticated;

COMMENT ON COLUMN public.ai_configs.api_key IS
  'Chave BYO do provedor, AES-256-GCM. Legível só por service_role (111, P-14); a UI só vê has_key.';
COMMENT ON COLUMN public.ai_configs.embeddings_api_key IS
  'Chave de embeddings, AES-256-GCM. Legível só por service_role (111, P-14); a UI só vê has_embeddings_key.';

-- ------------------------------------------------------------
-- Asserções finais (falham alto; tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_tbl     regclass;
  v_col     text;
  v_missing text;
BEGIN
  -- anon: nada nas quatro tabelas
  FOREACH v_tbl IN ARRAY ARRAY[
    'public.ai_configs'::regclass,
    'public.ai_knowledge_documents'::regclass,
    'public.ai_knowledge_chunks'::regclass,
    'public.ai_usage_log'::regclass
  ] LOOP
    IF has_any_column_privilege('anon', v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('anon', v_tbl, 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION '111: anon ainda tem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- authenticated: sem SELECT de tabela nem nas colunas cifradas
  IF has_table_privilege('authenticated', 'public.ai_configs', 'SELECT') THEN
    RAISE EXCEPTION '111: authenticated ainda tem SELECT de tabela em ai_configs.' USING ERRCODE = '55006';
  END IF;
  FOREACH v_col IN ARRAY ARRAY['api_key', 'embeddings_api_key'] LOOP
    IF has_column_privilege('authenticated', 'public.ai_configs', v_col, 'SELECT') THEN
      RAISE EXCEPTION '111: authenticated ainda le ai_configs.%.', v_col USING ERRCODE = '55006';
    END IF;
    IF has_column_privilege('anon', 'public.ai_configs', v_col, 'SELECT') THEN
      RAISE EXCEPTION '111: anon ainda le ai_configs.%.', v_col USING ERRCODE = '55006';
    END IF;
    IF NOT has_column_privilege('service_role', 'public.ai_configs', v_col, 'SELECT') THEN
      RAISE EXCEPTION '111: service_role perdeu a leitura de ai_configs.% (o servidor quebraria).', v_col
        USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- toda outra coluna segue legível para a tela
  SELECT string_agg(a.attname, ', ' ORDER BY a.attnum)
    INTO v_missing
    FROM pg_attribute a
   WHERE a.attrelid = 'public.ai_configs'::regclass
     AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attname NOT IN ('api_key', 'embeddings_api_key')
     AND NOT has_column_privilege('authenticated', 'public.ai_configs', a.attname, 'SELECT');
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION '111: colunas sem SELECT para authenticated (a tela quebraria): %.', v_missing
      USING ERRCODE = '55006';
  END IF;

  -- escrita de admin+ preservada (a RLS decide)
  IF NOT (has_table_privilege('authenticated', 'public.ai_configs', 'INSERT')
          AND has_table_privilege('authenticated', 'public.ai_configs', 'UPDATE')
          AND has_table_privilege('authenticated', 'public.ai_configs', 'DELETE')) THEN
    RAISE EXCEPTION '111: authenticated perdeu INSERT/UPDATE/DELETE em ai_configs.' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.ai_configs', 'SELECT')
          AND has_table_privilege('service_role', 'public.ai_configs', 'INSERT')
          AND has_table_privilege('service_role', 'public.ai_configs', 'UPDATE')
          AND has_table_privilege('service_role', 'public.ai_configs', 'DELETE')) THEN
    RAISE EXCEPTION '111: service_role perdeu privilegio em ai_configs.' USING ERRCODE = '55006';
  END IF;
END $$;

COMMIT;
```

### A.4.3 `supabase/migrations/112_secret_columns_whatsapp_webhooks.sql`

**Cópia literal** (190 linhas). **Do CRM** (`whatsapp_config`, `webhook_endpoints`). Incluída porque mostra a regra geral das colunas secretas e a ordem de deploy.

```sql
-- ============================================================
-- 112 — whatsapp_config e webhook_endpoints: segredos fora do alcance do JWT
--       (SPEC 089, P-15)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-112-secret-columns-whatsapp-webhooks.sql e `get_advisors`
-- (security).
--
-- !!! ORDEM DE DEPLOY — LEIA ANTES DE APLICAR !!!
--   1) PRIMEIRO publique o código da P-15 em produção (a imagem na VPS tem de
--      ser a nova) e confira que o app está de pé.
--   2) SÓ DEPOIS aplique esta migração.
--   Dev e produção usam o MESMO banco. Se esta migração rodar com o código
--   ANTIGO em produção, `resolveCloudConfig` (que lia `whatsapp_config` com o
--   cliente de sessão, `select('*')`) passa a levar 42501 e TODO o WhatsApp
--   para de enviar (envio, disparo, template, mídia, reação, exportação).
--   O código novo funciona com o banco antigo e com o novo; o contrário
--   não. (A 111 foi aplicada antes do deploy uma vez — não repetir.)
--   Reverter, se algo quebrar:
--     GRANT SELECT ON TABLE public.whatsapp_config, public.webhook_endpoints
--       TO authenticated;
--
-- O problema (mesma classe da P-14 / migração 111)
--   As policies de SELECT (`whatsapp_config_select`, `webhook_endpoints_select`)
--   são só `is_account_member(account_id)`, sem papel mínimo, e o
--   `authenticated` tem SELECT de tabela. Pelo PostgREST, com o JWT do usuário,
--   QUALQUER membro da conta (`viewer` e `agent` inclusive) lê:
--     whatsapp_config.access_token  token da Meta (AES-256-GCM)
--     whatsapp_config.app_secret    App Secret da Meta (AES-256-GCM)
--     whatsapp_config.verify_token  token de verificação do webhook (AES-256-GCM)
--     webhook_endpoints.secret      chave HMAC dos webhooks de saída (AES-256-GCM)
--   São cifrados com `ENCRYPTION_KEY`, mas o texto cifrado não precisa sair do
--   servidor: quem decifra é código de servidor (service role), e nenhuma rota
--   devolve o valor (só indicadores de "configurado").
--
-- O que esta migração faz
--   1) `authenticated` perde o SELECT de TABELA em `whatsapp_config` e
--      `webhook_endpoints` e ganha SELECT POR COLUNA em todas as colunas, menos
--      as quatro acima. INSERT/UPDATE/DELETE seguem como estavam (a RLS de
--      admin+ decide; gravar um token novo continua possível, pois escrever
--      não exige SELECT na coluna).
--   2) `anon` perde TODO privilégio de tabela nas duas (a policy já o barrava
--      porque `is_account_member` foi revogado de `anon` na 090, mas o GRANT de
--      tabela era ruído perigoso). Nenhum caminho do app usa `anon` nelas.
--   3) `service_role` não é tocado: segue com tudo.
--   O servidor lê a credencial com `supabaseAdmin()` (service role, ignora RLS
--   e privilégio de coluna): `resolveCloudConfig` (src/lib/whatsapp/
--   cloud-channels.ts) faz isso, sempre filtrando por `account_id` e
--   `channel_id`; `webhook_endpoints.secret` já era lido só por service role
--   (`deliver.ts`, `/api/v1/webhooks`). `select('*')` nessas tabelas com o
--   cliente de sessão passa a dar 42501 (de propósito).
--
-- Coluna NOVA no futuro (risco documentado)
--   Um `ALTER TABLE ... ADD COLUMN` NÃO herda o SELECT por coluna: a coluna
--   nova nasce ilegível para `authenticated` (falha FECHADA — o segredo novo
--   nunca vaza por esquecimento). O custo é o inverso: uma coluna comum nova
--   precisa de `GRANT SELECT (coluna) ON public.<tabela> TO authenticated` na
--   migração que a cria, senão a tela que a lê leva 42501. As asserções abaixo
--   e o verify-112 listam as colunas que ficaram sem GRANT.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) anon sem privilégio nas duas tabelas
-- ------------------------------------------------------------
REVOKE ALL ON TABLE public.whatsapp_config   FROM anon;
REVOKE ALL ON TABLE public.webhook_endpoints FROM anon;

-- ------------------------------------------------------------
-- 2) authenticated: SELECT por coluna, sem as cifradas
--    (REVOKE de tabela também limpa privilégio de coluna que já existisse)
-- ------------------------------------------------------------
REVOKE SELECT ON TABLE public.whatsapp_config FROM authenticated;

GRANT SELECT (
  id,
  user_id,
  account_id,
  channel_id,
  phone_number_id,
  waba_id,
  app_id,
  status,
  connected_at,
  registered_at,
  subscribed_apps_at,
  last_registration_error,
  messaging_limit_tier,
  messaging_limit_checked_at,
  broadcast_cooldown_days,
  created_at,
  updated_at
) ON public.whatsapp_config TO authenticated;

REVOKE SELECT ON TABLE public.webhook_endpoints FROM authenticated;

GRANT SELECT (
  id,
  account_id,
  created_by,
  url,
  events,
  is_active,
  last_delivery_at,
  failure_count,
  created_at
) ON public.webhook_endpoints TO authenticated;

COMMENT ON COLUMN public.whatsapp_config.access_token IS
  'Token da Meta, AES-256-GCM. Legível só por service_role (112, P-15); nunca devolvido ao navegador.';
COMMENT ON COLUMN public.whatsapp_config.app_secret IS
  'App Secret da Meta, AES-256-GCM. Legível só por service_role (112, P-15).';
COMMENT ON COLUMN public.whatsapp_config.verify_token IS
  'Token de verificação do webhook da Meta, AES-256-GCM. Legível só por service_role (112, P-15).';
COMMENT ON COLUMN public.webhook_endpoints.secret IS
  'Chave HMAC do webhook de saída, AES-256-GCM. Legível só por service_role (112, P-15); a API só a devolve na criação.';

-- ------------------------------------------------------------
-- Asserções finais (falham alto; tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_spec    text;
  v_tbl     regclass;
  v_secret  text[];
  v_col     text;
  v_missing text;
BEGIN
  -- 'tabela|coluna,coluna' (texto, para aceitar listas de tamanhos diferentes)
  FOREACH v_spec IN ARRAY ARRAY[
    'public.whatsapp_config|access_token,app_secret,verify_token',
    'public.webhook_endpoints|secret'
  ] LOOP
    v_tbl    := split_part(v_spec, '|', 1)::regclass;
    v_secret := string_to_array(split_part(v_spec, '|', 2), ',');

    -- anon: nada
    IF has_any_column_privilege('anon', v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('anon', v_tbl, 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION '112: anon ainda tem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;

    -- authenticated: sem SELECT de tabela, sem as colunas cifradas
    IF has_table_privilege('authenticated', v_tbl, 'SELECT') THEN
      RAISE EXCEPTION '112: authenticated ainda tem SELECT de tabela em %.', v_tbl
        USING ERRCODE = '55006';
    END IF;
    FOREACH v_col IN ARRAY v_secret LOOP
      IF has_column_privilege('authenticated', v_tbl, v_col, 'SELECT') THEN
        RAISE EXCEPTION '112: authenticated ainda le %.%.', v_tbl, v_col USING ERRCODE = '55006';
      END IF;
      IF has_column_privilege('anon', v_tbl, v_col, 'SELECT') THEN
        RAISE EXCEPTION '112: anon ainda le %.%.', v_tbl, v_col USING ERRCODE = '55006';
      END IF;
      IF NOT has_column_privilege('service_role', v_tbl, v_col, 'SELECT') THEN
        RAISE EXCEPTION '112: service_role perdeu a leitura de %.% (o servidor quebraria).', v_tbl, v_col
          USING ERRCODE = '55006';
      END IF;
    END LOOP;

    -- toda outra coluna segue legível para a tela
    SELECT string_agg(a.attname, ', ' ORDER BY a.attnum)
      INTO v_missing
      FROM pg_attribute a
     WHERE a.attrelid = v_tbl
       AND a.attnum > 0 AND NOT a.attisdropped
       AND a.attname <> ALL (v_secret)
       AND NOT has_column_privilege('authenticated', v_tbl, a.attname, 'SELECT');
    IF v_missing IS NOT NULL THEN
      RAISE EXCEPTION '112: colunas sem SELECT para authenticated em % (a tela quebraria): %.', v_tbl, v_missing
        USING ERRCODE = '55006';
    END IF;

    -- escrita de admin+ preservada (a RLS decide) e service_role intacto
    IF NOT (has_table_privilege('authenticated', v_tbl, 'INSERT')
            AND has_table_privilege('authenticated', v_tbl, 'UPDATE')
            AND has_table_privilege('authenticated', v_tbl, 'DELETE')) THEN
      RAISE EXCEPTION '112: authenticated perdeu INSERT/UPDATE/DELETE em %.', v_tbl USING ERRCODE = '55006';
    END IF;
    IF NOT (has_table_privilege('service_role', v_tbl, 'SELECT')
            AND has_table_privilege('service_role', v_tbl, 'INSERT')
            AND has_table_privilege('service_role', v_tbl, 'UPDATE')
            AND has_table_privilege('service_role', v_tbl, 'DELETE')) THEN
      RAISE EXCEPTION '112: service_role perdeu privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
  END LOOP;
END $$;

COMMIT;
```
