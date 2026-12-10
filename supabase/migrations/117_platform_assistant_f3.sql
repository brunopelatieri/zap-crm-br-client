-- ============================================================
-- 117_platform_assistant_f3.sql — SPEC 091 F3 (widget do assistente)
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (confirmar antes).
-- Idempotente. Depende da 115. Depois de aplicar: `get_advisors`
-- (security) no `vn` e `scripts/verify-117-platform-assistant-f3.sql`.
--
-- O que cria (SPEC 091 A-6, A-10, A-11; F0 §3.1, §3.3, §3.4):
--
--   1. `platform_assistant_threads.title`: título curto do fio, JÁ
--      mascarado pelo app (F0 §3.3), para a lista do widget e do console
--      sem ler a primeira mensagem de cada fio.
--
--   2. `platform_assistant_escalations`: o pedido de suporte (A-10). Tabela
--      PRÓPRIA porque sobrevive ao fio apagado pelo usuário (F0 §3.4):
--        account_id  CASCADE  (excluir a conta é eliminação, F0 §3.1)
--        user_id     SET NULL (o pedido continua para o suporte)
--        thread_id   SET NULL (o usuário pode apagar a conversa)
--      `summary` é o resumo MASCARADO que foi para o e-mail/webhook. Uma
--      escalada aberta por fio (índice único parcial). Mesma disciplina da
--      115: RLS ligada, NENHUMA policy, nada para PUBLIC/anon/authenticated.
--
--   3. RPCs, todas SECURITY DEFINER com search_path fixo, guarda de papel
--      no corpo e EXECUTE só para service_role (a rota do widget chama
--      depois de resolver conta e usuário pela SESSÃO):
--        release_platform_assistant_message   devolve 1 da quota mensal
--                                             quando o provedor falha (a
--                                             115 consome antes da chamada)
--        record_platform_assistant_turn       grava o turno inteiro numa
--                                             transação (fio, 2 mensagens,
--                                             uso) e confere o DONO do fio
--        escalate_platform_assistant_thread   abre (ou devolve a aberta)
--                                             escalada do fio do dono
--        purge_platform_assistant             retenção: 90 dias de conteúdo
--                                             e de escalada resolvida, 13
--                                             meses de uso (fase 10 do
--                                             /api/automations/cron)
--
-- Nenhum seed, nenhum plano ligado (A-5, A-18; critério de saída da F3).
--
-- Observação sobre reaplicar a 115 DEPOIS desta: a asserção 12.4 da 115
-- ("nenhuma tabela fora do assistente referencia threads") passaria a ver
-- `platform_assistant_escalations.thread_id` (SET NULL, não cascateia
-- nada). A 115 não deve ser reaplicada no `vn`; se for (banco local), rode
-- a 117 de novo em seguida. A asserção equivalente vive aqui (seção 7.4).
-- ============================================================

-- Dependências (falham alto antes de criar qualquer coisa).
DO $$
BEGIN
  IF to_regclass('public.platform_assistant_threads') IS NULL
     OR to_regclass('public.platform_assistant_messages') IS NULL
     OR to_regclass('public.platform_assistant_usage') IS NULL THEN
    RAISE EXCEPTION '117: tabelas do assistente ausentes — rode a 115 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.claim_platform_assistant_message(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION '117: claim_platform_assistant_message ausente — rode a 115 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regclass('public.account_usage_counters') IS NULL THEN
    RAISE EXCEPTION '117: account_usage_counters ausente.' USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 1) platform_assistant_threads.title
-- ------------------------------------------------------------
ALTER TABLE public.platform_assistant_threads
  ADD COLUMN IF NOT EXISTS title TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'platform_assistant_threads_title_len'
                    AND conrelid = 'public.platform_assistant_threads'::regclass) THEN
    ALTER TABLE public.platform_assistant_threads
      ADD CONSTRAINT platform_assistant_threads_title_len
      CHECK (title IS NULL OR char_length(title) <= 120);
  END IF;
END;
$$;

-- Retenção por última mensagem (purge) e lista do widget por usuário.
CREATE INDEX IF NOT EXISTS platform_assistant_threads_last_message_idx
  ON public.platform_assistant_threads (COALESCE(last_message_at, created_at));

