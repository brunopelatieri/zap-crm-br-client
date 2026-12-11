-- verify-117-platform-assistant-f3.sql — conferência da F3 da SPEC 091. NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/117_platform_assistant_f3.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (fios, mensagens, uso, escaladas, contadores, usuário
-- sintético e a conta dele). O relatório vem na mensagem do erro, que começa
-- com `F3_117_TESTE_REVERTIDO`; cada linha começa com `ok` ou `FALHA`, e a
-- última diz quantas falharam. Depois de rodar, confira que
--   select count(*) from auth.users where email like 'zz-verify-117-%'
--   union all select count(*) from platform_assistant_escalations where summary like 'zz-117%'
-- dá 0 e 0.
--
-- Usa um owner/admin qualquer de uma conta não bloqueada (conta A) e cria um
-- usuário SINTÉTICO (o trigger de cadastro dá a ele uma conta própria, S).
--
-- Cobre:
--   1. estrutura: escaladas com RLS ligada, 0 policy, sem privilégio para
--      anon/authenticated; coluna `title`; as 4 funções só service_role,
--      DEFINER com search_path fixo;
--   2. anon e authenticated barrados de verdade (papel trocado) nas 4
--      funções e na tabela de escaladas;
--   3. release: devolve 1 do mês pedido, nunca abaixo de 0, não toca outro
--      mês, recusa período inválido;
--   4. record: cria fio do dono, grava 2 mensagens + 1 uso; fio de outro
--      usuário/conta = thread_not_found; teto de mensagens = thread_full;
--      provedor inválido lança e não deixa mensagem pela metade;
--   5. escalate: cria uma, a segunda é idempotente, outro usuário =
--      thread_not_found, fio marcado escalado; resolvida → nova abre;
--   6. a escalada SOBREVIVE: apagar o fio (thread_id NULL), apagar o usuário
--      (user_id NULL); excluir a conta leva a escalada dela;
--   7. purge: fio velho sai (com as mensagens), fio novo fica; escalada
--      resolvida velha sai, aberta velha fica; uso de 14 meses sai, de 1
--      mês fica.
--
-- Ordem canônica de exclusão (SPEC 073 §4, 088, lição do verify-115): a conta
-- S sai ANTES do login sintético; nada de transferir conta (há uma conta por
-- dono, `idx_accounts_one_per_owner`).

DO $$
DECLARE
  v_u      UUID;    -- owner/admin da conta A
  v_a      UUID;
  v_syn    UUID;    -- usuário sintético
  v_s      UUID;    -- conta do sintético (criada pelo trigger de cadastro)
  v_t1     UUID;
  v_t2     UUID;
  v_t3     UUID;
  v_told   UUID;
  v_tnew   UUID;
  v_ts     UUID;
  v_msg_id UUID;
  v_e1     UUID;
  v_e2     UUID;
  v_e3     UUID;
  v_es     UUID;
  v_eold   UUID;
  v_eopen  UUID;
  v_uold   UUID;
  v_unew   UUID;
  v_n      BIGINT;
  v_m      BIGINT;
  v_int    INTEGER;
  v_out    TEXT;
  v_bool   BOOLEAN;
  v_period TEXT;
  v_fn     TEXT;
  v_role   TEXT;
  v_msg    TEXT;
  v_r      TEXT := '';
  v_fail   INT;
  v_fns    TEXT[] := ARRAY[
    'public.release_platform_assistant_message(uuid,text)',
    'public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer)',
    'public.escalate_platform_assistant_thread(uuid,uuid,uuid,text,text,text)',
    'public.purge_platform_assistant(integer,integer,integer)'
  ];
