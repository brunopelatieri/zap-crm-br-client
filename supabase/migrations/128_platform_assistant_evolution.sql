-- ============================================================
-- 128_platform_assistant_evolution.sql — SPEC 093 F1 (evolução do
-- Assistente da plataforma; §5.7)
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (confirmar antes).
-- Idempotente. Depende da 115, da 117 e da 121. Depois de aplicar:
-- `get_advisors` (security) no `vn` e
-- `scripts/verify-128-platform-assistant-evolution.sql`.
--
-- Ordem de deploy: MIGRAÇÃO ANTES DO CÓDIGO. Só acrescenta objetos, e a RPC
-- nova aceita a chamada de hoje (os 16 argumentos nomeados do código em
-- produção). O código da F1 lê `platform_assistant_config.features`: sem a
-- coluna, a leitura da configuração falha fechada e o Assistente some.
--
-- O que muda:
--
--   1. `platform_assistant_config.features` (JSONB, objeto): chaves de
--      recurso da plataforma (E-19). Chave ausente = desligada, então nada
--      muda de comportamento ao aplicar.
--   2. `platform_assistant_messages.actions` (JSONB, lista): botões já
--      validados da resposta (§5.6). Vazia até a F3.
--   3. `platform_assistant_usage`: telemetria do turno (§5.8), TODA nula por
--      padrão. Só identificadores, números e valores de lista fechada;
--      nenhum texto de pergunta, resposta, argumento ou resultado.
--   4. `platform_assistant_feedback` (nova): uma nota por resposta, de quem
--      perguntou. Sai em cascata com a mensagem, o fio, a conta e o usuário.
--   5. `platform_assistant_reviews` (nova): marca do proprietário em uma
--      resposta (aprovada para exportar, rejeitada, resposta ideal). Sai em
--      cascata com a mensagem.
--   6. `record_platform_assistant_turn`: os 16 parâmetros de hoje mais
--      `p_actions` e `p_telemetry`, OPCIONAIS. A assinatura antiga é
--      removida e a nova criada na mesma transação (duas sobrecargas com
--      padrão deixariam a chamada antiga ambígua).
--   7. `set_platform_assistant_feedback` (nova): grava, troca ou retira a
--      nota, conferindo o dono, e espelha a nota na linha de uso.
--
-- `purge_platform_assistant` NÃO muda (vale a versão da 121): apagar o fio
-- leva mensagens, feedback e revisão por cascata. O verify-128 prova.
--
-- Mesma disciplina da 115: RLS ligada, NENHUMA policy, nada para PUBLIC,
-- anon e authenticated; as funções são SECURITY DEFINER com search_path
-- fixo, dono postgres, guarda de papel no corpo e EXECUTE só para
-- service_role.
--
-- NÃO reaplique a 115 nem a 117 depois desta: as asserções delas ("nada fora
-- do assistente referencia threads/messages") não conhecem feedback e
-- reviews e abortariam, e a 117 recriaria a RPC antiga ao lado da nova. A
-- asserção equivalente e atualizada vive aqui (seção 7.4).
--
-- Nenhum seed, nenhuma chave de plano, nenhum recurso ligado.
-- ============================================================

-- Dependências (falham alto antes de mudar qualquer coisa).
DO $$
BEGIN
  IF to_regclass('public.platform_assistant_config') IS NULL
     OR to_regclass('public.platform_assistant_prompts') IS NULL
     OR to_regclass('public.platform_assistant_threads') IS NULL
     OR to_regclass('public.platform_assistant_messages') IS NULL
     OR to_regclass('public.platform_assistant_usage') IS NULL
     OR to_regprocedure('public.platform_assistant_touch_updated_at()') IS NULL THEN
    RAISE EXCEPTION '128: tabelas do assistente ausentes — rode a 115 primeiro.' USING ERRCODE = '55006';
  END IF;
  -- A RPC de 16 argumentos (117) ou, ao reaplicar, a de 18 (esta).
  IF to_regprocedure('public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer)') IS NULL
     AND to_regprocedure('public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer,jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION '128: record_platform_assistant_turn ausente — rode a 117 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.resolve_platform_assistant_escalation(uuid)') IS NULL THEN
    RAISE EXCEPTION '128: resolve_platform_assistant_escalation ausente — rode a 121 primeiro.' USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 1) platform_assistant_config.features
-- ------------------------------------------------------------
ALTER TABLE public.platform_assistant_config
  ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ------------------------------------------------------------
-- 2) platform_assistant_messages.actions
-- ------------------------------------------------------------
ALTER TABLE public.platform_assistant_messages
  ADD COLUMN IF NOT EXISTS actions JSONB NOT NULL DEFAULT '[]'::jsonb;

