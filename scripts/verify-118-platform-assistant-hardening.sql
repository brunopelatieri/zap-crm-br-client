-- verify-118-platform-assistant-hardening.sql — conferência das correções da
-- revisão de segurança da SPEC 091 (S-1, S-2, S-7). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/118_platform_assistant_hardening.sql`. Uma
-- consulta só. Roda os testes DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION: o Postgres desfaz tudo (config, uso, fios, escaladas,
-- overrides, a purga e a troca de papel). O relatório vem na mensagem do
-- erro, que começa com `S_118_TESTE_REVERTIDO`; cada linha começa com `ok`
-- ou `FALHA`, e a última diz quantas falharam. Depois de rodar, confira que
--   select count(*) from platform_assistant_escalations where summary like 'zz-118-%'
-- dá 0.
--
-- Usa um owner/admin qualquer de uma conta não bloqueada e com account_plans
-- (conta A) e, se houver, um de OUTRA conta nas mesmas condições (conta B).
-- Nenhum usuário sintético: nada aqui depende de cadastro.
--
-- Cobre:
--   1. as duas funções: assinatura, DEFINER, dono postgres, search_path fixo,
--      EXECUTE só service_role;
--   2. anon e authenticated barrados de verdade (claim, purga e
--      platform_audit_log: SELECT, INSERT, TRUNCATE);
--   3. S-2 teto por conta (15% do orçamento, mínimo 1): abaixo passa, no
--      teto dá account_budget_exhausted sem expor tokens (used 0, limit =
--      quota mensal); uso de ONTEM não
--      conta; uso SEM conta conta só no global (budget_exhausted); outra
--      conta segue passando quando a A estourou o teto dela;
--   4. S-1 purga: escalada aberta há 200 dias sai, há 170 fica; sem fio há
--      100 dias sai, há 10 fica; resolvida há 100 dias sai, há 10 fica (mesmo
--      criada há 150); aberta recente com fio fica;
--   5. S-7: platform_audit_log com RLS e service_role lendo e gravando.

DO $$
DECLARE
  v_u     UUID;   -- owner/admin da conta A
  v_a     UUID;
  v_ub    UUID;   -- owner/admin da conta B (pode não existir)
  v_b     UUID;
  v_t     UUID[] := ARRAY[]::UUID[];
  v_e_open_old     UUID;
  v_e_open_170     UUID;
  v_e_open_new     UUID;
  v_e_orphan_old   UUID;
  v_e_orphan_new   UUID;
  v_e_res_old      UUID;
  v_e_res_new      UUID;
  v_i     INT;
  v_n     BIGINT;
  v_out   TEXT;
  v_used  INTEGER;
  v_lim   INTEGER;
  v_pt    INTEGER;
  v_pe    INTEGER;
  v_pu    INTEGER;
  v_fn    TEXT;
  v_role  TEXT;
  v_msg   TEXT;
  v_r     TEXT := '';
  v_fail  INT;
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
    RAISE EXCEPTION 'S_118_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada e com account_plans';
  END IF;
  SELECT p.user_id, p.account_id INTO v_ub, v_b
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
   WHERE p.blocked_at IS NULL
     AND a.blocked_at IS NULL
     AND p.account_role IN ('owner', 'admin')
     AND p.account_id <> v_a
     AND EXISTS (SELECT 1 FROM account_plans ap WHERE ap.account_id = a.id)
   ORDER BY p.user_id LIMIT 1;

  -- ---------- 1) estrutura e privilégios ----------
  FOREACH v_fn IN ARRAY ARRAY[
    'public.claim_platform_assistant_message(uuid,uuid,integer)',
    'public.purge_platform_assistant(integer,integer,integer)'
  ] LOOP
    v_r := v_r || CASE WHEN NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('public', v_fn, 'EXECUTE')
                        AND has_function_privilege('service_role', v_fn, 'EXECUTE')
                        AND EXISTS (SELECT 1 FROM pg_proc
                                     WHERE oid = v_fn::regprocedure AND prosecdef
                                       AND pg_get_userbyid(proowner) = 'postgres'
                                       AND 'search_path=public, pg_temp' = ANY (proconfig))
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1a. %s: DEFINER, dono postgres, search_path fixo, EXECUTE so service_role', v_fn) || E'\n';
  END LOOP;

  -- ---------- 2) anon e authenticated barrados de verdade ----------
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM claim_platform_assistant_message(v_a, v_u);
      RESET ROLE;
      v_r := v_r || format('FALHA 2a. %s executou claim_platform_assistant_message', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2a. %s barrado em claim_platform_assistant_message', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM purge_platform_assistant(90, 13, 1);
      RESET ROLE;
      v_r := v_r || format('FALHA 2b. %s executou purge_platform_assistant', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2b. %s barrado em purge_platform_assistant', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      SELECT count(*) INTO v_n FROM platform_audit_log;
      RESET ROLE;
      v_r := v_r || format('FALHA 2c. %s leu platform_audit_log', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2c. %s sem SELECT em platform_audit_log', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      INSERT INTO platform_audit_log (actor, action) VALUES ('zz-118', 'zz-118');
      RESET ROLE;
      v_r := v_r || format('FALHA 2d. %s gravou em platform_audit_log', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2d. %s sem INSERT em platform_audit_log', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      TRUNCATE platform_audit_log;
      RESET ROLE;
      v_r := v_r || format('FALHA 2e. %s truncou platform_audit_log', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2e. %s sem TRUNCATE em platform_audit_log', v_role) || E'\n';
    END;
  END LOOP;

  -- ---------- 3) S-2: teto diário por conta ----------
  -- Orçamento 1000 → teto da conta 150. Uso zerado só no teste.
  INSERT INTO platform_assistant_config (id, provider, model, api_key, is_active, daily_token_budget)
  VALUES (TRUE, 'openrouter', 'zz-model', 'zz-cifrada', TRUE, 1000)
  ON CONFLICT (id) DO UPDATE SET api_key = 'zz-cifrada', is_active = TRUE, model = 'zz-model', daily_token_budget = 1000;
  DELETE FROM platform_assistant_usage;
  UPDATE account_plans SET limit_overrides = limit_overrides
           || '{"platform_assistant_enabled": true, "assistant_messages_month": 100000}'::jsonb
   WHERE account_id = v_a OR account_id = v_b;
  DELETE FROM account_usage_counters
   WHERE (account_id = v_a OR account_id = v_b) AND metric LIKE 'assistant_messages:%';

  -- 149 tokens hoje (+ 500 de ontem, que não contam).
  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens, created_at)
  VALUES (v_a, 'openrouter', 'zz-model', 149, now()),
         (v_a, 'openrouter', 'zz-model', 500, now() - interval '2 days');
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3a. conta com 149 de 150 tokens hoje (500 de 2 dias atras nao contam): %s (esperado ok)', v_out) || E'\n';

  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens)
  VALUES (v_a, 'openrouter', 'zz-model', 1);
  SET LOCAL ROLE service_role;
  SELECT outcome, used, "limit" INTO v_out, v_used, v_lim FROM claim_platform_assistant_message(v_a, v_u, 1000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'account_budget_exhausted' AND v_used = 0 AND v_lim = 100000 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3b. conta no teto (150 de 150 tokens): %s, used %s, limit %s (esperado account_budget_exhausted, 0 e a quota mensal 100000: nenhum token exposto)', v_out, v_used, v_lim) || E'\n';

  -- A estourou o teto dela; o global (150 de 1000) não: B segue.
  IF v_b IS NULL THEN
    v_r := v_r || 'ok    3c. PULADO: nao ha segunda conta com owner/admin e account_plans' || E'\n';
  ELSE
    SET LOCAL ROLE service_role;
    SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_b, v_ub, 1000);
    RESET ROLE;
    v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
          || format(' 3c. outra conta com a A no teto: %s (esperado ok)', v_out) || E'\n';
  END IF;

  -- Uso SEM conta (teste do provedor, conta excluída): só o teto global.
  DELETE FROM platform_assistant_usage;
  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens)
  VALUES (NULL, 'openrouter', 'zz-model', 500);
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3d. 500 tokens sem conta nao contam no teto da conta: %s (esperado ok)', v_out) || E'\n';

  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens)
  VALUES (NULL, 'openrouter', 'zz-model', 500);
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'budget_exhausted' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. 1000 tokens sem conta estouram o orcamento global: %s (esperado budget_exhausted)', v_out) || E'\n';

  -- Ordem: o teto por usuário vem antes do da conta.
  DELETE FROM platform_assistant_usage;
  INSERT INTO platform_assistant_usage (account_id, user_id, provider, model, total_tokens)
  VALUES (v_a, v_u, 'openrouter', 'zz-model', 150);
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'user_daily_limit' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3f. usuario no teto diario e conta no teto: %s (esperado user_daily_limit primeiro)', v_out) || E'\n';

  -- Orçamento minúsculo: teto da conta nunca abaixo de 1 token.
  DELETE FROM platform_assistant_usage;
  UPDATE platform_assistant_config SET daily_token_budget = 5 WHERE id;
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3g. orcamento 5 (15%% = 0): conta sem uso passa: %s (esperado ok)', v_out) || E'\n';
  UPDATE platform_assistant_config SET daily_token_budget = 1000 WHERE id;

  -- ---------- 4) S-1: purga com rede de segurança ----------
  FOR v_i IN 1..5 LOOP
    INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at)
    VALUES (v_a, v_u, now()) RETURNING id INTO v_out;
    v_t := v_t || v_out::uuid;
  END LOOP;

  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[1], 'user', 'zz-118-aberta-200d', now() - interval '200 days')
  RETURNING id INTO v_e_open_old;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[2], 'user', 'zz-118-aberta-170d', now() - interval '170 days')
  RETURNING id INTO v_e_open_170;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[3], 'assistant', 'zz-118-aberta-recente', now() - interval '1 day')
  RETURNING id INTO v_e_open_new;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, NULL, 'user', 'zz-118-sem-fio-100d', now() - interval '100 days')
  RETURNING id INTO v_e_orphan_old;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, NULL, 'user', 'zz-118-sem-fio-10d', now() - interval '10 days')
  RETURNING id INTO v_e_orphan_new;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, v_t[4], 'user', 'zz-118-resolvida-100d', now() - interval '120 days', now() - interval '100 days')
  RETURNING id INTO v_e_res_old;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, v_t[5], 'user', 'zz-118-resolvida-10d', now() - interval '150 days', now() - interval '10 days')
  RETURNING id INTO v_e_res_new;

  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN
    SELECT threads, escalations, usage INTO v_pt, v_pe, v_pu FROM purge_platform_assistant(90, 13, 5000);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 4z. purge_platform_assistant como service_role falhou: ' || v_msg || E'\n';
  END;
  RESET ROLE;

  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_open_old) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4a. escalada aberta ha 200 dias saiu' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_open_170) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4b. escalada aberta ha 170 dias ficou (teto 180)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_open_new) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4c. escalada aberta recente com fio ficou' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_orphan_old) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4d. escalada sem fio criada ha 100 dias saiu' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_orphan_new) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4e. escalada sem fio criada ha 10 dias ficou' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_res_old) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4f. escalada resolvida ha 100 dias saiu (regra da 117 mantida)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_e_res_new) THEN 'ok   ' ELSE 'FALHA' END
        || ' 4g. escalada resolvida ha 10 dias (criada ha 150) ficou' || E'\n';
  v_r := v_r || CASE WHEN COALESCE(v_pe, 0) >= 3 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4h. retorno da purga conta as escaladas: %s (esperado >= 3)', v_pe) || E'\n';
  SELECT count(*) INTO v_n FROM platform_assistant_threads WHERE id = ANY (v_t);
  v_r := v_r || CASE WHEN v_n = 5 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4i. fios recentes ficaram: %s (esperado 5)', v_n) || E'\n';

  -- ---------- 5) S-7: platform_audit_log ----------
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                   WHERE n.nspname = 'public' AND c.relname = 'platform_audit_log' AND c.relrowsecurity)
                      AND NOT has_any_column_privilege('anon', 'public.platform_audit_log', 'SELECT, INSERT, UPDATE, REFERENCES')
                      AND NOT has_table_privilege('anon', 'public.platform_audit_log', 'DELETE, TRUNCATE, TRIGGER')
                      AND NOT has_any_column_privilege('authenticated', 'public.platform_audit_log', 'SELECT, INSERT, UPDATE, REFERENCES')
                      AND NOT has_table_privilege('authenticated', 'public.platform_audit_log', 'DELETE, TRUNCATE, TRIGGER')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 5a. platform_audit_log: RLS ligada, anon/authenticated sem nenhum privilegio' || E'\n';
  BEGIN
    SET LOCAL ROLE service_role;
    INSERT INTO platform_audit_log (actor, action) VALUES ('zz-118', 'zz-118.verify');
    SELECT count(*) INTO v_n FROM platform_audit_log WHERE actor = 'zz-118';
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5b. service_role grava e le platform_audit_log: %s (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 5b. service_role nao conseguiu usar platform_audit_log: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'S_118_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