BEGIN
  -- ---------- Dados ----------
  SELECT p.user_id, p.account_id INTO v_u, v_a
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
   WHERE p.blocked_at IS NULL
     AND a.blocked_at IS NULL
     AND p.account_role IN ('owner', 'admin')
   ORDER BY p.user_id LIMIT 1;
  IF v_u IS NULL THEN
    RAISE EXCEPTION 'F3_117_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada';
  END IF;
  v_period := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');

  -- ---------- 1) estrutura e privilégios ----------
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                   WHERE n.nspname = 'public' AND c.relname = 'platform_assistant_escalations' AND c.relrowsecurity)
                      AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_assistant_escalations')
                      AND NOT has_any_column_privilege('anon', 'public.platform_assistant_escalations', 'SELECT, INSERT, UPDATE, REFERENCES')
                      AND NOT has_table_privilege('anon', 'public.platform_assistant_escalations', 'DELETE, TRUNCATE, TRIGGER')
                      AND NOT has_any_column_privilege('authenticated', 'public.platform_assistant_escalations', 'SELECT, INSERT, UPDATE, REFERENCES')
                      AND NOT has_table_privilege('authenticated', 'public.platform_assistant_escalations', 'DELETE, TRUNCATE, TRIGGER')
                      AND has_table_privilege('service_role', 'public.platform_assistant_escalations', 'SELECT')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. platform_assistant_escalations: RLS ligada, 0 policy, anon/authenticated sem privilegio, service_role com' || E'\n';

  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns
                                   WHERE table_schema = 'public' AND table_name = 'platform_assistant_threads'
                                     AND column_name = 'title')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1b. platform_assistant_threads.title existe' || E'\n';

  FOREACH v_fn IN ARRAY v_fns LOOP
    v_r := v_r || CASE WHEN NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('public', v_fn, 'EXECUTE')
                        AND has_function_privilege('service_role', v_fn, 'EXECUTE')
                        AND EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef
                                      AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%'))
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1c. %s: EXECUTE so service_role, DEFINER, search_path fixo', v_fn) || E'\n';
  END LOOP;

  -- ---------- 2) anon e authenticated barrados de verdade ----------
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM release_platform_assistant_message(v_a, v_period);
      RESET ROLE;
      v_r := v_r || format('FALHA 2a. %s executou release_platform_assistant_message', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2a. %s barrado em release_platform_assistant_message', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM record_platform_assistant_turn(v_a, v_u, NULL, 't', 'u', 'a', '[]', '[]',
                                                    'openrouter', 'zz-model', 0, 0, 0, NULL, 1, 40);
      RESET ROLE;
      v_r := v_r || format('FALHA 2b. %s executou record_platform_assistant_turn', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2b. %s barrado em record_platform_assistant_turn', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM escalate_platform_assistant_thread(v_a, v_u, gen_random_uuid(), 's', 'user', 'pt-BR');
      RESET ROLE;
      v_r := v_r || format('FALHA 2c. %s executou escalate_platform_assistant_thread', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2c. %s barrado em escalate_platform_assistant_thread', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM purge_platform_assistant(90, 13, 1);
      RESET ROLE;
      v_r := v_r || format('FALHA 2d. %s executou purge_platform_assistant', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2d. %s barrado em purge_platform_assistant', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      SELECT count(*) INTO v_n FROM platform_assistant_escalations;
      RESET ROLE;
      v_r := v_r || format('FALHA 2e. %s leu platform_assistant_escalations', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    2e. %s sem SELECT em platform_assistant_escalations', v_role) || E'\n';
    END;
  END LOOP;

  -- ---------- 3) release ----------
  DELETE FROM account_usage_counters
   WHERE account_id = v_a AND metric IN ('assistant_messages:' || v_period, 'assistant_messages:1999-01');
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  VALUES (v_a, 'assistant_messages:' || v_period, 2, now()),
         (v_a, 'assistant_messages:1999-01', 5, now());

  SET LOCAL ROLE service_role;
  v_int := release_platform_assistant_message(v_a, v_period);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_int = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3a. release devolve 1 do mes corrente: %s (esperado 1)', v_int) || E'\n';

  SET LOCAL ROLE service_role;
  PERFORM release_platform_assistant_message(v_a, v_period);
  v_int := release_platform_assistant_message(v_a, v_period);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_int = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3b. release nunca abaixo de zero: %s (esperado 0)', v_int) || E'\n';

  SELECT value INTO v_int FROM account_usage_counters
   WHERE account_id = v_a AND metric = 'assistant_messages:1999-01';
  v_r := v_r || CASE WHEN v_int = 5 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3c. outro mes intocado: %s (esperado 5)', v_int) || E'\n';

  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM release_platform_assistant_message(v_a, '2026-13');
    RESET ROLE;
    v_r := v_r || 'FALHA 3d. periodo invalido aceito' || E'\n';
  EXCEPTION WHEN invalid_parameter_value THEN
    RESET ROLE;
    v_r := v_r || 'ok    3d. periodo invalido recusado (22023)' || E'\n';
  END;

  SET LOCAL ROLE service_role;
  v_int := release_platform_assistant_message(gen_random_uuid(), v_period);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_int = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. conta sem contador: %s (esperado 0, sem erro)', v_int) || E'\n';

  -- ---------- 4) record ----------
  SET LOCAL ROLE service_role;
  SELECT outcome, thread_id, message_id INTO v_out, v_t1, v_msg_id
    FROM record_platform_assistant_turn(v_a, v_u, NULL, 'zz-117 titulo', 'zz-117 pergunta [telefone]',
                                        'zz-117 resposta', '[{"title":"Guia"}]', '[{"name":"get_channels_status","status":"ok"}]',
                                        'openrouter', 'zz-model-117', 10, 5, 15, 0.0001, 2, 40);
  RESET ROLE;
  SELECT count(*) INTO v_n FROM platform_assistant_messages WHERE thread_id = v_t1;
  SELECT count(*) INTO v_m FROM platform_assistant_usage
   WHERE thread_id = v_t1 AND model = 'zz-model-117' AND total_tokens = 15 AND steps = 2 AND user_id = v_u;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_t1 IS NOT NULL AND v_msg_id IS NOT NULL AND v_n = 2 AND v_m = 1
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads
                                   WHERE id = v_t1 AND account_id = v_a AND user_id = v_u
                                     AND title = 'zz-117 titulo' AND last_message_at IS NOT NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4a. fio novo: %s, %s mensagem(ns), %s uso (esperado ok, 2, 1, titulo gravado)', v_out, v_n, v_m) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome, thread_id INTO v_out, v_t2
    FROM record_platform_assistant_turn(v_a, v_u, v_t1, 'ignorado', 'zz-117 p2', 'zz-117 r2', NULL, NULL,
                                        'openrouter', 'zz-model-117', 1, 1, 2, NULL, 1, 40);
  RESET ROLE;
  SELECT count(*) INTO v_n FROM platform_assistant_messages WHERE thread_id = v_t1;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_t2 = v_t1 AND v_n = 4
                      AND (SELECT title FROM platform_assistant_threads WHERE id = v_t1) = 'zz-117 titulo'
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4b. mesmo fio: %s, %s mensagens, titulo preservado (esperado ok, 4)', v_out, v_n) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out
    FROM record_platform_assistant_turn(v_a, gen_random_uuid(), v_t1, NULL, 'x', 'y', NULL, NULL,
                                        'openrouter', 'zz-model-117', 0, 0, 0, NULL, 1, 40);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'thread_not_found' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4c. fio de outro usuario: %s (esperado thread_not_found)', v_out) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out
    FROM record_platform_assistant_turn(gen_random_uuid(), v_u, v_t1, NULL, 'x', 'y', NULL, NULL,
                                        'openrouter', 'zz-model-117', 0, 0, 0, NULL, 1, 40);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'thread_not_found' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4d. fio de outra conta: %s (esperado thread_not_found)', v_out) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out
    FROM record_platform_assistant_turn(v_a, v_u, v_t1, NULL, 'x', 'y', NULL, NULL,
                                        'openrouter', 'zz-model-117', 0, 0, 0, NULL, 1, 5);
  RESET ROLE;
  SELECT count(*) INTO v_n FROM platform_assistant_messages WHERE thread_id = v_t1;
  v_r := v_r || CASE WHEN v_out = 'thread_full' AND v_n = 4 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4e. fio com 4 mensagens e teto 5: %s, %s mensagens (esperado thread_full, 4)', v_out, v_n) || E'\n';

  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM record_platform_assistant_turn(v_a, v_u, v_t1, NULL, 'zz-117 atomico', 'y', NULL, NULL,
                                                  'provedor-invalido', 'zz-model-117', 0, 0, 0, NULL, 1, 40);
    RESET ROLE;
    v_r := v_r || 'FALHA 4f. provedor invalido aceito' || E'\n';
  EXCEPTION WHEN check_violation THEN
    RESET ROLE;
    v_r := v_r || 'ok    4f. provedor invalido recusado (CHECK)' || E'\n';
  END;
  SELECT count(*) INTO v_n FROM platform_assistant_messages WHERE thread_id = v_t1 AND content = 'zz-117 atomico';
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4g. a falha nao deixou mensagem pela metade: %s (esperado 0)', v_n) || E'\n';

  -- ---------- 5) escalate ----------
  SET LOCAL ROLE service_role;
  SELECT outcome, escalation_id, created INTO v_out, v_e1, v_bool
    FROM escalate_platform_assistant_thread(v_a, v_u, v_t1, 'zz-117 resumo [e-mail]', 'user', 'pt-BR');
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_e1 IS NOT NULL AND v_bool
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads
                                   WHERE id = v_t1 AND status = 'escalated' AND escalated_at IS NOT NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5a. primeira escalada: %s, criada %s, fio escalado (esperado ok, true)', v_out, v_bool) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome, escalation_id, created INTO v_out, v_e2, v_bool
    FROM escalate_platform_assistant_thread(v_a, v_u, v_t1, 'zz-117 outro', 'assistant', 'en');
  RESET ROLE;
  SELECT count(*) INTO v_n FROM platform_assistant_escalations WHERE thread_id = v_t1;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_e2 = v_e1 AND NOT v_bool AND v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5b. segunda escalada do fio aberto: mesma id %s, criada %s, %s linha(s) (esperado true, false, 1)', v_e2 = v_e1, v_bool, v_n) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out
    FROM escalate_platform_assistant_thread(v_a, gen_random_uuid(), v_t1, 'zz-117 intruso', 'user', 'pt-BR');
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'thread_not_found' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5c. escalar fio de outro usuario: %s (esperado thread_not_found)', v_out) || E'\n';

  BEGIN
    INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary)
    VALUES (v_a, v_u, v_t1, 'user', 'zz-117 duplicada');
    v_r := v_r || 'FALHA 5d. segunda escalada ABERTA do mesmo fio aceita' || E'\n';
  EXCEPTION WHEN unique_violation THEN
    v_r := v_r || 'ok    5d. segunda escalada aberta do mesmo fio recusada (indice unico)' || E'\n';
  END;

  UPDATE platform_assistant_escalations SET resolved_at = now() WHERE id = v_e1;
  SET LOCAL ROLE service_role;
  SELECT outcome, escalation_id, created INTO v_out, v_e3, v_bool
    FROM escalate_platform_assistant_thread(v_a, v_u, v_t1, 'zz-117 depois de resolvida', 'user', 'pt-BR');
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_bool AND v_e3 <> v_e1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5e. depois de resolvida, abre outra: criada %s (esperado true)', v_bool) || E'\n';

  -- ---------- 6) a escalada sobrevive ao fio e ao usuário ----------
  DELETE FROM platform_assistant_threads WHERE id = v_t1;
  SELECT count(*) INTO v_n FROM platform_assistant_messages WHERE thread_id = v_t1;
  SELECT count(*) INTO v_m FROM platform_assistant_escalations
   WHERE id IN (v_e1, v_e3) AND thread_id IS NULL AND user_id = v_u AND account_id = v_a;
  v_r := v_r || CASE WHEN v_n = 0 AND v_m = 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6a. apagar o fio: mensagens %s, escaladas preservadas com thread_id NULL %s (esperado 0, 2)', v_n, v_m) || E'\n';
  SELECT count(*) INTO v_n FROM platform_assistant_usage WHERE model = 'zz-model-117' AND thread_id IS NULL;
  v_r := v_r || CASE WHEN v_n = 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6b. uso do fio apagado preservado com thread_id NULL: %s (esperado 2)', v_n) || E'\n';

  v_syn := gen_random_uuid();
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_syn, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-117-' || v_syn || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT a.id INTO v_s FROM accounts a WHERE a.owner_user_id = v_syn;

  -- Fio e escalada do sintético na conta A (sobrevive à exclusão do login).
  INSERT INTO platform_assistant_threads (account_id, user_id) VALUES (v_a, v_syn) RETURNING id INTO v_t3;
  SET LOCAL ROLE service_role;
  SELECT escalation_id INTO v_e2
    FROM escalate_platform_assistant_thread(v_a, v_syn, v_t3, 'zz-117 do sintetico', 'assistant', 'pt-BR');
  RESET ROLE;

  IF v_s IS NULL THEN
    v_r := v_r || 'FALHA 6c. o trigger de cadastro nao criou a conta do usuario sintetico' || E'\n';
  ELSE
    INSERT INTO platform_assistant_threads (account_id, user_id) VALUES (v_s, v_syn) RETURNING id INTO v_ts;
    INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary)
    VALUES (v_s, v_syn, v_ts, 'user', 'zz-117 conta S') RETURNING id INTO v_es;
    BEGIN
      DELETE FROM accounts WHERE id = v_s;
      SELECT count(*) INTO v_n FROM platform_assistant_escalations WHERE id = v_es;
      v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
            || format(' 6c. excluir a conta leva a escalada dela: %s (esperado 0)', v_n) || E'\n';
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      v_r := v_r || 'FALHA 6c. DELETE FROM accounts da conta sintetica falhou: ' || v_msg || E'\n';
    END;
  END IF;

  BEGIN
    DELETE FROM auth.users WHERE id = v_syn;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 6d. DELETE FROM auth.users do usuario sintetico falhou: ' || v_msg || E'\n';
  END;
  SELECT count(*) INTO v_n FROM platform_assistant_escalations
   WHERE id = v_e2 AND user_id IS NULL AND thread_id IS NULL AND account_id = v_a;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6d. apagar o usuario: escalada dele na conta A preservada (user_id e thread_id NULL): %s (esperado 1)', v_n) || E'\n';

  -- ---------- 7) purge ----------
  INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at, created_at)
  VALUES (v_a, v_u, now() - interval '100 days', now() - interval '120 days') RETURNING id INTO v_told;
  INSERT INTO platform_assistant_messages (thread_id, account_id, role, content)
  VALUES (v_told, v_a, 'user', 'zz-117 velha');
  INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at, created_at)
  VALUES (v_a, v_u, now() - interval '1 day', now() - interval '120 days') RETURNING id INTO v_tnew;
  INSERT INTO platform_assistant_escalations (account_id, user_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, 'user', 'zz-117 resolvida velha', now() - interval '200 days', now() - interval '100 days')
  RETURNING id INTO v_eold;
  INSERT INTO platform_assistant_escalations (account_id, user_id, source, summary, created_at)
  VALUES (v_a, v_u, 'user', 'zz-117 aberta velha', now() - interval '200 days')
  RETURNING id INTO v_eopen;
  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens, created_at)
  VALUES (v_a, 'openrouter', 'zz-117-old', 1, now() - interval '14 months') RETURNING id INTO v_uold;
  INSERT INTO platform_assistant_usage (account_id, provider, model, total_tokens, created_at)
  VALUES (v_a, 'openrouter', 'zz-117-new', 1, now() - interval '1 month') RETURNING id INTO v_unew;

  SET LOCAL ROLE service_role;
  PERFORM * FROM purge_platform_assistant(90, 13, 5000);
  RESET ROLE;

  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_told)
                      AND NOT EXISTS (SELECT 1 FROM platform_assistant_messages WHERE thread_id = v_told)
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_tnew)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 7a. purge: fio sem mensagem ha 100 dias sai (com as mensagens); fio com mensagem de ontem fica' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_eold)
                      AND NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = v_eopen)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 7b. purge: escalada resolvida ha 100 dias sai; aberta de 200 dias tambem sai (rede de seguranca da 118; antes da 118 ela ficava)' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_usage WHERE id = v_uold)
                      AND EXISTS (SELECT 1 FROM platform_assistant_usage WHERE id = v_unew)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 7c. purge: uso de 14 meses sai; de 1 mes fica' || E'\n';

  -- Limites do argumento: 1 dia vira 30 (o fio de ontem continua).
  SET LOCAL ROLE service_role;
  PERFORM * FROM purge_platform_assistant(1, 13, 5000);
  RESET ROLE;
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_tnew)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 7d. purge com 1 dia respeita o piso de 30 dias' || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'F3_117_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
