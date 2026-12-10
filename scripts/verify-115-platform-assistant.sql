-- verify-115-platform-assistant.sql — conferência da F1 da SPEC 091. NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/115_platform_assistant.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (documentos, fatias, config, usuário sintético,
-- conversas, contadores e a troca de papel). O relatório vem na mensagem do
-- erro, que começa com `F1_115_TESTE_REVERTIDO`; cada linha começa com `ok`
-- ou `FALHA`, e a última diz quantas falharam. Depois de rodar, confira que
--   select count(*) from platform_kb_documents where title like 'zz-115-%'
--   union all select count(*) from auth.users where email like 'zz-verify-115-%'
-- dá 0 e 0.
--
-- Usa um owner/admin qualquer de uma conta não bloqueada (conta A) e cria um
-- usuário SINTÉTICO (o trigger de cadastro dá a ele uma conta própria, S).
--
-- Cobre:
--   1. as 8 tabelas: RLS ligada, zero policy, anon/authenticated/PUBLIC sem
--      privilégio, service_role com;
--   2. anon e authenticated sem EXECUTE nas duas RPCs e sem SELECT nas
--      tabelas (tentativa real, papel trocado);
--   3. match_platform_kb_hybrid: público `all` × plano, documento desligado e
--      pending fora, fts_pt, limiar, modelo (`openai/`), RRF;
--   4. claim_platform_assistant_message: not_configured, forbidden,
--      feature_off, quota mensal (ok → quota_exceeded), orçamento diário,
--      quota ausente = 0 (falha fechada), teto diário por usuário (só o dia
--      corrente conta), conta bloqueada;
--   5. cascata (R4), na ordem canônica de exclusão (SPEC 073 §4, 088): primeiro
--      a conta S (leva as conversas dela, usage fica com account_id NULL, e
--      não muda nada na conta A), depois o login sintético, que já não é dono
--      de conta (accounts.owner_user_id é RESTRICT e há uma conta por dono):
--      apagá-lo apaga SÓ as conversas dele (threads → messages) e não muda a
--      contagem de NENHUMA outra tabela da conta A; usage fica com
--      user_id/thread_id NULL.
--
-- Independe do conteúdo do banco: a conta A precisa ter linha em
-- account_plans (escolhida assim); a seção 3 desliga, só dentro do teste, os
-- documentos reais da base; a 4g tira `assistant_messages_month` também do
-- plano da conta A, não só do override.
--
-- Concorrência: as contagens da 5 rodam em READ COMMITTED no banco vivo. Se
-- 5b/5f acusarem diferença numa tabela de tráfego (mensagens, contatos) da
-- conta A, rode de novo antes de concluir que é cascata.

DO $$
DECLARE
  v_u      UUID;    -- owner/admin da conta A
  v_a      UUID;
  v_syn    UUID;    -- usuário sintético
  v_s      UUID;    -- conta do sintético (criada pelo trigger de cadastro)
  v_t1     UUID;    -- conversa do sintético na conta A
  v_t2     UUID;    -- conversa do sintético na conta S
  v_d_all  UUID;
  v_d_plan UUID;
  v_d_off  UUID;
  v_d_pend UUID;
  v_e1     TEXT;
  v_e2     TEXT;
  v_n      BIGINT;
  v_m      BIGINT;
  v_src    TEXT;
  v_score  DOUBLE PRECISION;
  v_dist   REAL;
  v_out    TEXT;
  v_used   INTEGER;
  v_lim    INTEGER;
  v_plan   TEXT;
  v_tbl    TEXT;
  v_fn     TEXT;
  v_msg    TEXT;
  v_diff   TEXT;
  v_r      TEXT := '';
  v_fail   INT;
  v_tables TEXT[] := ARRAY[
    'platform_assistant_config', 'platform_assistant_prompts',
    'platform_kb_documents', 'platform_kb_chunks', 'platform_assistant_tools',
    'platform_assistant_threads', 'platform_assistant_messages',
    'platform_assistant_usage'
  ];