-- ------------------------------------------------------------
-- 2) platform_assistant_escalations
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_escalations (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id     UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  thread_id   UUID        REFERENCES public.platform_assistant_threads(id) ON DELETE SET NULL,
  -- 'user' = botão "Falar com o suporte"; 'assistant' = a base não cobriu.
  source      TEXT        NOT NULL CHECK (source IN ('user', 'assistant')),
  locale      TEXT        CHECK (locale IS NULL OR locale ~ '^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$'),
  -- Resumo MASCARADO (o mesmo texto que foi para o e-mail/webhook).
  summary     TEXT        NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 4000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

COMMENT ON TABLE public.platform_assistant_escalations IS
  'SPEC 091 A-10: pedido de suporte do widget. Sobrevive ao fio apagado (thread_id/user_id SET NULL), sai com a conta. Resumo mascarado. Retencao: 90 dias depois de resolvido.';

-- Uma escalada ABERTA por fio: o botão repetido não reenvia e-mail.
CREATE UNIQUE INDEX IF NOT EXISTS platform_assistant_escalations_open_thread_key
  ON public.platform_assistant_escalations (thread_id)
  WHERE resolved_at IS NULL AND thread_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS platform_assistant_escalations_account_idx
  ON public.platform_assistant_escalations (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_assistant_escalations_created_idx
  ON public.platform_assistant_escalations (created_at DESC);
CREATE INDEX IF NOT EXISTS platform_assistant_escalations_resolved_idx
  ON public.platform_assistant_escalations (resolved_at)
  WHERE resolved_at IS NOT NULL;
-- SET NULL de user_id ao excluir o usuário.
CREATE INDEX IF NOT EXISTS platform_assistant_escalations_user_idx
  ON public.platform_assistant_escalations (user_id);

-- RLS ligada, ZERO policy, nenhum privilégio fora do service_role (115 §9).
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  ALTER TABLE public.platform_assistant_escalations ENABLE ROW LEVEL SECURITY;
  FOR v_pol IN SELECT policyname FROM pg_policies
                WHERE schemaname = 'public' AND tablename = 'platform_assistant_escalations' LOOP
    EXECUTE format('DROP POLICY %I ON public.platform_assistant_escalations', v_pol.policyname);
  END LOOP;
  REVOKE ALL ON TABLE public.platform_assistant_escalations FROM PUBLIC;
  REVOKE ALL ON TABLE public.platform_assistant_escalations FROM anon;
  REVOKE ALL ON TABLE public.platform_assistant_escalations FROM authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.platform_assistant_escalations TO service_role;
END;
$$;

-- ------------------------------------------------------------
-- 3) release_platform_assistant_message — devolve 1 da quota mensal
-- ------------------------------------------------------------
-- `p_period` = 'YYYY-MM' do instante do CLAIM (o app calcula na hora em
-- que reserva): uma falha que acontece depois da virada do mês devolve a
-- vaga do mês certo, nunca a de um mês que ainda nem foi usado. Nunca
-- passa de zero. Devolve o valor resultante (0 quando não havia contador).
CREATE OR REPLACE FUNCTION public.release_platform_assistant_message(
  p_account_id uuid,
  p_period     text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_value integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'release_platform_assistant_message: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_period IS NULL
     OR p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'release_platform_assistant_message: account and period (YYYY-MM) are required' USING ERRCODE = '22023';
  END IF;

  UPDATE account_usage_counters
     SET value = value - 1, updated_at = now()
   WHERE account_id = p_account_id
     AND metric = 'assistant_messages:' || p_period
     AND value > 0
  RETURNING value INTO v_value;

  IF NOT FOUND THEN
    SELECT value INTO v_value FROM account_usage_counters
     WHERE account_id = p_account_id AND metric = 'assistant_messages:' || p_period;
  END IF;
  RETURN COALESCE(v_value, 0);
END;
$$;

ALTER FUNCTION public.release_platform_assistant_message(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_platform_assistant_message(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_platform_assistant_message(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.release_platform_assistant_message(uuid, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.release_platform_assistant_message(uuid, text) TO service_role;

COMMENT ON FUNCTION public.release_platform_assistant_message(uuid, text) IS
  'SPEC 091 F3: devolve 1 mensagem da quota mensal do assistente (periodo do claim) quando o provedor falha. Nunca abaixo de zero. So service_role.';

-- ------------------------------------------------------------
-- 4) record_platform_assistant_turn — o turno numa transação só
-- ------------------------------------------------------------
-- outcome:
--   ok                fio criado (p_thread_id NULL) ou do DONO (conta E
--                     usuário iguais); as duas mensagens e a linha de uso
--                     gravadas; `last_message_at` atualizado
--   thread_not_found  o fio não existe ou é de outra conta/usuário (o app
--                     responde 404 sem dizer qual dos dois)
--   thread_full       o fio já tem `p_max_messages` mensagens
-- Os textos chegam JÁ MASCARADOS (F0 §3.3: só o texto mascarado é guardado).
-- Uma violação de CHECK (provedor inválido, texto grande demais) lança e
-- desfaz tudo: nunca fica mensagem sem a linha de uso, nem o contrário.
CREATE OR REPLACE FUNCTION public.record_platform_assistant_turn(
  p_account_id        uuid,
  p_user_id           uuid,
  p_thread_id         uuid,
  p_title             text,
  p_user_text         text,
  p_assistant_text    text,
  p_sources           jsonb,
  p_tool_calls        jsonb,
  p_provider          text,
  p_model             text,
  p_prompt_tokens     integer,
  p_completion_tokens integer,
  p_total_tokens      integer,
  p_cost_usd          numeric,
  p_steps             integer,
  p_max_messages      integer DEFAULT 40
)
RETURNS TABLE (outcome text, thread_id uuid, message_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread  uuid;
  v_count   integer;
  v_max     integer := LEAST(GREATEST(COALESCE(p_max_messages, 40), 2), 500);
  v_msg     uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'record_platform_assistant_turn: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_user_id IS NULL
     OR p_user_text IS NULL OR p_assistant_text IS NULL THEN
    RAISE EXCEPTION 'record_platform_assistant_turn: account, user and texts are required' USING ERRCODE = '22023';
  END IF;

  IF p_thread_id IS NULL THEN
    INSERT INTO platform_assistant_threads (account_id, user_id, title, last_message_at)
    VALUES (p_account_id, p_user_id, NULLIF(left(btrim(COALESCE(p_title, '')), 120), ''), now())
    RETURNING id INTO v_thread;
  ELSE
    -- O lock serializa turnos simultâneos do mesmo fio (o teto vale).
    SELECT t.id INTO v_thread
      FROM platform_assistant_threads t
     WHERE t.id = p_thread_id
       AND t.account_id = p_account_id
       AND t.user_id = p_user_id
     FOR UPDATE;
    IF v_thread IS NULL THEN
      RETURN QUERY SELECT 'thread_not_found'::text, NULL::uuid, NULL::uuid;
      RETURN;
    END IF;
    SELECT count(*)::integer INTO v_count
      FROM platform_assistant_messages m WHERE m.thread_id = v_thread;
    IF v_count + 2 > v_max THEN
      RETURN QUERY SELECT 'thread_full'::text, v_thread, NULL::uuid;
      RETURN;
    END IF;
    UPDATE platform_assistant_threads t
       SET last_message_at = now(),
           title = COALESCE(t.title, NULLIF(left(btrim(COALESCE(p_title, '')), 120), ''))
     WHERE t.id = v_thread;
  END IF;

  INSERT INTO platform_assistant_messages (thread_id, account_id, role, content)
  VALUES (v_thread, p_account_id, 'user', p_user_text);

  INSERT INTO platform_assistant_messages (thread_id, account_id, role, content, sources, tool_calls)
  VALUES (v_thread, p_account_id, 'assistant', p_assistant_text,
          COALESCE(p_sources, '[]'::jsonb), COALESCE(p_tool_calls, '[]'::jsonb))
  RETURNING id INTO v_msg;

  INSERT INTO platform_assistant_usage (account_id, user_id, thread_id, provider, model,
                                        prompt_tokens, completion_tokens, total_tokens,
                                        cost_usd, steps)
  VALUES (p_account_id, p_user_id, v_thread, p_provider, p_model,
          GREATEST(COALESCE(p_prompt_tokens, 0), 0),
          GREATEST(COALESCE(p_completion_tokens, 0), 0),
          GREATEST(COALESCE(p_total_tokens, 0), 0),
          p_cost_usd,
          GREATEST(COALESCE(p_steps, 1), 0));

  RETURN QUERY SELECT 'ok'::text, v_thread, v_msg;
END;
$$;

ALTER FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) TO service_role;

COMMENT ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer) IS
  'SPEC 091 F3: grava um turno do assistente (fio do dono, pergunta e resposta mascaradas, linha de uso) numa transacao. So service_role.';

-- ------------------------------------------------------------
-- 5) escalate_platform_assistant_thread — A-10
-- ------------------------------------------------------------
-- outcome:
--   ok                `created` = true: escalada nova (o app emite o
--                     evento `assistant.escalated`); false: já havia uma
--                     aberta para o fio (idempotente, nenhum e-mail novo)
--   thread_not_found  fio inexistente ou de outra conta/usuário
CREATE OR REPLACE FUNCTION public.escalate_platform_assistant_thread(
  p_account_id uuid,
  p_user_id    uuid,
  p_thread_id  uuid,
  p_summary    text,
  p_source     text,
  p_locale     text
)
RETURNS TABLE (outcome text, escalation_id uuid, created boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread uuid;
  v_esc    uuid;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'escalate_platform_assistant_thread: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_user_id IS NULL OR p_thread_id IS NULL THEN
    RAISE EXCEPTION 'escalate_platform_assistant_thread: account, user and thread are required' USING ERRCODE = '22023';
  END IF;

  -- O lock do fio serializa dois cliques simultâneos.
  SELECT t.id INTO v_thread
    FROM platform_assistant_threads t
   WHERE t.id = p_thread_id
     AND t.account_id = p_account_id
     AND t.user_id = p_user_id
   FOR UPDATE;
  IF v_thread IS NULL THEN
    RETURN QUERY SELECT 'thread_not_found'::text, NULL::uuid, false;
    RETURN;
  END IF;

  SELECT e.id INTO v_esc
    FROM platform_assistant_escalations e
   WHERE e.thread_id = v_thread AND e.resolved_at IS NULL
   LIMIT 1;
  IF v_esc IS NOT NULL THEN
    RETURN QUERY SELECT 'ok'::text, v_esc, false;
    RETURN;
  END IF;

  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, locale, summary)
  VALUES (p_account_id, p_user_id, v_thread, p_source, NULLIF(btrim(COALESCE(p_locale, '')), ''), p_summary)
  RETURNING id INTO v_esc;

  UPDATE platform_assistant_threads t
     SET status = 'escalated', escalated_at = now()
   WHERE t.id = v_thread;

  RETURN QUERY SELECT 'ok'::text, v_esc, true;
END;
$$;

ALTER FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) TO service_role;

COMMENT ON FUNCTION public.escalate_platform_assistant_thread(uuid, uuid, uuid, text, text, text) IS
  'SPEC 091 A-10: abre (ou devolve a aberta) a escalada do fio do dono, com resumo mascarado, e marca o fio como escalado. So service_role.';

-- ------------------------------------------------------------
-- 6) purge_platform_assistant — retenção (F0 §3.1)
-- ------------------------------------------------------------
-- p_content_days  fios sem mensagem há N dias (mensagens saem em cascata)
--                 e escaladas resolvidas há N dias (limitado a 30..3650;
--                 padrão 90)
-- p_usage_months  linhas de uso com mais de N meses (limitado a 1..120;
--                 padrão 13)
-- p_limit         linhas por tabela por chamada (limitado a 1..5000;
--                 padrão 1000). Mais antigas primeiro.
-- Escalada ABERTA nunca sai por idade (é pedido em andamento).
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
  v_days   integer := LEAST(GREATEST(COALESCE(p_content_days, 90), 30), 3650);
  v_months integer := LEAST(GREATEST(COALESCE(p_usage_months, 13), 1), 120);
  v_limit  integer := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000);
  v_t      integer;
  v_e      integer;
  v_u      integer;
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

  WITH victims AS (
    SELECT e.id
      FROM platform_assistant_escalations e
     WHERE e.resolved_at IS NOT NULL
       AND e.resolved_at < now() - make_interval(days => v_days)
     ORDER BY e.resolved_at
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
  'SPEC 091 A-11/F0 3.1: retencao do assistente (90 dias de conversa e de escalada resolvida, 13 meses de uso), com teto por chamada. So service_role (fase 10 do cron).';

-- ------------------------------------------------------------
-- 7) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn  TEXT;
  v_n   INTEGER;
  v_bad TEXT;