-- ------------------------------------------------------------
-- 3) platform_assistant_usage — telemetria do turno (tudo nulo por padrão)
-- ------------------------------------------------------------
ALTER TABLE public.platform_assistant_usage
  ADD COLUMN IF NOT EXISTS message_id         UUID,
  ADD COLUMN IF NOT EXISTS outcome            TEXT,
  ADD COLUMN IF NOT EXISTS not_covered_reason TEXT,
  ADD COLUMN IF NOT EXISTS prompt_version_id  UUID,
  ADD COLUMN IF NOT EXISTS retrieval          JSONB,
  ADD COLUMN IF NOT EXISTS tool_trace         JSONB,
  ADD COLUMN IF NOT EXISTS latency_ms         INTEGER,
  ADD COLUMN IF NOT EXISTS first_text_ms      INTEGER,
  ADD COLUMN IF NOT EXISTS streamed           BOOLEAN,
  ADD COLUMN IF NOT EXISTS replaced           BOOLEAN,
  ADD COLUMN IF NOT EXISTS screen_module      TEXT,
  ADD COLUMN IF NOT EXISTS rating             SMALLINT;

-- CHECKs e FKs com nome fixo: reaplicar não duplica.
DO $$
DECLARE
  v_c RECORD;
BEGIN
  FOR v_c IN SELECT * FROM (VALUES
    ('platform_assistant_config', 'platform_assistant_config_features_object',
     'CHECK (jsonb_typeof(features) = ''object'')'),
    ('platform_assistant_messages', 'platform_assistant_messages_actions_array',
     'CHECK (jsonb_typeof(actions) = ''array'')'),
    ('platform_assistant_usage', 'platform_assistant_usage_message_fk',
     'FOREIGN KEY (message_id) REFERENCES public.platform_assistant_messages(id) ON DELETE SET NULL'),
    ('platform_assistant_usage', 'platform_assistant_usage_prompt_version_fk',
     'FOREIGN KEY (prompt_version_id) REFERENCES public.platform_assistant_prompts(id) ON DELETE SET NULL'),
    ('platform_assistant_usage', 'platform_assistant_usage_outcome_check',
     'CHECK (outcome IS NULL OR outcome IN (''answered'', ''not_covered'', ''provider_failed'', ''record_failed''))'),
    -- O motivo só existe em turno "não coberto".
    ('platform_assistant_usage', 'platform_assistant_usage_not_covered_reason_check',
     'CHECK (not_covered_reason IS NULL OR (outcome IS NOT DISTINCT FROM ''not_covered'' AND not_covered_reason IN (''handoff'', ''step_limit'', ''empty'', ''link_guard'')))'),
    ('platform_assistant_usage', 'platform_assistant_usage_retrieval_array',
     'CHECK (retrieval IS NULL OR jsonb_typeof(retrieval) = ''array'')'),
    ('platform_assistant_usage', 'platform_assistant_usage_tool_trace_array',
     'CHECK (tool_trace IS NULL OR jsonb_typeof(tool_trace) = ''array'')'),
    ('platform_assistant_usage', 'platform_assistant_usage_latency_check',
     'CHECK ((latency_ms IS NULL OR latency_ms >= 0) AND (first_text_ms IS NULL OR first_text_ms >= 0))'),
    -- Módulo da tela (E-13): rótulo curto, nunca endereço nem id.
    ('platform_assistant_usage', 'platform_assistant_usage_screen_module_check',
     'CHECK (screen_module IS NULL OR screen_module ~ ''^[a-z][a-z0-9_-]{0,39}$'')'),
    ('platform_assistant_usage', 'platform_assistant_usage_rating_check',
     'CHECK (rating IS NULL OR rating IN (-1, 1))')
  ) AS t(tbl, name, def) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = v_c.name
                      AND conrelid = format('public.%I', v_c.tbl)::regclass) THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I %s', v_c.tbl, v_c.name, v_c.def);
    END IF;
  END LOOP;
END;
$$;

COMMENT ON COLUMN public.platform_assistant_config.features IS
  'SPEC 093 E-19: chaves de recurso do assistente (streaming, ui_v2, markdown, citations, feedback, screen_context, actions). Ausente = desligada.';