BEGIN
  -- ---------- Dados ----------
  SELECT p.user_id, p.account_id INTO v_u, v_a
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
   WHERE p.blocked_at IS NULL
     AND a.blocked_at IS NULL
     AND p.account_role IN ('owner', 'admin')
     AND EXISTS (SELECT 1 FROM account_plans ap WHERE ap.account_id = a.id)
   ORDER BY p.user_id LIMIT 1;
  IF v_u IS NULL THEN
    RAISE EXCEPTION 'F1_115_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada e com account_plans';
  END IF;

  -- ---------- 1) estrutura e privilégios ----------
  FOREACH v_tbl IN ARRAY v_tables LOOP
    v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                     WHERE n.nspname = 'public' AND c.relname = v_tbl AND c.relrowsecurity)
                        AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl)
                        AND NOT has_any_column_privilege('anon', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
                        AND NOT has_table_privilege('anon', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER')
                        AND NOT has_any_column_privilege('authenticated', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
                        AND NOT has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER')
                        AND has_table_privilege('service_role', 'public.' || v_tbl, 'SELECT')
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1a. %s: RLS ligada, 0 policy, anon/authenticated sem privilegio, service_role com', v_tbl) || E'\n';
  END LOOP;

  FOREACH v_fn IN ARRAY ARRAY[
    'public.match_platform_kb_hybrid(text,text,text,integer,real,text)',
    'public.claim_platform_assistant_message(uuid,uuid,integer)'
  ] LOOP
    v_r := v_r || CASE WHEN NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('public', v_fn, 'EXECUTE')
                        AND has_function_privilege('service_role', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1b. %s: EXECUTE so service_role', v_fn) || E'\n';
  END LOOP;
  v_r := v_r || CASE WHEN NOT (SELECT prosecdef FROM pg_proc
                                WHERE oid = 'public.match_platform_kb_hybrid(text,text,text,integer,real,text)'::regprocedure)
                      AND (SELECT prosecdef FROM pg_proc
                            WHERE oid = 'public.claim_platform_assistant_message(uuid,uuid,integer)'::regprocedure)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1c. match_platform_kb_hybrid INVOKER; claim_platform_assistant_message DEFINER' || E'\n';

  -- ---------- 2) anon e authenticated barrados de verdade ----------
  FOREACH v_out IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_out);
      PERFORM * FROM match_platform_kb_hybrid('preço', NULL, NULL, 5, 0.5, NULL);
      RESET ROLE;
      v_r := v_r || format('FALHA 2a. %s executou match_platform_kb_hybrid', v_out) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2a. %s barrado em match_platform_kb_hybrid', v_out) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_out);
      PERFORM * FROM claim_platform_assistant_message(v_a, v_u);
      RESET ROLE;
      v_r := v_r || format('FALHA 2b. %s executou claim_platform_assistant_message', v_out) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2b. %s barrado em claim_platform_assistant_message', v_out) || E'\n';
    END;
    FOREACH v_tbl IN ARRAY v_tables LOOP
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', v_out);
        EXECUTE format('SELECT count(*) FROM public.%I', v_tbl) INTO v_n;
        RESET ROLE;
        v_r := v_r || format('FALHA 2c. %s leu %s', v_out, v_tbl) || E'\n';
      EXCEPTION WHEN insufficient_privilege THEN
        RESET ROLE;
        v_r := v_r || format('ok    2c. %s sem SELECT em %s', v_out, v_tbl) || E'\n';
      END;
    END LOOP;
  END LOOP;

  -- ---------- 3) busca híbrida (service_role) ----------
  v_e1 := '[' || array_to_string(ARRAY(SELECT CASE WHEN g = 1 THEN 1 ELSE 0 END FROM generate_series(1, 1536) g), ',') || ']';
  v_e2 := '[' || array_to_string(ARRAY(SELECT CASE WHEN g = 2 THEN 1 ELSE 0 END FROM generate_series(1, 1536) g), ',') || ']';

  -- Base real fora do teste (desfeito no fim): contagens e RRF valem só
  -- para os documentos zz-115.
  UPDATE platform_kb_documents SET is_enabled = FALSE WHERE is_enabled;

  INSERT INTO platform_kb_documents (title, content, status, is_enabled, audience)
  VALUES ('zz-115-all', 'x', 'ready', TRUE, ARRAY['all']) RETURNING id INTO v_d_all;
  INSERT INTO platform_kb_documents (title, content, status, is_enabled, audience)
  VALUES ('zz-115-plano', 'x', 'ready', TRUE, ARRAY['zz115plan']) RETURNING id INTO v_d_plan;
  INSERT INTO platform_kb_documents (title, content, status, is_enabled, audience)
  VALUES ('zz-115-desligado', 'x', 'ready', FALSE, ARRAY['all']) RETURNING id INTO v_d_off;
  INSERT INTO platform_kb_documents (title, content, status, is_enabled, audience)
  VALUES ('zz-115-pending', 'x', 'pending', TRUE, ARRAY['all']) RETURNING id INTO v_d_pend;

  INSERT INTO platform_kb_chunks (document_id, chunk_index, content, heading, embedding, embedding_model) VALUES
    (v_d_all,  0, 'O preço do plano básico é R$ 99 por mês.',        'zz-115-all',   v_e1::vector, 'text-embedding-3-small'),
    (v_d_all,  1, 'A troca de produto é aceita em até sete dias.',   'zz-115-all',   v_e2::vector, 'openai/text-embedding-3-small'),
    (v_d_plan, 0, 'O preço do plano empresarial é sob consulta.',    'zz-115-plano', NULL, NULL),
    (v_d_off,  0, 'preço secreto do documento desligado',            'zz-115-off',   v_e1::vector, 'text-embedding-3-small'),
    (v_d_pend, 0, 'preço do documento ainda pending',                'zz-115-pend',  v_e1::vector, 'text-embedding-3-small');

  -- CHECK de audience: 'all' misturado com plano é recusado.
  BEGIN
    INSERT INTO platform_kb_documents (title, content, audience) VALUES ('zz-115-ruim', 'x', ARRAY['all', 'pro']);
    v_r := v_r || 'FALHA 3a. audience {all,pro} foi aceita' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3a. audience {all,pro} recusada (CHECK)' || E'\n';
  END;

  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

  SELECT count(*), max(source) INTO v_n, v_src
    FROM match_platform_kb_hybrid('preços', NULL, NULL, 5, 0.5, NULL);
  v_r := v_r || CASE WHEN v_n = 1 AND v_src = 'lexical' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3b. sem plano: "precos" acha so o documento {all}: %s fatia(s), %s (esperado 1, lexical)', v_n, v_src) || E'\n';

  SELECT count(*) INTO v_n FROM match_platform_kb_hybrid('preços', NULL, NULL, 5, 0.5, 'zz115plan');
  v_r := v_r || CASE WHEN v_n = 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3c. plano zz115plan ve {all} + o documento do plano: %s (esperado 2)', v_n) || E'\n';

  SELECT count(*) INTO v_n FROM match_platform_kb_hybrid('preços', NULL, NULL, 5, 0.5, 'outro-plano');
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3d. outro plano nao ve o documento restrito: %s (esperado 1)', v_n) || E'\n';

  SELECT count(*) INTO v_n FROM match_platform_kb_hybrid('secreto pending', NULL, NULL, 5, 0.5, NULL);
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. documento desligado/pending fora: %s (esperado 0)', v_n) || E'\n';

  SELECT count(*), max(source), min(distance) INTO v_n, v_src, v_dist
    FROM match_platform_kb_hybrid('zzsemcasamento', v_e1, 'text-embedding-3-small', 5, 0.5, NULL);
  v_r := v_r || CASE WHEN v_n = 1 AND v_src = 'semantic' AND v_dist = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3f. limiar 0.5: %s fatia(s), %s, distancia %s (esperado 1, semantic, 0)', v_n, v_src, v_dist) || E'\n';

  SELECT count(*) INTO v_n
    FROM match_platform_kb_hybrid('zzsemcasamento', v_e1, 'openai/text-embedding-3-small', 5, 2, NULL);
  v_r := v_r || CASE WHEN v_n = 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3g. limiar 2 com modelo openai/: %s (esperado 2: prefixo normalizado)', v_n) || E'\n';

  SELECT score, source INTO v_score, v_src
    FROM match_platform_kb_hybrid('preço', v_e1, 'text-embedding-3-small', 5, 0.5, NULL)
   ORDER BY score DESC LIMIT 1;
  v_r := v_r || CASE WHEN v_src = 'both' AND abs(v_score - 2.0 / 61) < 1e-9 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3h. RRF: %s, score %s (esperado both, %s)', v_src, round(v_score::numeric, 6), round((2.0 / 61)::numeric, 6)) || E'\n';

  RESET ROLE;

  -- ---------- 4) claim_platform_assistant_message ----------
  INSERT INTO platform_assistant_config (id, provider, model, api_key, is_active, daily_token_budget)
  VALUES (TRUE, 'openrouter', 'zz-model', NULL, FALSE, 1000000)
  ON CONFLICT (id) DO UPDATE SET api_key = NULL, is_active = FALSE, model = 'zz-model', daily_token_budget = 1000000;
  -- Uso de hoje zerado para o teste (desfeito no fim).
  DELETE FROM platform_assistant_usage;

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'not_configured' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4a. sem chave/desligado: %s (esperado not_configured)', v_out) || E'\n';

  UPDATE platform_assistant_config SET api_key = 'zz-cifrada', is_active = TRUE WHERE id;
  UPDATE account_plans SET limit_overrides = limit_overrides
           || '{"platform_assistant_enabled": false}'::jsonb - 'assistant_messages_month'
   WHERE account_id = v_a;

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, gen_random_uuid());
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'forbidden' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4b. usuario que nao e owner/admin da conta: %s (esperado forbidden)', v_out) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'feature_off' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4c. plano sem platform_assistant_enabled: %s (esperado feature_off)', v_out) || E'\n';

  UPDATE account_plans SET limit_overrides = limit_overrides
           || '{"platform_assistant_enabled": true, "assistant_messages_month": 1}'::jsonb
   WHERE account_id = v_a;
  DELETE FROM account_usage_counters
   WHERE account_id = v_a AND metric LIKE 'assistant_messages:%';

  SET LOCAL ROLE service_role;
  SELECT outcome, used, "limit", plan_code INTO v_out, v_used, v_lim, v_plan
    FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_used = 1 AND v_lim = 1 AND v_plan IS NOT NULL THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4d. primeira mensagem: %s, usado %s de %s, plano %s (esperado ok, 1, 1, codigo)', v_out, v_used, v_lim, v_plan) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome, used INTO v_out, v_used FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'quota_exceeded' AND v_used = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4e. alem da quota: %s, contador %s (esperado quota_exceeded, 1: recusa nao incrementa)', v_out, v_used) || E'\n';

  -- Quota ausente de verdade: nem no override nem no plano da conta A.
  UPDATE account_plans SET limit_overrides = limit_overrides - 'assistant_messages_month'
   WHERE account_id = v_a;
  UPDATE plans SET limits = limits - 'assistant_messages_month'
   WHERE id = (SELECT plan_id FROM account_plans WHERE account_id = v_a);
  UPDATE platform_assistant_config SET daily_token_budget = 10 WHERE id;
  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens)
  VALUES (v_a, 'openrouter', 'zz-model', 10);

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'budget_exhausted' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4f. orcamento diario estourado: %s (esperado budget_exhausted)', v_out) || E'\n';

  UPDATE platform_assistant_config SET daily_token_budget = 1000000 WHERE id;
  SET LOCAL ROLE service_role;
  SELECT outcome, "limit" INTO v_out, v_lim FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'quota_exceeded' AND v_lim = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4g. plano com o recurso e SEM quota mensal: %s, teto %s (esperado quota_exceeded, 0: falha fechada)', v_out, v_lim) || E'\n';

  -- Teto diário por usuário: conta só o uso DELE e só de hoje (São Paulo).
  UPDATE account_plans SET limit_overrides = limit_overrides
           || '{"assistant_messages_month": 1000}'::jsonb
   WHERE account_id = v_a;
  INSERT INTO platform_assistant_usage (account_id, user_id, provider, model, total_tokens, created_at)
  VALUES (v_a, v_u, 'openrouter', 'zz-model', 1, now()),
         (v_a, v_u, 'openrouter', 'zz-model', 1, now()),
         (v_a, v_u, 'openrouter', 'zz-model', 1, now() - interval '2 days');

  SET LOCAL ROLE service_role;
  SELECT outcome, used, "limit" INTO v_out, v_used, v_lim
    FROM claim_platform_assistant_message(v_a, v_u, 2);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'user_daily_limit' AND v_used = 2 AND v_lim = 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4i. usuario com 2 turnos hoje e teto 2: %s, %s de %s (esperado user_daily_limit, 2 de 2)', v_out, v_used, v_lim) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 3);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4j. teto 3 (o turno de 2 dias atras nao conta): %s (esperado ok)', v_out) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 40);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4k. teto padrao do app (40): %s (esperado ok)', v_out) || E'\n';

  UPDATE accounts SET blocked_at = now() WHERE id = v_a;
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u);
  RESET ROLE;
  UPDATE accounts SET blocked_at = NULL WHERE id = v_a;
  v_r := v_r || CASE WHEN v_out = 'account_blocked' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4h. conta bloqueada: %s (esperado account_blocked)', v_out) || E'\n';

  -- ---------- 5) cascata (R4) ----------
  v_syn := gen_random_uuid();
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_syn, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-115-' || v_syn || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT a.id INTO v_s FROM accounts a WHERE a.owner_user_id = v_syn;

  INSERT INTO platform_assistant_threads (account_id, user_id) VALUES (v_a, v_syn) RETURNING id INTO v_t1;
  INSERT INTO platform_assistant_messages (thread_id, account_id, role, content) VALUES
    (v_t1, v_a, 'user', 'zz-115 pergunta'), (v_t1, v_a, 'assistant', 'zz-115 resposta');
  INSERT INTO platform_assistant_usage (account_id, user_id, thread_id, provider, model, total_tokens)
  VALUES (v_a, v_syn, v_t1, 'openrouter', 'zz-model', 1);

  -- FK composta: mensagem nunca é de outra conta que não a da conversa.
  BEGIN
    INSERT INTO platform_assistant_messages (thread_id, account_id, role, content)
    VALUES (v_t1, COALESCE(v_s, gen_random_uuid()), 'user', 'zz-115 conta errada');
    v_r := v_r || 'FALHA 5a. mensagem com conta diferente da conversa foi aceita' || E'\n';
  EXCEPTION WHEN foreign_key_violation THEN
    v_r := v_r || 'ok    5a. mensagem com conta diferente da conversa recusada (FK composta)' || E'\n';
  END;

  -- Foto da conta A: linhas por tabela de `public` que tem account_id.
  CREATE TEMP TABLE zz115_before ON COMMIT DROP AS
  SELECT c.table_name::text AS tbl, 0::bigint AS n
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
   WHERE c.table_schema = 'public' AND c.column_name = 'account_id';
  FOR v_tbl IN SELECT tbl FROM zz115_before LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE account_id = $1', v_tbl) INTO v_n USING v_a;
    UPDATE zz115_before SET n = v_n WHERE tbl = v_tbl;
  END LOOP;

  -- Ordem canônica (SPEC 073 §4 etapas 4 e 5; 088): a conta sai ANTES do
  -- login. Nada de transferir S: há uma conta por dono
  -- (idx_accounts_one_per_owner) e o dono da A já tem a dele.
  -- Conta excluída: conversas dela saem, usage fica com account_id NULL.
  IF v_s IS NULL THEN
    v_r := v_r || 'FALHA 5d. o trigger de cadastro nao criou a conta do usuario sintetico' || E'\n';
  ELSE
    INSERT INTO platform_assistant_threads (account_id, user_id) VALUES (v_s, v_u) RETURNING id INTO v_t2;
    INSERT INTO platform_assistant_messages (thread_id, account_id, role, content)
    VALUES (v_t2, v_s, 'user', 'zz-115 conta S');
    INSERT INTO platform_assistant_usage (account_id, thread_id, provider, model, total_tokens)
    VALUES (v_s, v_t2, 'openrouter', 'zz-model-s', 1);
    BEGIN
      DELETE FROM accounts WHERE id = v_s;
      SELECT count(*) INTO v_n FROM platform_assistant_threads WHERE id = v_t2;
      SELECT count(*) INTO v_m FROM platform_assistant_messages WHERE thread_id = v_t2;
      v_r := v_r || CASE WHEN v_n = 0 AND v_m = 0 THEN 'ok   ' ELSE 'FALHA' END
            || format(' 5d. conta excluida leva conversas e mensagens: %s/%s (esperado 0/0)', v_n, v_m) || E'\n';
      SELECT count(*) INTO v_n FROM platform_assistant_usage
       WHERE model = 'zz-model-s' AND account_id IS NULL AND thread_id IS NULL;
      v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
            || format(' 5e. usage da conta excluida ficou com account_id NULL: %s (esperado 1)', v_n) || E'\n';
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      v_r := v_r || 'FALHA 5d. DELETE FROM accounts da conta sintetica falhou: ' || v_msg || E'\n';
    END;

    -- Excluir a conta S não toca a conta A.
    v_diff := NULL;
    FOR v_tbl, v_m IN SELECT tbl, n FROM zz115_before LOOP
      EXECUTE format('SELECT count(*) FROM public.%I WHERE account_id = $1', v_tbl) INTO v_n USING v_a;
      IF v_n <> v_m THEN
        v_diff := COALESCE(v_diff || ', ', '') || format('%s %s→%s', v_tbl, v_m, v_n);
      END IF;
    END LOOP;
    v_r := v_r || CASE WHEN v_diff IS NULL THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5f. excluir a conta S mudou na conta A: %s (esperado nada)', COALESCE(v_diff, 'nada')) || E'\n';
  END IF;

  -- O login sintético já não é dono de conta: apagá-lo só pode levar as
  -- conversas dele na conta A (contra a mesma foto, tirada antes da 5d).
  BEGIN
    DELETE FROM auth.users WHERE id = v_syn;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 5b. DELETE FROM auth.users do usuario sintetico falhou: ' || v_msg || E'\n';
  END;

  v_diff := NULL;
  FOR v_tbl, v_m IN SELECT tbl, n FROM zz115_before LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE account_id = $1', v_tbl) INTO v_n USING v_a;
    IF v_n <> v_m THEN
      v_diff := COALESCE(v_diff || ', ', '') || format('%s %s→%s', v_tbl, v_m, v_n);
    END IF;
  END LOOP;
  v_r := v_r || CASE WHEN v_diff = 'platform_assistant_threads 1→0, platform_assistant_messages 2→0'
                       OR v_diff = 'platform_assistant_messages 2→0, platform_assistant_threads 1→0'
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5b. apagar o usuario mudou na conta A so: %s (esperado so threads 1→0 e messages 2→0)', COALESCE(v_diff, 'nada')) || E'\n';

  SELECT count(*) INTO v_n FROM platform_assistant_usage
   WHERE account_id = v_a AND model = 'zz-model' AND total_tokens = 1 AND user_id IS NULL AND thread_id IS NULL;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5c. usage do usuario apagado ficou com user_id/thread_id NULL: %s (esperado 1)', v_n) || E'\n';

  SELECT count(*) INTO v_n FROM auth.users WHERE id = v_syn;
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5g. login sintetico apagado: %s restante(s) (esperado 0)', v_n) || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'F1_115_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