BEGIN
  -- 7.1 Escaladas: RLS ligada, zero policy, nada para anon/authenticated.
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname = 'platform_assistant_escalations'
                    AND c.relrowsecurity) THEN
    RAISE EXCEPTION '117: platform_assistant_escalations sem RLS ligada.' USING ERRCODE = '55006';
  END IF;
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'platform_assistant_escalations';
  IF v_n > 0 THEN
    RAISE EXCEPTION '117: platform_assistant_escalations tem % policy(ies).', v_n USING ERRCODE = '55006';
  END IF;
  IF has_any_column_privilege('anon', 'public.platform_assistant_escalations', 'SELECT, INSERT, UPDATE, REFERENCES')
     OR has_table_privilege('anon', 'public.platform_assistant_escalations', 'DELETE, TRUNCATE, TRIGGER')
     OR has_any_column_privilege('authenticated', 'public.platform_assistant_escalations', 'SELECT, INSERT, UPDATE, REFERENCES')
     OR has_table_privilege('authenticated', 'public.platform_assistant_escalations', 'DELETE, TRUNCATE, TRIGGER') THEN
    RAISE EXCEPTION '117: anon ou authenticated tem privilegio em platform_assistant_escalations.' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.platform_assistant_escalations', 'SELECT')
          AND has_table_privilege('service_role', 'public.platform_assistant_escalations', 'INSERT')
          AND has_table_privilege('service_role', 'public.platform_assistant_escalations', 'UPDATE')
          AND has_table_privilege('service_role', 'public.platform_assistant_escalations', 'DELETE')) THEN
    RAISE EXCEPTION '117: service_role sem privilegio em platform_assistant_escalations.' USING ERRCODE = '55006';
  END IF;

  -- 7.2 As 4 funções: só service_role, DEFINER com search_path fixo.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.release_platform_assistant_message(uuid,text)',
    'public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer)',
    'public.escalate_platform_assistant_thread(uuid,uuid,uuid,text,text,text)',
    'public.purge_platform_assistant(integer,integer,integer)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '117: privilegios de % errados.', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef
                     AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%')) THEN
      RAISE EXCEPTION '117: % sem SECURITY DEFINER ou sem search_path fixo.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- 7.3 FKs das escaladas: exatamente as previstas.
  SELECT string_agg(format('%s=%s', a.attname, c.confdeltype), ', ' ORDER BY a.attname)
    INTO v_bad
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f'
     AND c.conrelid = 'public.platform_assistant_escalations'::regclass;
  IF v_bad IS DISTINCT FROM 'account_id=c, thread_id=n, user_id=n' THEN
    RAISE EXCEPTION '117: FKs de platform_assistant_escalations inesperadas: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 7.4 A cascata do usuário/conta continua terminando no assistente: só
  -- messages, usage e escalations referenciam threads, e nada referencia
  -- messages fora do próprio assistente (incidente da 088).
  SELECT string_agg(c.conrelid::regclass::text, ', ')
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.confrelid IN ('public.platform_assistant_threads'::regclass,
                         'public.platform_assistant_messages'::regclass)
     AND c.conrelid NOT IN ('public.platform_assistant_messages'::regclass,
                            'public.platform_assistant_usage'::regclass,
                            'public.platform_assistant_escalations'::regclass);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '117: tabela fora do assistente referencia threads/messages: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 7.5 Coluna title.
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'platform_assistant_threads'
                    AND column_name = 'title') THEN
    RAISE EXCEPTION '117: platform_assistant_threads.title ausente.' USING ERRCODE = '55006';
  END IF;
END;
$$;