COMMENT ON COLUMN public.platform_assistant_messages.actions IS
  'SPEC 093 5.6: acoes ja validadas da resposta ({id, name, args}). Vazia sem a chave actions.';
COMMENT ON COLUMN public.platform_assistant_usage.retrieval IS
  'SPEC 093 5.8: trechos recuperados (ids de documento e trecho, pontuacao, origem, distancia). Nunca texto.';
COMMENT ON COLUMN public.platform_assistant_usage.tool_trace IS
  'SPEC 093 5.8: ferramentas do turno (nome, situacao, duracao). Nunca argumento nem resultado.';
COMMENT ON COLUMN public.platform_assistant_usage.rating IS
  'SPEC 093 5.8: espelho de platform_assistant_feedback.rating, gravado por set_platform_assistant_feedback. Fica depois que a conversa sai.';

-- Os dois SET NULL (mensagem apagada, versão de prompt apagada) e o espelho
-- da nota procuram por estas colunas.
CREATE INDEX IF NOT EXISTS platform_assistant_usage_message_idx
  ON public.platform_assistant_usage (message_id)
  WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS platform_assistant_usage_prompt_version_idx
  ON public.platform_assistant_usage (prompt_version_id)
  WHERE prompt_version_id IS NOT NULL;

-- ------------------------------------------------------------
-- 4) platform_assistant_feedback — a nota de quem perguntou
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_feedback (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID        NOT NULL REFERENCES public.platform_assistant_messages(id) ON DELETE CASCADE,
  thread_id  UUID        NOT NULL,
  account_id UUID        NOT NULL,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating     SMALLINT    NOT NULL CHECK (rating IN (-1, 1)),
  reason     TEXT        CHECK (reason IS NULL OR reason IN
                           ('wrong', 'incomplete', 'not_understood', 'outdated', 'other')),
  -- Comentário JÁ MASCARADO pelo app.
  comment    TEXT        CHECK (comment IS NULL OR char_length(comment) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_assistant_feedback_message_key UNIQUE (message_id),
  -- Motivo e comentário só acompanham a nota negativa (§5.3).
  CONSTRAINT platform_assistant_feedback_detail_check
    CHECK (rating = -1 OR (reason IS NULL AND comment IS NULL)),
  -- A conta sai em cascata pelo fio.
  CONSTRAINT platform_assistant_feedback_thread_fk
    FOREIGN KEY (thread_id, account_id)
    REFERENCES public.platform_assistant_threads (id, account_id) ON DELETE CASCADE
);

COMMENT ON TABLE public.platform_assistant_feedback IS
  'SPEC 093 5.8: nota (-1/1) de quem perguntou, uma por resposta. Sai com a mensagem, o fio, a conta e o usuario. Escrita so por set_platform_assistant_feedback.';

CREATE INDEX IF NOT EXISTS platform_assistant_feedback_thread_idx
  ON public.platform_assistant_feedback (thread_id, account_id);
CREATE INDEX IF NOT EXISTS platform_assistant_feedback_user_idx
  ON public.platform_assistant_feedback (user_id);

DROP TRIGGER IF EXISTS platform_assistant_feedback_updated_at ON public.platform_assistant_feedback;
CREATE TRIGGER platform_assistant_feedback_updated_at
  BEFORE UPDATE ON public.platform_assistant_feedback
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- ------------------------------------------------------------
-- 5) platform_assistant_reviews — a marca do proprietário
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_reviews (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id   UUID        NOT NULL REFERENCES public.platform_assistant_messages(id) ON DELETE CASCADE,
  verdict      TEXT        NOT NULL CHECK (verdict IN ('approved', 'rejected')),
  ideal_answer TEXT        CHECK (ideal_answer IS NULL OR char_length(ideal_answer) BETWEEN 1 AND 8000),
  -- Ator em texto, como platform_audit_log: `console:<email>` | `api:<prefixo>`.
  reviewed_by  TEXT        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_assistant_reviews_message_key UNIQUE (message_id)
);

COMMENT ON TABLE public.platform_assistant_reviews IS
  'SPEC 093 5.8: marca do proprietario em uma resposta (aprovada para exportar ou rejeitada) e a resposta ideal. Sai com a mensagem.';

