-- verify-128-platform-assistant-evolution.sql — conferência da migração 128
-- (SPEC 093 F1, §5.7). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/128_platform_assistant_evolution.sql`. Uma
-- consulta só. Roda os testes DENTRO de um bloco que sempre termina em RAISE
-- EXCEPTION: o Postgres desfaz tudo (fios, mensagens, notas, revisões, uso e
-- a purga). O relatório vem na mensagem do erro, que começa com
-- `SPEC093_128_TESTE_REVERTIDO`; cada linha começa com `ok` ou `FALHA`, e a
-- última diz quantas falhas. Depois de rodar, confira que
--   select count(*) from platform_assistant_messages where content like 'zz-128-%'
-- dá 0.
--
-- Usa um owner/admin qualquer de uma conta não bloqueada (e, se existir,
-- outro usuário e outra conta para o teste de nota alheia; senão usa ids que
-- não existem). Nenhum usuário sintético. A purga roda DENTRO da transação
-- revertida. O teste com telemetria inválida emite um WARNING esperado
-- ("telemetry ignored").
--
-- Cobre:
--   1. tabelas novas com RLS, zero policy e barradas de verdade para anon e
--      authenticated; as funções só para service_role;
--   2. padrões: nada nasce ligado; CHECK de objeto/lista;
--   3. record_platform_assistant_turn: chamada ANTIGA (16 argumentos, com e
--      sem p_max_messages) e chamada nova; telemetria inválida não derruba o
--      turno; dono do fio e teto continuam valendo;
--   4. set_platform_assistant_feedback: grava, troca, retira, espelha; nota
--      de mensagem alheia (outro usuário, outra conta), de mensagem do
--      usuário e inexistente recusadas do mesmo jeito;
--   5. cascatas: apagar o fio leva nota e revisão e deixa a linha de uso (com
--      a nota espelhada); a purga de retenção faz o mesmo.

DO $$
DECLARE
  v_u      UUID;   -- owner/admin da conta A
  v_a      UUID;
  v_u2     UUID;   -- outro usuário (ou um id que não existe)
  v_a2     UUID;   -- outra conta (ou um id que não existe)
  v_role   TEXT;
  v_tbl    TEXT;
  v_fn     TEXT;
  v_n      BIGINT;
  v_n2     BIGINT;
  v_msg    TEXT;
  v_out    TEXT;
  v_rating SMALLINT;
  v_t1     UUID;   -- fio da chamada antiga
  v_m1     UUID;
  v_t2     UUID;   -- fio da chamada nova
  v_m2     UUID;
  v_t3     UUID;
  v_m3     UUID;
  v_t4     UUID;   -- fio ocioso para a purga
  v_m4     UUID;
  v_um     UUID;   -- mensagem do usuário
  v_pv     UUID;   -- versão de prompt
  v_us     RECORD;
  v_fb     RECORD;
  v_doc    UUID := gen_random_uuid();
  v_chunk  UUID := gen_random_uuid();
  v_r      TEXT := '';
  v_fail   INT;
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
    RAISE EXCEPTION 'SPEC093_128_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada';
  END IF;
  SELECT p.user_id INTO v_u2 FROM profiles p WHERE p.user_id <> v_u ORDER BY p.user_id LIMIT 1;
  SELECT a.id INTO v_a2 FROM accounts a WHERE a.id <> v_a ORDER BY a.id LIMIT 1;
  v_u2 := COALESCE(v_u2, gen_random_uuid());
  v_a2 := COALESCE(v_a2, gen_random_uuid());

  -- ---------- 1) estrutura e privilégios ----------
  FOREACH v_tbl IN ARRAY ARRAY['platform_assistant_feedback', 'platform_assistant_reviews'] LOOP
    SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl;
    v_r := v_r || CASE WHEN v_n = 0 AND EXISTS (SELECT 1 FROM pg_class
                                                 WHERE oid = ('public.' || v_tbl)::regclass AND relrowsecurity)
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1a. %s: RLS ligada, %s policy (esperado 0)', v_tbl, v_n) || E'\n';
    FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', v_role);
        EXECUTE format('SELECT count(*) FROM public.%I', v_tbl) INTO v_n;
        RESET ROLE;
        v_r := v_r || format('FALHA 1b. %s leu %s', v_role, v_tbl) || E'\n';
      EXCEPTION WHEN insufficient_privilege THEN
        RESET ROLE;
        v_r := v_r || format('ok    1b. %s barrado em %s', v_role, v_tbl) || E'\n';
      END;
    END LOOP;
  END LOOP;

  FOREACH v_fn IN ARRAY ARRAY[
    'public.record_platform_assistant_turn(uuid,uuid,uuid,text,text,text,jsonb,jsonb,text,text,integer,integer,integer,numeric,integer,integer,jsonb,jsonb)',
    'public.set_platform_assistant_feedback(uuid,uuid,uuid,integer,text,text)'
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
          || format(' 1c. %s: DEFINER, dono postgres, search_path fixo, EXECUTE so service_role', split_part(v_fn, '(', 1)) || E'\n';
  END LOOP;
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, gen_random_uuid(), 1);
      RESET ROLE;
      v_r := v_r || format('FALHA 1d. %s executou set_platform_assistant_feedback', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    1d. %s barrado em set_platform_assistant_feedback', v_role) || E'\n';
    END;
  END LOOP;

  -- ---------- 2) nada nasce ligado; CHECKs ----------
  SELECT count(*) INTO v_n FROM platform_assistant_config WHERE jsonb_typeof(features) <> 'object';
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2a. platform_assistant_config.features e sempre objeto' || E'\n';
  SELECT string_agg(k, ', ') INTO v_msg
    FROM platform_assistant_config c, jsonb_object_keys(c.features) k
   WHERE c.features->k = 'true'::jsonb;
  v_r := v_r || 'ok    2b. (informativo) chaves ligadas agora: ' || COALESCE(v_msg, 'nenhuma') || E'\n';
  BEGIN
    UPDATE platform_assistant_config SET features = '[]'::jsonb;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 2c. features como lista (%s linha(s) tocada(s); sem linha de config nao ha o que testar)', v_n) || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    2c. features como lista recusado (CHECK)' || E'\n';
  END;

  -- ---------- 3) record_platform_assistant_turn ----------
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

  -- 3a: exatamente a chamada do código em produção (16 argumentos nomeados).
  BEGIN
    SET LOCAL ROLE service_role;
    SELECT r.outcome, r.thread_id, r.message_id INTO v_out, v_t1, v_m1
      FROM record_platform_assistant_turn(
        p_account_id => v_a, p_user_id => v_u, p_thread_id => NULL, p_title => 'zz-128',
        p_user_text => 'zz-128-pergunta', p_assistant_text => 'zz-128-resposta',
        p_sources => '[{"title":"Guia"}]'::jsonb, p_tool_calls => '[]'::jsonb,
        p_provider => 'openrouter', p_model => 'zz-128',
        p_prompt_tokens => 10, p_completion_tokens => 5, p_total_tokens => 15,
        p_cost_usd => 0.001, p_steps => 1, p_max_messages => 40) r;
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. chamada antiga falhou: ' || v_msg || E'\n';
  END;
  SELECT * INTO v_us FROM platform_assistant_usage u WHERE u.message_id = v_m1;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_us.total_tokens = 15 AND v_us.outcome IS NULL
                      AND v_us.retrieval IS NULL AND v_us.streamed IS NULL AND v_us.rating IS NULL
                      AND EXISTS (SELECT 1 FROM platform_assistant_messages m
                                   WHERE m.id = v_m1 AND m.actions = '[]'::jsonb
                                     AND m.sources = '[{"title":"Guia"}]'::jsonb)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3a. chamada ANTIGA (16 argumentos): %s, telemetria nula, actions vazia', v_out) || E'\n';

  -- 3b: sem p_max_messages (15 argumentos), no mesmo fio.
  BEGIN
    SET LOCAL ROLE service_role;
    SELECT r.outcome INTO v_out
      FROM record_platform_assistant_turn(
        p_account_id => v_a, p_user_id => v_u, p_thread_id => v_t1, p_title => 'zz-128',
        p_user_text => 'zz-128-pergunta-2', p_assistant_text => 'zz-128-resposta-2',
        p_sources => NULL, p_tool_calls => NULL,
        p_provider => 'openrouter', p_model => 'zz-128',
        p_prompt_tokens => 1, p_completion_tokens => 1, p_total_tokens => 2,
        p_cost_usd => NULL, p_steps => 1) r;
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_out = MESSAGE_TEXT;
    RESET ROLE;
  END;
  v_r := v_r || CASE WHEN v_out = 'ok' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3b. sem p_max_messages: %s', v_out) || E'\n';

  -- 3c: chamada nova, com ações e telemetria.
  INSERT INTO platform_assistant_prompts (system_prompt, note) VALUES ('zz-128', 'zz-128') RETURNING id INTO v_pv;
  BEGIN
    SET LOCAL ROLE service_role;
    SELECT r.outcome, r.thread_id, r.message_id INTO v_out, v_t2, v_m2
      FROM record_platform_assistant_turn(
        p_account_id => v_a, p_user_id => v_u, p_thread_id => NULL, p_title => 'zz-128',
        p_user_text => 'zz-128-pergunta', p_assistant_text => 'zz-128-resposta',
        p_sources => '[]'::jsonb, p_tool_calls => '[]'::jsonb,
        p_provider => 'openrouter', p_model => 'zz-128',
        p_prompt_tokens => 10, p_completion_tokens => 5, p_total_tokens => 15,
        p_cost_usd => 0.001, p_steps => 2, p_max_messages => 40,
        p_actions => '[{"id":"1","name":"open_page","args":{}}]'::jsonb,
        p_telemetry => jsonb_build_object(
          'outcome', 'not_covered', 'not_covered_reason', 'link_guard',
          'prompt_version_id', v_pv,
          'retrieval', jsonb_build_array(jsonb_build_object('document_id', v_doc, 'chunk_id', v_chunk, 'score', 0.03, 'origin', 'both', 'distance', 0.4)),
          'tool_trace', '[{"name":"search_knowledge","status":"ok","duration_ms":120}]'::jsonb,
          'latency_ms', 3200, 'first_text_ms', 900, 'streamed', true, 'replaced', false,
          'screen_module', NULL, 'chave_desconhecida', 'x')) r;
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3c. chamada nova falhou: ' || v_msg || E'\n';
  END;
  SELECT * INTO v_us FROM platform_assistant_usage u WHERE u.message_id = v_m2;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_us.outcome = 'not_covered' AND v_us.not_covered_reason = 'link_guard'
                      AND v_us.prompt_version_id = v_pv AND v_us.latency_ms = 3200 AND v_us.first_text_ms = 900
                      AND v_us.streamed AND NOT v_us.replaced AND v_us.screen_module IS NULL
                      AND v_us.retrieval->0->>'document_id' = v_doc::text
                      AND v_us.tool_trace->0->>'name' = 'search_knowledge'
                      AND EXISTS (SELECT 1 FROM platform_assistant_messages m
                                   WHERE m.id = v_m2 AND jsonb_array_length(m.actions) = 1)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3c. chamada NOVA: %s, acoes e telemetria gravadas', v_out) || E'\n';

  -- 3d: telemetria inválida (motivo sem "nao coberto", número torto).
  BEGIN
    SET LOCAL ROLE service_role;
    SELECT r.outcome, r.message_id INTO v_out, v_m3
      FROM record_platform_assistant_turn(
        p_account_id => v_a, p_user_id => v_u, p_thread_id => v_t2, p_title => NULL,
        p_user_text => 'zz-128-pergunta', p_assistant_text => 'zz-128-resposta',
        p_sources => NULL, p_tool_calls => NULL,
        p_provider => 'openrouter', p_model => 'zz-128',
        p_prompt_tokens => 7, p_completion_tokens => 0, p_total_tokens => 7,
        p_cost_usd => NULL, p_steps => 1, p_max_messages => 40,
        p_actions => NULL,
        p_telemetry => '{"outcome":"answered","not_covered_reason":"empty","latency_ms":"abc"}'::jsonb) r;
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_out = MESSAGE_TEXT;
    RESET ROLE;
  END;
  SELECT * INTO v_us FROM platform_assistant_usage u WHERE u.message_id = v_m3;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_us.total_tokens = 7 AND v_us.outcome IS NULL AND v_us.latency_ms IS NULL
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3d. telemetria invalida nao derruba o turno: %s, consumo gravado, colunas nulas', v_out) || E'\n';

  -- 3e: fio de outro usuário e fio cheio continuam recusados.
  SET LOCAL ROLE service_role;
  SELECT r.outcome INTO v_out
    FROM record_platform_assistant_turn(v_a, v_u2, v_t2, NULL, 'zz-128', 'zz-128', NULL, NULL,
                                        'openrouter', 'zz-128', 0, 0, 0, NULL, 1, 40) r;
  SELECT r.outcome INTO v_msg
    FROM record_platform_assistant_turn(v_a, v_u, v_t2, NULL, 'zz-128', 'zz-128', NULL, NULL,
                                        'openrouter', 'zz-128', 0, 0, 0, NULL, 1, 4) r;
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'thread_not_found' AND v_msg = 'thread_full' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. fio de outro usuario: %s; fio no teto: %s', v_out, v_msg) || E'\n';

  -- ---------- 4) set_platform_assistant_feedback ----------
  SET LOCAL ROLE service_role;
  SELECT f.outcome, f.rating INTO v_out, v_rating
    FROM set_platform_assistant_feedback(v_a, v_u, v_m2, -1, 'incomplete', 'zz-128-comentario') f;
  RESET ROLE;
  SELECT * INTO v_fb FROM platform_assistant_feedback f WHERE f.message_id = v_m2;
  SELECT u.rating INTO v_n FROM platform_assistant_usage u WHERE u.message_id = v_m2;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_rating = -1 AND v_fb.rating = -1 AND v_fb.reason = 'incomplete'
                      AND v_fb.comment = 'zz-128-comentario' AND v_fb.user_id = v_u AND v_fb.account_id = v_a
                      AND v_fb.thread_id = v_t2 AND v_n = -1
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4a. nota negativa: %s, motivo e comentario gravados, espelho na linha de uso = %s', v_out, v_n) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT f.outcome, f.rating INTO v_out, v_rating
    FROM set_platform_assistant_feedback(v_a, v_u, v_m2, 1, 'wrong', 'ignorado') f;
  RESET ROLE;
  SELECT count(*) INTO v_n2 FROM platform_assistant_feedback f WHERE f.message_id = v_m2;
  SELECT * INTO v_fb FROM platform_assistant_feedback f WHERE f.message_id = v_m2;
  SELECT u.rating INTO v_n FROM platform_assistant_usage u WHERE u.message_id = v_m2;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_n2 = 1 AND v_fb.rating = 1 AND v_fb.reason IS NULL
                      AND v_fb.comment IS NULL AND v_n = 1
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4b. trocar para positiva: %s, %s linha (esperado 1), motivo e comentario saem, espelho = %s', v_out, v_n2, v_n) || E'\n';

  -- Alheia: outro usuário na mesma conta, outra conta, mensagem do usuário,
  -- inexistente. Todas com o MESMO resultado, e a nota não muda.
  SELECT m.id INTO v_um FROM platform_assistant_messages m
   WHERE m.thread_id = v_t2 AND m.role = 'user' LIMIT 1;
  SET LOCAL ROLE service_role;
  SELECT string_agg(o, ',') INTO v_msg FROM (
    SELECT (set_platform_assistant_feedback(v_a,  v_u2, v_m2, -1)).outcome AS o
    UNION ALL SELECT (set_platform_assistant_feedback(v_a2, v_u, v_m2, -1)).outcome
    UNION ALL SELECT (set_platform_assistant_feedback(v_a,  v_u, v_um, -1)).outcome
    UNION ALL SELECT (set_platform_assistant_feedback(v_a,  v_u, gen_random_uuid(), -1)).outcome
    UNION ALL SELECT (set_platform_assistant_feedback(v_a,  v_u2, v_m2, NULL)).outcome
  ) x;
  RESET ROLE;
  SELECT f.rating INTO v_n FROM platform_assistant_feedback f WHERE f.message_id = v_m2;
  v_r := v_r || CASE WHEN v_msg = 'message_not_found,message_not_found,message_not_found,message_not_found,message_not_found'
                      AND v_n = 1
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4c. outro usuario, outra conta, mensagem do usuario, inexistente, retirar a alheia: %s (nota segue %s)', v_msg, v_n) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT f.outcome, f.rating INTO v_out, v_rating
    FROM set_platform_assistant_feedback(v_a, v_u, v_m2, NULL) f;
  RESET ROLE;
  SELECT count(*) INTO v_n FROM platform_assistant_feedback f WHERE f.message_id = v_m2;
  SELECT count(*) INTO v_n2 FROM platform_assistant_usage u WHERE u.message_id = v_m2 AND u.rating IS NOT NULL;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_rating IS NULL AND v_n = 0 AND v_n2 = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4d. retirar a nota: %s, %s linha(s) de nota e %s espelho(s) (esperado 0 e 0)', v_out, v_n, v_n2) || E'\n';

  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, v_m2, 5);
    RESET ROLE;
    v_r := v_r || 'FALHA 4e. nota 5 foi aceita' || E'\n';
  EXCEPTION WHEN invalid_parameter_value THEN
    RESET ROLE;
    v_r := v_r || 'ok    4e. nota fora de -1/1 recusada (22023)' || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, v_m2, -1, 'motivo_inventado');
    RESET ROLE;
    v_r := v_r || 'FALHA 4f. motivo fora da lista foi aceito' || E'\n';
  EXCEPTION WHEN check_violation THEN
    RESET ROLE;
    v_r := v_r || 'ok    4f. motivo fora da lista recusado (CHECK)' || E'\n';
  END;

  -- ---------- 5) cascatas ----------
  -- 5a: apagar o fio leva mensagens, nota e revisão; o uso fica com a nota.
  SET LOCAL ROLE service_role;
  PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, v_m2, -1, 'wrong', NULL);
  INSERT INTO platform_assistant_reviews (message_id, verdict, ideal_answer, reviewed_by)
  VALUES (v_m2, 'approved', 'zz-128-ideal', 'console:zz-128');
  SELECT u.id INTO v_doc FROM platform_assistant_usage u WHERE u.message_id = v_m2;
  DELETE FROM platform_assistant_threads WHERE id = v_t2;
  RESET ROLE;
  SELECT (SELECT count(*) FROM platform_assistant_feedback WHERE message_id = v_m2)
       + (SELECT count(*) FROM platform_assistant_reviews WHERE message_id = v_m2)
       + (SELECT count(*) FROM platform_assistant_messages WHERE thread_id = v_t2) INTO v_n;
  SELECT * INTO v_us FROM platform_assistant_usage u WHERE u.id = v_doc;
  v_r := v_r || CASE WHEN v_n = 0 AND v_us.id IS NOT NULL AND v_us.message_id IS NULL
                      AND v_us.thread_id IS NULL AND v_us.rating = -1
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5a. apagar o fio: %s linha(s) de conteudo (esperado 0); a linha de uso fica, sem mensagem nem fio, nota %s', v_n, v_us.rating) || E'\n';

  -- 5b: a purga de retenção leva nota e revisão do fio ocioso.
  SET LOCAL ROLE service_role;
  SELECT r.thread_id, r.message_id INTO v_t4, v_m4
    FROM record_platform_assistant_turn(v_a, v_u, NULL, 'zz-128', 'zz-128-velha', 'zz-128-velha', NULL, NULL,
                                        'openrouter', 'zz-128', 1, 1, 2, NULL, 1, 40) r;
  PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, v_m4, 1);
  INSERT INTO platform_assistant_reviews (message_id, verdict, reviewed_by) VALUES (v_m4, 'rejected', 'console:zz-128');
  -- Mais antigo que qualquer fio real: entra no primeiro lote da purga.
  UPDATE platform_assistant_threads SET last_message_at = now() - interval '20 years' WHERE id = v_t4;
  PERFORM * FROM set_platform_assistant_feedback(v_a, v_u, v_m1, 1);
  PERFORM * FROM purge_platform_assistant(90, 13, 5000);
  RESET ROLE;
  SELECT (SELECT count(*) FROM platform_assistant_threads WHERE id = v_t4)
       + (SELECT count(*) FROM platform_assistant_feedback WHERE message_id = v_m4)
       + (SELECT count(*) FROM platform_assistant_reviews WHERE message_id = v_m4) INTO v_n;
  SELECT count(*) INTO v_n2 FROM platform_assistant_feedback WHERE message_id = v_m1;
  v_r := v_r || CASE WHEN v_n = 0 AND v_n2 = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5b. purga: fio ocioso, nota e revisao sairam (%s, esperado 0); a nota do fio recente ficou (%s, esperado 1)', v_n, v_n2) || E'\n';

  -- 5c: apagar a versão de prompt não apaga o uso.
  INSERT INTO platform_assistant_usage (account_id, user_id, provider, model, prompt_version_id, outcome)
  VALUES (v_a, v_u, 'openrouter', 'zz-128', v_pv, 'provider_failed') RETURNING id INTO v_doc;
  DELETE FROM platform_assistant_prompts WHERE id = v_pv;
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_usage WHERE id = v_doc AND prompt_version_id IS NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 5c. versao de prompt apagada: a linha de uso fica (SET NULL)' || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'SPEC093_128_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
