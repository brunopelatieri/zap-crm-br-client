-- ============================================================
-- 118_platform_assistant_hardening.sql — SPEC 091, correções da revisão de
-- segurança (`docs/spec-091-revisao-seguranca.md`): S-1, S-2 e S-7.
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Depende da 115 e da 117. Depois de
-- aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-118-platform-assistant-hardening.sql`.
--
-- Ordem de deploy: tanto faz, mas o recomendado é o código primeiro. Com o
-- código antigo, o resultado novo `account_budget_exhausted` cai no
-- `parseClaimRow` como `error` → o widget responde "indisponível" (falha
-- fechada, nunca "liberado"). A purga e o REVOKE não dependem do código.
--
-- O que muda (as DUAS funções mantêm assinatura, SECURITY DEFINER,
-- `search_path = public, pg_temp`, dono `postgres`, REVOKE nominal de
-- PUBLIC/anon/authenticated e EXECUTE só para `service_role`):
--
--   1. S-1 `purge_platform_assistant(integer, integer, integer)`: além do
--      que a 117 já apagava (fio sem mensagem há N dias, escalada RESOLVIDA
--      há N dias, uso com mais de M meses), a rede de segurança para a
--      escalada esquecida:
--        a) escalada ABERTA criada há mais de `v_open_days` (180; espelho de
--           `ASSISTANT_OPEN_ESCALATION_MAX_DAYS`, `limits.ts`);
--        b) escalada SEM FIO (`thread_id IS NULL`: o usuário apagou a
--           conversa) criada há mais de N dias (90), aberta ou não.
--      O retorno continua `(threads, escalations, usage)`: `escalations`
--      soma as três regras. Teto por chamada e "mais antiga primeiro",
--      como antes.
--
--   2. S-2 `claim_platform_assistant_message(uuid, uuid, integer)`: teto
--      diário de tokens POR CONTA = floor(orçamento global × 15 / 100)
--      (`v_account_pct`, espelho de `ASSISTANT_ACCOUNT_DAILY_BUDGET_PERCENT`,
--      `limits.ts`; nunca menor que 1). Conferido DEPOIS do teto por usuário e ANTES do
--      orçamento global; devolve `account_budget_exhausted` com `used` 0 e
--      `limit` = quota mensal, como `budget_exhausted` (sem tokens, que
--      revelariam o orçamento global ao cliente). Linhas de uso
--      sem conta (teste do provedor, conta excluída) contam só no global.
--      Índice usado: `platform_assistant_usage_account_idx (account_id,
--      created_at)`, da 115.
--
--   3. S-7 `platform_audit_log`: REVOKE ALL de PUBLIC, anon e authenticated
--      (o privilégio padrão da 069 nunca foi revogado; a RLS sem policy já
--      barrava as linhas, mas TRUNCATE/TRIGGER não passam pela RLS). Nenhum
--      código lê ou grava a tabela pela sessão: só `service_role`.
--
-- Nenhum seed, nenhum plano ligado.
-- ============================================================

-- Dependências (falham alto antes de mudar qualquer coisa).
DO $$
BEGIN
  IF to_regprocedure('public.claim_platform_assistant_message(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION '118: claim_platform_assistant_message ausente — rode a 115 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.purge_platform_assistant(integer,integer,integer)') IS NULL
     OR to_regclass('public.platform_assistant_escalations') IS NULL THEN
    RAISE EXCEPTION '118: purge_platform_assistant/escalations ausentes — rode a 117 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regclass('public.platform_audit_log') IS NULL THEN
    RAISE EXCEPTION '118: platform_audit_log ausente — rode a 069 primeiro.' USING ERRCODE = '55006';
  END IF;
END;
$$;

-- Índice que a regra (b) da purga usa (escaladas sem fio, por idade).
CREATE INDEX IF NOT EXISTS platform_assistant_escalations_orphan_idx
  ON public.platform_assistant_escalations (created_at)
  WHERE thread_id IS NULL;

-- ------------------------------------------------------------
-- 1) S-1 — purge_platform_assistant com rede de segurança
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_platform_assistant(
  p_content_days integer DEFAULT 90,
  p_usage_months integer DEFAULT 13,
  p_limit        integer DEFAULT 1000
)
RETURNS TABLE (threads integer, escalations integer, usage integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days      integer := LEAST(GREATEST(COALESCE(p_content_days, 90), 30), 3650);
  v_months    integer := LEAST(GREATEST(COALESCE(p_usage_months, 13), 1), 120);
  v_limit     integer := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000);
  -- Espelho de ASSISTANT_OPEN_ESCALATION_MAX_DAYS (limits.ts). Nunca menor
  -- que o prazo de conteúdo.
  v_open_days integer := GREATEST(180, LEAST(GREATEST(COALESCE(p_content_days, 90), 30), 3650));
  v_t         integer;
  v_e         integer;
  v_u         integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'purge_platform_assistant: forbidden' USING ERRCODE = '42501';
  END IF;

  WITH victims AS (
    SELECT t.id
      FROM platform_assistant_threads t
     WHERE COALESCE(t.last_message_at, t.created_at) < now() - make_interval(days => v_days)
     ORDER BY COALESCE(t.last_message_at, t.created_at)
     LIMIT v_limit
  ), gone AS (
    DELETE FROM platform_assistant_threads t USING victims v
     WHERE t.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_t FROM gone;

  -- Escaladas: (1) resolvida há N dias; (2) aberta há `v_open_days`;
  -- (3) sem fio, criada há N dias. Rodam DEPOIS dos fios, para que um fio
  -- que acabou de sair já deixe a escalada dele com thread_id NULL.
  WITH victims AS (
    SELECT e.id
      FROM platform_assistant_escalations e
     WHERE (e.resolved_at IS NOT NULL
            AND e.resolved_at < now() - make_interval(days => v_days))
        OR (e.resolved_at IS NULL
            AND e.created_at < now() - make_interval(days => v_open_days))
        OR (e.thread_id IS NULL
            AND e.created_at < now() - make_interval(days => v_days))
     ORDER BY COALESCE(e.resolved_at, e.created_at)
     LIMIT v_limit
  ), gone AS (
    DELETE FROM platform_assistant_escalations e USING victims v
     WHERE e.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_e FROM gone;

  WITH victims AS (
    SELECT u.id
      FROM platform_assistant_usage u
     WHERE u.created_at < now() - make_interval(months => v_months)
     ORDER BY u.created_at
     LIMIT v_limit
  ), gone AS (
    DELETE FROM platform_assistant_usage u USING victims v
     WHERE u.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_u FROM gone;

  RETURN QUERY SELECT v_t, v_e, v_u;
END;
$$;

ALTER FUNCTION public.purge_platform_assistant(integer, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.purge_platform_assistant(integer, integer, integer) TO service_role;

COMMENT ON FUNCTION public.purge_platform_assistant(integer, integer, integer) IS
  'SPEC 091 A-11/F0 3.1/S-1: retencao do assistente (90 dias de conversa e de escalada resolvida; escalada aberta ha 180 dias ou sem fio ha 90 dias; 13 meses de uso), com teto por chamada. So service_role (fase 10 do cron).';

-- ------------------------------------------------------------
-- 2) S-2 — claim_platform_assistant_message com teto por conta
-- ------------------------------------------------------------
-- Mesmo corpo da 115, mais o bloco "Teto diário da CONTA" antes do
-- orçamento global. Ordem dos resultados: not_configured, account_blocked,
-- forbidden, feature_off, user_daily_limit, account_budget_exhausted,
-- budget_exhausted, quota_exceeded, ok.
CREATE OR REPLACE FUNCTION public.claim_platform_assistant_message(
  p_account_id       uuid,
  p_user_id          uuid,
  p_user_daily_limit integer DEFAULT 40
)
RETURNS TABLE (outcome text, used integer, "limit" integer, plan_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  -- Espelho de ASSISTANT_ACCOUNT_DAILY_BUDGET_PERCENT (limits.ts).
  v_account_pct   constant integer := 15;
  v_cfg_ok        boolean;
  v_budget        bigint;
  v_account_cap   bigint;
  v_spent         bigint;
  v_account_spent bigint;
  v_plan          text;
  v_limit         integer;
  v_metric        text;
  v_used          integer;
  v_day           timestamptz;
  v_daily         integer := COALESCE(p_user_daily_limit, 40);
  v_today         integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: account and user are required' USING ERRCODE = '22023';
  END IF;
  IF v_daily < 0 THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: daily limit must be >= 0' USING ERRCODE = '22023';
  END IF;

  SELECT (c.is_active AND c.api_key IS NOT NULL AND btrim(c.model) <> ''),
         c.daily_token_budget
    INTO v_cfg_ok, v_budget
    FROM platform_assistant_config c
   WHERE c.id;
  IF NOT COALESCE(v_cfg_ok, false) THEN
    RETURN QUERY SELECT 'not_configured'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM accounts a WHERE a.id = p_account_id AND a.blocked_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = p_account_id) THEN
    RETURN QUERY SELECT 'account_blocked'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles p
     WHERE p.user_id = p_user_id
       AND p.account_id = p_account_id
       AND p.account_role IN ('owner', 'admin')
       AND p.blocked_at IS NULL
  ) THEN
    RETURN QUERY SELECT 'forbidden'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF NOT public.plan_feature_strict(p_account_id, 'platform_assistant_enabled') THEN
    RETURN QUERY SELECT 'feature_off'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  SELECT p.code,
         NULLIF((p.limits || ap.limit_overrides) ->> 'assistant_messages_month', '')::integer
    INTO v_plan, v_limit
    FROM account_plans ap
    JOIN plans p ON p.id = ap.plan_id
   WHERE ap.account_id = p_account_id;
  -- Ausente (ou null explícito) = 0: falha fechada.
  v_limit := COALESCE(v_limit, 0);

  -- Início do dia em São Paulo, como instante.
  v_day := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';

  -- Teto diário por usuário (A-6): turnos já gravados hoje.
  SELECT count(*)::integer INTO v_today
    FROM platform_assistant_usage u
   WHERE u.user_id = p_user_id
     AND u.created_at >= v_day;
  IF v_today >= v_daily THEN
    RETURN QUERY SELECT 'user_daily_limit'::text, v_today, v_daily, v_plan;
    RETURN;
  END IF;

  -- Teto diário da CONTA (S-2): uma conta não esgota o orçamento de todas.
  -- Nunca menor que 1 token (orçamento minúsculo não trava toda conta
  -- antes do global). Devolve `used`/`limit` como `budget_exhausted`
  -- (0 e a quota mensal): tokens no 429 revelariam o orçamento global
  -- (teto × 100 / 15) a quem é só cliente.
  v_account_cap := GREATEST(1, floor(COALESCE(v_budget, 0)::numeric * v_account_pct / 100))::bigint;
  SELECT COALESCE(sum(u.total_tokens), 0) INTO v_account_spent
    FROM platform_assistant_usage u
   WHERE u.account_id = p_account_id
     AND u.created_at >= v_day;
  IF v_account_spent >= v_account_cap THEN
    RETURN QUERY SELECT 'account_budget_exhausted'::text, 0, v_limit, v_plan;
    RETURN;
  END IF;

  SELECT COALESCE(sum(u.total_tokens), 0) INTO v_spent
    FROM platform_assistant_usage u
   WHERE u.created_at >= v_day;
  IF v_spent >= v_budget THEN
    RETURN QUERY SELECT 'budget_exhausted'::text, 0, v_limit, v_plan;
    RETURN;
  END IF;

  v_metric := 'assistant_messages:'
    || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');

  -- A linha do contador é o lock (padrão de claim_ai_tool_call, 106):
  -- incremento condicional, só passa se ainda há vaga.
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  VALUES (p_account_id, v_metric, 0, now())
  ON CONFLICT (account_id, metric) DO NOTHING;

  UPDATE account_usage_counters
     SET value = value + 1, updated_at = now()
   WHERE account_id = p_account_id
     AND metric = v_metric
     AND value < v_limit
  RETURNING value INTO v_used;

  IF NOT FOUND THEN
    SELECT value INTO v_used
      FROM account_usage_counters
     WHERE account_id = p_account_id AND metric = v_metric;
    RETURN QUERY SELECT 'quota_exceeded'::text, COALESCE(v_used, 0), v_limit, v_plan;
    RETURN;
  END IF;

  RETURN QUERY SELECT 'ok'::text, v_used, v_limit, v_plan;
END;
$$;

ALTER FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) TO service_role;

COMMENT ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) IS
  'SPEC 091 A-4/A-5/A-6/A-18/S-2: reserva uma mensagem do assistente (config ligada, conta livre, owner/admin, recurso estrito, teto diario por usuario, teto diario de tokens da conta = 15% do orcamento, orcamento diario global, quota mensal atomica com ausente = 0). So service_role.';

-- ------------------------------------------------------------
-- 3) S-7 — platform_audit_log só para service_role
-- ------------------------------------------------------------
-- Um comando por papel (lição da 097/116: o privilégio padrão é nominal).
REVOKE ALL ON TABLE public.platform_audit_log FROM PUBLIC;
REVOKE ALL ON TABLE public.platform_audit_log FROM anon;
REVOKE ALL ON TABLE public.platform_audit_log FROM authenticated;
GRANT SELECT, INSERT ON TABLE public.platform_audit_log TO service_role;

-- ------------------------------------------------------------
-- 4) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn  TEXT;
  v_src TEXT;
BEGIN
  -- 4.1 As duas funções: assinatura mantida, só service_role, DEFINER com
  -- search_path fixo, dono postgres.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.claim_platform_assistant_message(uuid,uuid,integer)',
    'public.purge_platform_assistant(integer,integer,integer)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '118: privilegios de % errados.', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc
                    WHERE oid = v_fn::regprocedure AND prosecdef
                      AND pg_get_userbyid(proowner) = 'postgres'
                      AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%')) THEN
      RAISE EXCEPTION '118: % sem SECURITY DEFINER, dono postgres ou search_path fixo.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- 4.2 Os corpos novos estão no lugar (nenhuma 115/117 reaplicada por cima).
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = 'public.claim_platform_assistant_message(uuid,uuid,integer)'::regprocedure;
  IF v_src NOT LIKE '%account_budget_exhausted%' OR v_src NOT LIKE '%v_account_pct   constant integer := 15%' THEN
    RAISE EXCEPTION '118: claim_platform_assistant_message sem o teto por conta (S-2).' USING ERRCODE = '55006';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = 'public.purge_platform_assistant(integer,integer,integer)'::regprocedure;
  IF v_src NOT LIKE '%GREATEST(180,%' OR v_src NOT LIKE '%e.thread_id IS NULL%' THEN
    RAISE EXCEPTION '118: purge_platform_assistant sem a rede de seguranca das escaladas (S-1).' USING ERRCODE = '55006';
  END IF;

  -- 4.3 platform_audit_log: nada para PUBLIC/anon/authenticated, service_role
  -- lê e grava, RLS ligada.
  IF has_any_column_privilege('anon', 'public.platform_audit_log', 'SELECT, INSERT, UPDATE, REFERENCES')
     OR has_table_privilege('anon', 'public.platform_audit_log', 'DELETE, TRUNCATE, TRIGGER')
     OR has_any_column_privilege('authenticated', 'public.platform_audit_log', 'SELECT, INSERT, UPDATE, REFERENCES')
     OR has_table_privilege('authenticated', 'public.platform_audit_log', 'DELETE, TRUNCATE, TRIGGER') THEN
    RAISE EXCEPTION '118: anon ou authenticated ainda tem privilegio em platform_audit_log.' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.platform_audit_log', 'SELECT')
          AND has_table_privilege('service_role', 'public.platform_audit_log', 'INSERT')) THEN
    RAISE EXCEPTION '118: service_role sem SELECT/INSERT em platform_audit_log (o console quebraria).' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname = 'platform_audit_log' AND c.relrowsecurity) THEN
    RAISE EXCEPTION '118: platform_audit_log sem RLS ligada.' USING ERRCODE = '55006';
  END IF;
END;
$$;