DROP TRIGGER IF EXISTS platform_assistant_reviews_updated_at ON public.platform_assistant_reviews;
CREATE TRIGGER platform_assistant_reviews_updated_at
  BEFORE UPDATE ON public.platform_assistant_reviews
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- RLS ligada, ZERO policy, nenhum privilégio fora do service_role (115 §9).
DO $$
DECLARE
  v_tbl TEXT;
  v_pol RECORD;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['platform_assistant_feedback', 'platform_assistant_reviews'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    FOR v_pol IN SELECT policyname FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', v_pol.policyname, v_tbl);
    END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', v_tbl);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- 6a) record_platform_assistant_turn — com ações e telemetria opcionais
-- ------------------------------------------------------------
-- Corpo da 117 mais: `actions` na resposta, `message_id` na linha de uso e a
-- telemetria. A chamada de hoje (16 argumentos nomeados) continua válida.
--
-- `p_telemetry` (objeto, chaves opcionais, desconhecida é ignorada):
--   outcome, not_covered_reason, prompt_version_id, retrieval, tool_trace,
--   latency_ms, first_text_ms, streamed, replaced, screen_module
-- Telemetria inválida NÃO derruba o turno: a conversa e o consumo já estão
-- gravados, as colunas dela ficam nulas e o banco registra um WARNING.
DROP FUNCTION IF EXISTS public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer);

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
  p_max_messages      integer DEFAULT 40,
  p_actions           jsonb   DEFAULT NULL,
  p_telemetry         jsonb   DEFAULT NULL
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
  v_usage   uuid;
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

  INSERT INTO platform_assistant_messages (thread_id, account_id, role, content, sources, tool_calls, actions)
  VALUES (v_thread, p_account_id, 'assistant', p_assistant_text,
          COALESCE(p_sources, '[]'::jsonb), COALESCE(p_tool_calls, '[]'::jsonb),
          COALESCE(p_actions, '[]'::jsonb))
  RETURNING id INTO v_msg;

  INSERT INTO platform_assistant_usage (account_id, user_id, thread_id, message_id, provider, model,
                                        prompt_tokens, completion_tokens, total_tokens,
                                        cost_usd, steps)
  VALUES (p_account_id, p_user_id, v_thread, v_msg, p_provider, p_model,
          GREATEST(COALESCE(p_prompt_tokens, 0), 0),
          GREATEST(COALESCE(p_completion_tokens, 0), 0),
          GREATEST(COALESCE(p_total_tokens, 0), 0),
          p_cost_usd,
          GREATEST(COALESCE(p_steps, 1), 0))
  RETURNING id INTO v_usage;

  IF p_telemetry IS NOT NULL AND jsonb_typeof(p_telemetry) = 'object' THEN
    BEGIN
      UPDATE platform_assistant_usage u
         SET outcome            = p_telemetry->>'outcome',
             not_covered_reason = p_telemetry->>'not_covered_reason',
             prompt_version_id  = (p_telemetry->>'prompt_version_id')::uuid,
             -- `null` do JSON vira NULL do SQL.
             retrieval          = NULLIF(p_telemetry->'retrieval', 'null'::jsonb),
             tool_trace         = NULLIF(p_telemetry->'tool_trace', 'null'::jsonb),
             latency_ms         = (p_telemetry->>'latency_ms')::integer,
             first_text_ms      = (p_telemetry->>'first_text_ms')::integer,
             streamed           = (p_telemetry->>'streamed')::boolean,
             replaced           = (p_telemetry->>'replaced')::boolean,
             screen_module      = p_telemetry->>'screen_module'
       WHERE u.id = v_usage;
    EXCEPTION WHEN OTHERS THEN
      -- Só o código: a mensagem de um CHECK traz a linha inteira.
      RAISE WARNING 'record_platform_assistant_turn: telemetry ignored (%)', SQLSTATE;
    END;
  END IF;

  RETURN QUERY SELECT 'ok'::text, v_thread, v_msg;
END;
$$;

ALTER FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) TO service_role;

COMMENT ON FUNCTION public.record_platform_assistant_turn(uuid, uuid, uuid, text, text, text, jsonb, jsonb, text, text, integer, integer, integer, numeric, integer, integer, jsonb, jsonb) IS
  'SPEC 091 F3 + 093 F1: grava um turno do assistente (fio do dono, pergunta e resposta mascaradas, acoes, linha de uso com telemetria opcional) numa transacao. So service_role.';

