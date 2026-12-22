-- verify-121-platform-assistant-escalation-retention-race.sql — conferência
-- do CR-1 (purga de escalada aberta) e do CR-3 (Resolver × nova escalada) da
-- revisão de código da SPEC 091. NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/121_platform_assistant_escalation_retention_race.sql`.
-- Uma consulta só. Roda os testes DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION: o Postgres desfaz tudo (fios, escaladas, a purga e a troca
-- de papel). O relatório vem na mensagem do erro, que começa com
-- `CR_121_TESTE_REVERTIDO`; cada linha começa com `ok` ou `FALHA`, e a última
-- diz quantas falhas. Depois de rodar, confira que
--   select count(*) from platform_assistant_escalations where summary like 'zz-121-%'
-- dá 0.
--
-- Usa um owner/admin qualquer de uma conta não bloqueada (conta A). Nenhum
-- usuário sintético. A purga roda DENTRO da transação revertida (apaga linhas
-- reais velhas só dentro dela; hoje o `vn` tem 0 fios e 0 escaladas).
--
-- Cobre:
--   1. as duas funções: assinatura, DEFINER, dono postgres, search_path fixo,
--      EXECUTE só service_role; anon e authenticated barrados de verdade;
--   2. CR-1 (purga). Cenário do achado: fio ocioso há 100 dias com escalada
--      ABERTA criada há 100 dias — antes da 121 as duas saíam no mesmo cron
--      (90 dias); agora o fio e a escalada ficam. Escalada aberta há 200 dias
--      sai e o fio dela sai na rodada SEGUINTE. Escalada resolvida há 10 dias,
--      com o fio ocioso há 100: o fio sai, a escalada fica (antes saía junto,
--      como "sem fio"). Resolvida há 100 dias sai. Aberta sem fio há 100 dias
--      sai, há 10 fica. Fio ocioso sem escalada sai. Regressões da 118
--      (aberta há 170 dias com fio fica, recente fica);
--   3. CR-3 (Resolver). Resolver fecha o fio escalado e é idempotente; o fio
--      ESCALADO DE NOVO depois (nova escalada) não é fechado por um segundo
--      "Resolver" da escalada antiga; escalada sem fio resolve sem fechar nada;
--      fio já `open` não vira `closed`; escalada inexistente = not_found.
--
-- NÃO cobre a corrida em si (duas sessões ao mesmo tempo): numa transação só
-- não dá para intercalar. A garantia é o lock do fio (FOR UPDATE) em
-- `escalate_platform_assistant_thread` e na RPC; o assert 3.2 da migração
-- confere o corpo.

DO $$
DECLARE
  v_u     UUID;   -- owner/admin da conta A
  v_a     UUID;
  v_t     UUID[] := ARRAY[]::UUID[];
  v_i     INT;
  v_id    UUID;
  v_fn    TEXT;
  v_role  TEXT;
  v_n     BIGINT;
  v_msg   TEXT;
  v_out   TEXT;
  v_chg   BOOLEAN;
  v_closed BOOLEAN;
  v_cr    BOOLEAN;
  v_status TEXT;
  v_pt    INTEGER;
  v_pe    INTEGER;
  v_pu    INTEGER;
  -- escaladas do bloco 2
  e_open_idle100   UUID;  -- aberta há 100 dias, fio ocioso há 100 (o cenário do CR-1)
  e_open_200       UUID;  -- aberta há 200 dias, fio ocioso há 200
  e_open_170       UUID;  -- aberta há 170 dias, fio ocioso há 170
  e_open_new       UUID;  -- aberta recente, fio recente
  e_res_new_idle   UUID;  -- resolvida há 10 dias, fio ocioso há 100
  e_res_old        UUID;  -- resolvida há 100 dias, fio ocioso há 100
  e_orphan_old     UUID;  -- aberta sem fio, criada há 100 dias
  e_orphan_new     UUID;  -- aberta sem fio, criada há 10 dias
  e_res_orphan_new UUID;  -- resolvida há 10 dias, sem fio, criada há 100 dias
  th_idle_none     UUID;  -- fio ocioso há 100 dias, sem escalada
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
   ORDER BY p.user_id LIMIT 1;
  IF v_u IS NULL THEN
    RAISE EXCEPTION 'CR_121_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada';
  END IF;

  -- ---------- 1) estrutura e privilégios ----------
  FOREACH v_fn IN ARRAY ARRAY[
    'public.purge_platform_assistant(integer,integer,integer)',
    'public.resolve_platform_assistant_escalation(uuid)'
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

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM purge_platform_assistant(90, 13, 1);
      RESET ROLE;
      v_r := v_r || format('FALHA 1b. %s executou purge_platform_assistant', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    1b. %s barrado em purge_platform_assistant', v_role) || E'\n';
    END;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      PERFORM * FROM resolve_platform_assistant_escalation(gen_random_uuid());
      RESET ROLE;
      v_r := v_r || format('FALHA 1c. %s executou resolve_platform_assistant_escalation', v_role) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      RESET ROLE;
      v_r := v_r || format('ok    1c. %s barrado em resolve_platform_assistant_escalation', v_role) || E'\n';
    END;
  END LOOP;

  -- ---------- 2) CR-1: purga ----------
  -- Fios: 1 aberta-100d, 2 aberta-200d, 3 aberta-170d, 4 aberta-recente,
  -- 5 resolvida-10d (fio ocioso 100), 6 resolvida-100d, 7 resolvida-10d
  -- que ficará SEM fio (apagado pelo usuário), 8 ocioso sem escalada.
  FOR v_i IN 1..8 LOOP
    INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at, status)
    VALUES (v_a, v_u,
            CASE v_i WHEN 1 THEN now() - interval '100 days'
                     WHEN 2 THEN now() - interval '200 days'
                     WHEN 3 THEN now() - interval '170 days'
                     WHEN 4 THEN now() - interval '1 day'
                     ELSE now() - interval '100 days' END,
            CASE v_i WHEN 8 THEN 'open' ELSE 'escalated' END)
    RETURNING id INTO v_id;
    v_t := v_t || v_id;
  END LOOP;
  th_idle_none := v_t[8];

  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[1], 'user', 'zz-121-aberta-100d', now() - interval '100 days')
  RETURNING id INTO e_open_idle100;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[2], 'user', 'zz-121-aberta-200d', now() - interval '200 days')
  RETURNING id INTO e_open_200;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[3], 'user', 'zz-121-aberta-170d', now() - interval '170 days')
  RETURNING id INTO e_open_170;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, v_t[4], 'assistant', 'zz-121-aberta-recente', now() - interval '1 day')
  RETURNING id INTO e_open_new;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, v_t[5], 'user', 'zz-121-resolvida-10d-fio-ocioso', now() - interval '100 days', now() - interval '10 days')
  RETURNING id INTO e_res_new_idle;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, v_t[6], 'user', 'zz-121-resolvida-100d', now() - interval '130 days', now() - interval '100 days')
  RETURNING id INTO e_res_old;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, NULL, 'user', 'zz-121-aberta-sem-fio-100d', now() - interval '100 days')
  RETURNING id INTO e_orphan_old;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at)
  VALUES (v_a, v_u, NULL, 'user', 'zz-121-aberta-sem-fio-10d', now() - interval '10 days')
  RETURNING id INTO e_orphan_new;
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary, created_at, resolved_at)
  VALUES (v_a, v_u, v_t[7], 'user', 'zz-121-resolvida-10d-sem-fio', now() - interval '100 days', now() - interval '10 days')
  RETURNING id INTO e_res_orphan_new;
  -- O usuário apagou a conversa do fio 7: a escalada fica com thread_id NULL
  -- (SET NULL), como no uso real.
  DELETE FROM platform_assistant_threads WHERE id = v_t[7];

  -- 1ª rodada da purga (como o cron: service_role).
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN
    SET LOCAL ROLE service_role;
    SELECT threads, escalations, usage INTO v_pt, v_pe, v_pu FROM purge_platform_assistant(90, 13, 5000);
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2z. purge_platform_assistant como service_role falhou: ' || v_msg || E'\n';
  END;

  -- O cenário do CR-1: a escalada aberta de 100 dias e o fio dela ficam.
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_open_idle100)
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[1])
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2a. escalada ABERTA criada e ociosa ha 100 dias: escalada E fio ficam (antes da 121: os dois saiam com 90)' || E'\n';
  -- Aberta há 200 dias: a escalada sai (180); o fio dela, protegido na
  -- escolha, só sai na rodada seguinte.
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_open_200)
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[2])
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2b. escalada aberta ha 200 dias saiu e o fio dela ficou nesta rodada (sai na seguinte)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_open_170)
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[3])
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2c. escalada aberta ha 170 dias (teto 180) e o fio ficam' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_open_new)
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[4])
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2d. escalada aberta recente e o fio ficam' || E'\n';
  -- Resolvida há 10 dias, fio ocioso há 100: o fio sai, a escalada NÃO sai
  -- junto (antes virava "sem fio" criada há 100 dias e saía com 90).
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_res_new_idle)
                      AND NOT EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[5])
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2e. resolvida ha 10 dias: o fio ocioso saiu e a escalada ficou (resolvida + 90, nao criada + 90)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_res_new_idle AND thread_id IS NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2f. a escalada resolvida ficou sem fio (thread_id NULL, ON DELETE SET NULL)' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_res_old)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2g. escalada resolvida ha 100 dias saiu' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_orphan_old)
                      AND EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_orphan_new)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2h. aberta sem fio: criada ha 100 dias saiu, ha 10 dias ficou (regra da 118 mantida)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_res_orphan_new)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2i. resolvida ha 10 dias sem fio (criada ha 100): ficou (a regra "sem fio" so vale para aberta)' || E'\n';
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = th_idle_none)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2j. fio ocioso ha 100 dias sem escalada saiu (retencao de conteudo mantida)' || E'\n';
  v_r := v_r || CASE WHEN COALESCE(v_pt, -1) >= 2 AND COALESCE(v_pe, -1) >= 2 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2k. retorno da purga: threads %s (>= 2), escalations %s (>= 2)', v_pt, v_pe) || E'\n';

  -- 2ª rodada: o fio da escalada de 200 dias (sem escalada aberta agora) sai.
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM purge_platform_assistant(90, 13, 5000);
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2y. 2a rodada da purga falhou: ' || v_msg || E'\n';
  END;
  v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[2])
                      AND EXISTS (SELECT 1 FROM platform_assistant_threads WHERE id = v_t[1])
                      AND EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_open_idle100)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 2l. 2a rodada: o fio da escalada de 200 dias saiu; o fio e a escalada abertos de 100 dias seguem la' || E'\n';

  -- ---------- 3) CR-3: resolve_platform_assistant_escalation ----------
  -- 3a/3b: resolver fecha o fio escalado; repetir é idempotente.
  INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at, status, escalated_at)
  VALUES (v_a, v_u, now(), 'escalated', now()) RETURNING id INTO v_id;
  v_t := v_t || v_id;                                  -- índice 9
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary)
  VALUES (v_a, v_u, v_id, 'user', 'zz-121-resolver-1') RETURNING id INTO e_open_idle100;

  BEGIN
    SET LOCAL ROLE service_role;
    SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
      FROM resolve_platform_assistant_escalation(e_open_idle100);
    RESET ROLE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3z. resolve_platform_assistant_escalation falhou: ' || v_msg || E'\n';
  END;
  SELECT status INTO v_status FROM platform_assistant_threads WHERE id = v_t[9];
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_chg AND v_closed AND v_status = 'closed'
                      AND EXISTS (SELECT 1 FROM platform_assistant_escalations
                                   WHERE id = e_open_idle100 AND resolved_at IS NOT NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3a. resolver: %s, changed %s, thread_closed %s, fio %s (esperado ok, true, true, closed)', v_out, v_chg, v_closed, v_status) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(e_open_idle100);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' AND NOT v_chg AND NOT v_closed THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3b. resolver de novo: %s, changed %s, thread_closed %s (esperado ok, false, false)', v_out, v_chg, v_closed) || E'\n';

  -- 3c: o usuário pede suporte de novo no mesmo fio (nova escalada, fio volta
  -- a `escalated`); um "Resolver" tardio da escalada ANTIGA não pode fechar o
  -- fio, nem a nova escalada.
  SET LOCAL ROLE service_role;
  SELECT outcome, created INTO v_out, v_cr
    FROM escalate_platform_assistant_thread(v_a, v_u, v_t[9], 'zz-121-resolver-2', 'user', 'pt-BR');
  RESET ROLE;
  SELECT status INTO v_status FROM platform_assistant_threads WHERE id = v_t[9];
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_cr AND v_status = 'escalated' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3c. nova escalada no fio resolvido: %s, created %s, fio %s (esperado ok, true, escalated)', v_out, v_cr, v_status) || E'\n';

  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(e_open_idle100);
  RESET ROLE;
  SELECT status INTO v_status FROM platform_assistant_threads WHERE id = v_t[9];
  SELECT count(*) INTO v_n FROM platform_assistant_escalations
   WHERE thread_id = v_t[9] AND resolved_at IS NULL;
  v_r := v_r || CASE WHEN v_out = 'ok' AND NOT v_chg AND NOT v_closed AND v_status = 'escalated' AND v_n = 1
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3d. "Resolver" tardio da escalada antiga: changed %s, thread_closed %s, fio %s, abertas %s (esperado false, false, escalated, 1)', v_chg, v_closed, v_status, v_n) || E'\n';

  -- 3e: resolver a escalada NOVA fecha o fio (sobra nenhuma aberta).
  SELECT e.id INTO v_id FROM platform_assistant_escalations e
   WHERE e.thread_id = v_t[9] AND e.resolved_at IS NULL;
  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(v_id);
  RESET ROLE;
  SELECT status INTO v_status FROM platform_assistant_threads WHERE id = v_t[9];
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_chg AND v_closed AND v_status = 'closed' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. resolver a escalada nova fecha o fio: changed %s, thread_closed %s, fio %s (esperado true, true, closed)', v_chg, v_closed, v_status) || E'\n';

  -- 3f: escalada sem fio resolve sem fechar nada.
  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(e_orphan_new);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_chg AND NOT v_closed
                      AND EXISTS (SELECT 1 FROM platform_assistant_escalations WHERE id = e_orphan_new AND resolved_at IS NOT NULL)
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3f. escalada sem fio: changed %s, thread_closed %s (esperado true, false)', v_chg, v_closed) || E'\n';

  -- 3g: fio que já não está `escalated` (aqui `open`) não vira `closed`.
  INSERT INTO platform_assistant_threads (account_id, user_id, last_message_at, status)
  VALUES (v_a, v_u, now(), 'open') RETURNING id INTO v_id;
  v_t := v_t || v_id;                                  -- índice 10
  INSERT INTO platform_assistant_escalations (account_id, user_id, thread_id, source, summary)
  VALUES (v_a, v_u, v_id, 'user', 'zz-121-resolver-3') RETURNING id INTO e_open_new;
  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(e_open_new);
  RESET ROLE;
  SELECT status INTO v_status FROM platform_assistant_threads WHERE id = v_t[10];
  v_r := v_r || CASE WHEN v_out = 'ok' AND v_chg AND NOT v_closed AND v_status = 'open' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3g. fio `open`: changed %s, thread_closed %s, fio %s (esperado true, false, open)', v_chg, v_closed, v_status) || E'\n';

  -- 3h: inexistente.
  SET LOCAL ROLE service_role;
  SELECT outcome, changed, thread_closed INTO v_out, v_chg, v_closed
    FROM resolve_platform_assistant_escalation(gen_random_uuid());
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'not_found' AND NOT v_chg AND NOT v_closed THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3h. escalada inexistente: %s (esperado not_found)', v_out) || E'\n';

  -- 3i: argumento nulo falha alto.
  BEGIN
    SET LOCAL ROLE service_role;
    PERFORM * FROM resolve_platform_assistant_escalation(NULL);
    RESET ROLE;
    v_r := v_r || 'FALHA 3i. id nulo foi aceito' || E'\n';
  EXCEPTION WHEN invalid_parameter_value THEN
    RESET ROLE;
    v_r := v_r || 'ok    3i. id nulo recusado (22023)' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3i. id nulo caiu em outro erro: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'CR_121_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