-- ------------------------------------------------------------
-- 6b) set_platform_assistant_feedback
-- ------------------------------------------------------------
-- p_rating  1 (positiva), -1 (negativa) ou NULL (retira a nota)
-- p_reason / p_comment  só com -1; com outra nota são ignorados. O
--                       comentário chega JÁ MASCARADO.
-- outcome:
--   ok                 gravada, trocada ou retirada (retirar o que não
--                      existe também é ok); `rating` = a que vale agora
--   message_not_found  a mensagem não existe, não é do assistente, ou o fio
--                      é de outra conta/usuário (o app responde 404 sem
--                      dizer qual)
CREATE OR REPLACE FUNCTION public.set_platform_assistant_feedback(
  p_account_id uuid,
  p_user_id    uuid,
  p_message_id uuid,
  p_rating     integer,
  p_reason     text DEFAULT NULL,
  p_comment    text DEFAULT NULL
)
RETURNS TABLE (outcome text, rating smallint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread  uuid;
  v_found   uuid;
  v_reason  text;
  v_comment text;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'set_platform_assistant_feedback: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_user_id IS NULL OR p_message_id IS NULL THEN
    RAISE EXCEPTION 'set_platform_assistant_feedback: account, user and message are required' USING ERRCODE = '22023';
  END IF;
  IF p_rating IS NOT NULL AND p_rating NOT IN (-1, 1) THEN
    RAISE EXCEPTION 'set_platform_assistant_feedback: rating must be -1, 1 or null' USING ERRCODE = '22023';
  END IF;

  -- O lock do FIO (mesma ordem de lock do turno, da escalada e da purga)
  -- serializa dois cliques: a nota e o espelho dela nunca divergem.
  SELECT t.id INTO v_thread
    FROM platform_assistant_threads t
   WHERE t.account_id = p_account_id
     AND t.user_id = p_user_id
     AND t.id = (SELECT m.thread_id FROM platform_assistant_messages m
                  WHERE m.id = p_message_id AND m.role = 'assistant')
   FOR UPDATE;
  IF v_thread IS NOT NULL THEN
    -- Relê depois do lock: o fio pode ter saído enquanto esperava.
    SELECT m.id INTO v_found
      FROM platform_assistant_messages m
     WHERE m.id = p_message_id AND m.thread_id = v_thread AND m.role = 'assistant';
  END IF;
  IF v_found IS NULL THEN
    RETURN QUERY SELECT 'message_not_found'::text, NULL::smallint;
    RETURN;
  END IF;

  IF p_rating IS NULL THEN
    DELETE FROM platform_assistant_feedback f WHERE f.message_id = v_found;
  ELSE
    IF p_rating = -1 THEN
      v_reason  := NULLIF(btrim(COALESCE(p_reason, '')), '');
      v_comment := NULLIF(btrim(COALESCE(p_comment, '')), '');
    END IF;
    INSERT INTO platform_assistant_feedback AS f
           (message_id, thread_id, account_id, user_id, rating, reason, comment)
    VALUES (v_found, v_thread, p_account_id, p_user_id, p_rating::smallint, v_reason, v_comment)
    ON CONFLICT ON CONSTRAINT platform_assistant_feedback_message_key
    DO UPDATE SET rating = EXCLUDED.rating,
                  reason = EXCLUDED.reason,
                  comment = EXCLUDED.comment;
  END IF;

  UPDATE platform_assistant_usage u
     SET rating = p_rating::smallint
   WHERE u.message_id = v_found;

  RETURN QUERY SELECT 'ok'::text, p_rating::smallint;
END;
$$;

ALTER FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) TO service_role;

COMMENT ON FUNCTION public.set_platform_assistant_feedback(uuid, uuid, uuid, integer, text, text) IS
  'SPEC 093 5.8: grava, troca ou retira (rating null) a nota do dono do fio numa resposta do assistente e espelha em platform_assistant_usage.rating. So service_role.';

-- ------------------------------------------------------------
-- 7) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
  v_fn  TEXT;
  v_n   INTEGER;
  v_bad TEXT;
BEGIN
  -- 7.1 Tabelas novas: RLS ligada, zero policy, nada para anon/authenticated.
  FOREACH v_tbl IN ARRAY ARRAY['platform_assistant_feedback', 'platform_assistant_reviews'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname = v_tbl AND c.relrowsecurity) THEN
      RAISE EXCEPTION '128: % sem RLS ligada.', v_tbl USING ERRCODE = '55006';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl;
    IF v_n > 0 THEN
      RAISE EXCEPTION '128: % tem % policy(ies).', v_tbl, v_n USING ERRCODE = '55006';
    END IF;
    IF has_any_column_privilege('anon', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('anon', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER')
       OR has_any_column_privilege('authenticated', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION '128: anon ou authenticated tem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
    IF NOT (has_table_privilege('service_role', 'public.' || v_tbl, 'SELECT')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'INSERT')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'UPDATE')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'DELETE')) THEN
      RAISE EXCEPTION '128: service_role sem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- As colunas novas não abriram nada nas tabelas da 115.
  FOREACH v_tbl IN ARRAY ARRAY['platform_assistant_config', 'platform_assistant_messages', 'platform_assistant_usage'] LOOP
    IF has_any_column_privilege('anon', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_any_column_privilege('authenticated', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
      RAISE EXCEPTION '128: anon ou authenticated tem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- 7.2 Funções: só service_role, DEFINER com search_path fixo, e UMA só
  -- record_platform_assistant_turn (duas = chamada antiga ambígua).
  FOREACH v_fn IN ARRAY ARRAY[
    'public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer,jsonb,jsonb)',
    'public.set_platform_assistant_feedback(uuid,uuid,uuid,integer,text,text)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '128: privilegios de % errados.', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef
                     AND pg_get_userbyid(proowner) = 'postgres'
                     AND 'search_path=public, pg_temp' = ANY (proconfig)) THEN
      RAISE EXCEPTION '128: % sem SECURITY DEFINER, dono postgres ou search_path fixo.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'record_platform_assistant_turn';
  IF v_n <> 1 THEN
    RAISE EXCEPTION '128: % versoes de record_platform_assistant_turn (esperado 1).', v_n USING ERRCODE = '55006';
  END IF;

  -- 7.3 FKs: exatamente as previstas (c = CASCADE, n = SET NULL).
  SELECT string_agg(format('%s=%s', c.conname, c.confdeltype), ', ' ORDER BY c.conname COLLATE "C")
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.conrelid IN ('public.platform_assistant_feedback'::regclass,
                        'public.platform_assistant_reviews'::regclass);
  IF v_bad IS DISTINCT FROM 'platform_assistant_feedback_message_id_fkey=c, platform_assistant_feedback_thread_fk=c, platform_assistant_feedback_user_id_fkey=c, platform_assistant_reviews_message_id_fkey=c' THEN
    RAISE EXCEPTION '128: FKs de feedback/reviews inesperadas: %', v_bad USING ERRCODE = '55006';
  END IF;
  SELECT string_agg(format('%s=%s', c.conname, c.confdeltype), ', ' ORDER BY c.conname COLLATE "C")
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.conrelid = 'public.platform_assistant_usage'::regclass
     AND c.conname IN ('platform_assistant_usage_message_fk', 'platform_assistant_usage_prompt_version_fk');
  IF v_bad IS DISTINCT FROM 'platform_assistant_usage_message_fk=n, platform_assistant_usage_prompt_version_fk=n' THEN
    RAISE EXCEPTION '128: FKs novas de usage inesperadas: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 7.4 A cascata do usuário/conta continua terminando no assistente
  -- (incidente da 088): só as tabelas do próprio assistente referenciam
  -- threads/messages, e nada referencia feedback nem reviews.
  SELECT string_agg(c.conrelid::regclass::text, ', ')
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.confrelid IN ('public.platform_assistant_threads'::regclass,
                         'public.platform_assistant_messages'::regclass)
     AND c.conrelid NOT IN ('public.platform_assistant_messages'::regclass,
                            'public.platform_assistant_usage'::regclass,
                            'public.platform_assistant_escalations'::regclass,
                            'public.platform_assistant_feedback'::regclass,
                            'public.platform_assistant_reviews'::regclass);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '128: tabela fora do assistente referencia threads/messages: %', v_bad USING ERRCODE = '55006';
  END IF;
  SELECT string_agg(c.conrelid::regclass::text, ', ')
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.confrelid IN ('public.platform_assistant_feedback'::regclass,
                         'public.platform_assistant_reviews'::regclass);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '128: algo referencia feedback/reviews: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 7.5 Nada nasce ligado.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public'
                AND ((table_name = 'platform_assistant_config' AND column_name = 'features'
                      AND column_default IS DISTINCT FROM '''{}''::jsonb')
                  OR (table_name = 'platform_assistant_messages' AND column_name = 'actions'
                      AND column_default IS DISTINCT FROM '''[]''::jsonb'))) THEN
    RAISE EXCEPTION '128: padrao de features/actions inesperado.' USING ERRCODE = '55006';
  END IF;
END;
$$;
