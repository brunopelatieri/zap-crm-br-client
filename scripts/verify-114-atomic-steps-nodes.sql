-- verify-114-atomic-steps-nodes.sql — conferência da migração 114
-- (SPEC 090 §10, Q-12, Q-13 e Q-24). NÃO é migração.
--
-- Para o SQL Editor do `vn`. Rode DEPOIS de aplicar
-- `supabase/migrations/114_atomic_steps_nodes.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (inclusive o `updated_at` que as funções sobem). O
-- relatório vem na mensagem do erro, que começa com `Q12_114_TESTE_REVERTIDO`;
-- cada linha começa com `ok`, `FALHA` ou `info`, e a última diz quantas
-- falharam.
--
-- Comportamento: usa a automação com passos e o fluxo com nós mais recentes
-- do banco (qualquer conta) e regrava os MESMOS passos e nós, dentro do bloco
-- revertido. As tentativas que devem falhar (outra conta, status errado,
-- erro no meio da troca) rodam cada uma num sub-bloco: o teste confere que
-- nada mudou depois delas. Sem automação ou fluxo no banco, os testes de
-- comportamento daquele lado viram `info` e só os de estrutura e privilégio
-- rodam.
--
-- Q-24 (seção 5): usa a automação mais recente que tenha um passo `wait`,
-- cria DENTRO do bloco revertido duas execuções pendentes (uma logo depois
-- do `wait`, uma órfã) e regrava os mesmos passos com ids NOVOS, como o
-- painel e a v1 fazem: a primeira tem de continuar pendente no mesmo
-- `wait`; a órfã, cancelada. Sem automação com `wait`, vira `info`.

DO $$
DECLARE
  v_fn_steps TEXT := 'public.automation_steps_replace_for_account(uuid,uuid,jsonb,jsonb,boolean,timestamptz)';
  v_fn_nodes TEXT := 'public.flow_nodes_replace_for_account(uuid,uuid,text,jsonb,jsonb,timestamptz)';
  v_fn       TEXT;
  v_other    UUID := gen_random_uuid();
  -- automação
  v_auto     UUID;
  v_aacct    UUID;
  v_aname    TEXT;
  v_steps    JSONB;
  v_sids1    UUID[];
  v_sids2    UUID[];
  v_aactive  BOOLEAN;
  v_aupd     TIMESTAMPTZ;
  v_aupd2    TIMESTAMPTZ;
  -- esperas (Q-24)
  v_wauto    UUID;
  v_wacct    UUID;
  v_wuser    UUID;
  v_wstep    UUID;
  v_wparent  UUID;
  v_wbranch  TEXT;
  v_wpos     INT;
  v_wactive  BOOLEAN;
  v_pend1    UUID := gen_random_uuid();
  v_pend2    UUID := gen_random_uuid();
  v_res      JSONB;
  v_pst      TEXT;
  v_ppar     UUID;
  v_ppos     INT;
  -- fluxo
  v_flow     UUID;
  v_facct    UUID;
  v_fstatus  TEXT;
  v_fname    TEXT;
  v_fupd     TIMESTAMPTZ;
  v_fupd2    TIMESTAMPTZ;
  v_nodes    JSONB;
  v_keys1    TEXT[];
  v_keys2    TEXT[];
  v_wrong    TEXT;
  -- comum
  v_n        BIGINT;
  v_n2       BIGINT;
  v_txt      TEXT;
  v_state    TEXT;
  v_r        TEXT := '';
  v_fail     INT;
BEGIN
  -- ---------- 1) estrutura ----------
  IF to_regprocedure(v_fn_steps) IS NULL OR to_regprocedure(v_fn_nodes) IS NULL THEN
    RAISE EXCEPTION 'Q12_114_TESTE_ABORTADO a 114 nao foi aplicada';
  END IF;

  FOREACH v_fn IN ARRAY ARRAY[v_fn_steps, v_fn_nodes] LOOP
    v_r := v_r || CASE WHEN (SELECT prosecdef FROM pg_proc WHERE oid = v_fn::regprocedure)
                   THEN 'ok   ' ELSE 'FALHA' END || ' 1a. SECURITY DEFINER: ' || v_fn || E'\n';
    v_r := v_r || CASE WHEN EXISTS (
                     SELECT 1 FROM pg_proc p, unnest(p.proconfig) c
                      WHERE p.oid = v_fn::regprocedure AND c = 'search_path=public, pg_temp')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 1b. search_path = public, pg_temp: ' || v_fn || E'\n';
    v_r := v_r || CASE WHEN (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid = v_fn::regprocedure) = 'postgres'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 1c. dono postgres: ' || v_fn || E'\n';

    -- ---------- 2) privilégios ----------
    v_r := v_r || CASE WHEN NOT has_function_privilege('public', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 2a. PUBLIC sem EXECUTE: ' || v_fn || E'\n';
    v_r := v_r || CASE WHEN NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 2b. anon sem EXECUTE: ' || v_fn || E'\n';
    v_r := v_r || CASE WHEN NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 2c. authenticated sem EXECUTE: ' || v_fn || E'\n';
    v_r := v_r || CASE WHEN has_function_privilege('service_role', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 2d. service_role com EXECUTE: ' || v_fn || E'\n';
  END LOOP;

  v_r := v_r || CASE WHEN to_regprocedure('public.automation_steps_replace_for_account(uuid,uuid,jsonb,jsonb)') IS NULL
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1d. sem a assinatura antiga (4 parametros) da funcao de passos' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (
                   SELECT 1 FROM pg_trigger tg
                    WHERE tg.tgrelid = 'public.automations'::regclass
                      AND tg.tgname = 'set_updated_at' AND NOT tg.tgisinternal
                      AND tg.tgqual IS NOT NULL)
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1e. gatilho set_updated_at de automations com WHEN (Q-24)' || E'\n';

  -- ---------- 3) automação ----------
  SELECT a.id, a.account_id, a.name, a.is_active, a.updated_at
    INTO v_auto, v_aacct, v_aname, v_aactive, v_aupd
    FROM automations a
   WHERE EXISTS (SELECT 1 FROM automation_steps s WHERE s.automation_id = a.id)
   ORDER BY a.updated_at DESC
   LIMIT 1;

  IF v_auto IS NULL THEN
    v_r := v_r || 'info  3. nenhuma automacao com passos: testes de automacao pulados' || E'\n';
  ELSE
    SELECT count(*), array_agg(s.id ORDER BY s.id),
           jsonb_agg(jsonb_build_object(
             'id', s.id, 'parent_step_id', s.parent_step_id, 'branch', s.branch,
             'step_type', s.step_type, 'step_config', s.step_config,
             'position', s.position
           ))
      INTO v_n, v_sids1, v_steps
      FROM automation_steps s WHERE s.automation_id = v_auto;

    -- 3f. (Q-24) executar não sobe updated_at; isto vem ANTES de qualquer
    --     gravação, porque dentro do bloco now() é constante.
    PERFORM public.increment_automation_execution_count(v_auto);
    SELECT a.updated_at INTO v_aupd2 FROM automations a WHERE a.id = v_auto;
    v_r := v_r || CASE WHEN v_aupd2 = v_aupd
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3f. contador de execucao nao sobe updated_at' || E'\n';

    -- 3g. (Q-24) is_active esperado errado: 55000, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(v_aacct, v_auto, '[]'::jsonb, '{"name":"x"}'::jsonb, NOT v_aactive, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM automation_steps s WHERE s.automation_id = v_auto;
    SELECT a.name INTO v_txt FROM automations a WHERE a.id = v_auto;
    v_r := v_r || CASE WHEN v_state = '55000' AND v_n2 = v_n AND v_txt IS NOT DISTINCT FROM v_aname
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3g. is_active esperado errado: ' || COALESCE(v_state, 'sem erro') || ', passos e nome intactos' || E'\n';

    -- 3h. (Q-24) updated_at esperado errado: 55000, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(v_aacct, v_auto, '[]'::jsonb, NULL, v_aactive, v_aupd - interval '1 second');
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM automation_steps s WHERE s.automation_id = v_auto;
    v_r := v_r || CASE WHEN v_state = '55000' AND v_n2 = v_n
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3h. updated_at esperado errado: ' || COALESCE(v_state, 'sem erro') || ', passos intactos' || E'\n';

    -- 3a. conta certa: regrava os mesmos passos, mesmos ids, com o
    --     is_active e o updated_at lidos.
    PERFORM public.automation_steps_replace_for_account(v_aacct, v_auto, v_steps, NULL, v_aactive, v_aupd);
    SELECT count(*), array_agg(s.id ORDER BY s.id)
      INTO v_n2, v_sids2 FROM automation_steps s WHERE s.automation_id = v_auto;
    v_r := v_r || CASE WHEN v_n2 = v_n AND v_sids2 = v_sids1
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3a. mesmos passos, mesmos ids (' || v_n || ')' || E'\n';

    -- 3b. outra conta: 42501, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(v_other, v_auto, '[]'::jsonb, '{"name":"x"}'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM automation_steps s WHERE s.automation_id = v_auto;
    SELECT a.name INTO v_txt FROM automations a WHERE a.id = v_auto;
    v_r := v_r || CASE WHEN v_state = '42501' AND v_n2 = v_n AND v_txt IS NOT DISTINCT FROM v_aname
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3b. outra conta: ' || COALESCE(v_state, 'sem erro') || ', passos e nome intactos' || E'\n';

    -- 3c. falha no meio (pai fora da lista) com nome novo: nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(
        v_aacct, v_auto,
        jsonb_build_array(jsonb_build_object(
          'id', gen_random_uuid(), 'parent_step_id', gen_random_uuid(),
          'branch', 'yes', 'step_type', 'send_message', 'step_config', '{}'::jsonb,
          'position', 0)),
        '{"name":"__verify_114__"}'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*), array_agg(s.id ORDER BY s.id)
      INTO v_n2, v_sids2 FROM automation_steps s WHERE s.automation_id = v_auto;
    SELECT a.name INTO v_txt FROM automations a WHERE a.id = v_auto;
    v_r := v_r || CASE WHEN v_state = '22023' AND v_n2 = v_n AND v_sids2 = v_sids1
                            AND v_txt IS NOT DISTINCT FROM v_aname
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3c. pai fora da lista: ' || COALESCE(v_state, 'sem erro') || ', passos e nome intactos' || E'\n';

    -- 3d. falha no meio (step_type nulo, NOT NULL da tabela): nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(
        v_aacct, v_auto,
        jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'position', 0)),
        '{"name":"__verify_114__"}'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM automation_steps s WHERE s.automation_id = v_auto;
    SELECT a.name INTO v_txt FROM automations a WHERE a.id = v_auto;
    v_r := v_r || CASE WHEN v_state = '23502' AND v_n2 = v_n AND v_txt IS NOT DISTINCT FROM v_aname
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3d. erro na insercao: ' || COALESCE(v_state, 'sem erro') || ', passos e nome intactos' || E'\n';

    -- 3e. parâmetro nulo: 22023.
    v_state := NULL;
    BEGIN
      PERFORM public.automation_steps_replace_for_account(NULL, v_auto, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    v_r := v_r || CASE WHEN v_state = '22023'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3e. conta nula: ' || COALESCE(v_state, 'sem erro') || E'\n';
  END IF;

  -- ---------- 4) fluxo ----------
  SELECT f.id, f.account_id, f.status, f.name, f.updated_at
    INTO v_flow, v_facct, v_fstatus, v_fname, v_fupd
    FROM flows f
   WHERE EXISTS (SELECT 1 FROM flow_nodes n WHERE n.flow_id = f.id)
   ORDER BY f.updated_at DESC
   LIMIT 1;

  IF v_flow IS NULL THEN
    v_r := v_r || 'info  4. nenhum fluxo com nos: testes de fluxo pulados' || E'\n';
  ELSE
    SELECT count(*), array_agg(n.node_key ORDER BY n.created_at, n.node_key),
           jsonb_agg(jsonb_build_object(
             'node_key', n.node_key, 'node_type', n.node_type, 'config', n.config,
             'position_x', n.position_x, 'position_y', n.position_y
           ) ORDER BY n.created_at, n.node_key)
      INTO v_n, v_keys1, v_nodes
      FROM flow_nodes n WHERE n.flow_id = v_flow;
    v_wrong := CASE WHEN v_fstatus = 'draft' THEN 'active' ELSE 'draft' END;

    -- 4a. status errado (Q-13): 55000, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.flow_nodes_replace_for_account(v_facct, v_flow, v_wrong, '[]'::jsonb, '{"name":"x"}'::jsonb, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM flow_nodes n WHERE n.flow_id = v_flow;
    SELECT f.name, f.updated_at INTO v_txt, v_fupd2 FROM flows f WHERE f.id = v_flow;
    v_r := v_r || CASE WHEN v_state = '55000' AND v_n2 = v_n AND v_txt IS NOT DISTINCT FROM v_fname
                            AND v_fupd2 = v_fupd
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4a. status esperado errado: ' || COALESCE(v_state, 'sem erro') || ', nos, nome e updated_at intactos' || E'\n';

    -- 4b. updated_at esperado errado: 55000.
    v_state := NULL;
    BEGIN
      PERFORM public.flow_nodes_replace_for_account(v_facct, v_flow, v_fstatus, '[]'::jsonb, NULL, v_fupd - interval '1 second');
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM flow_nodes n WHERE n.flow_id = v_flow;
    v_r := v_r || CASE WHEN v_state = '55000' AND v_n2 = v_n
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4b. updated_at esperado errado: ' || COALESCE(v_state, 'sem erro') || ', nos intactos' || E'\n';

    -- 4c. outra conta: 42501, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.flow_nodes_replace_for_account(v_other, v_flow, v_fstatus, '[]'::jsonb, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM flow_nodes n WHERE n.flow_id = v_flow;
    v_r := v_r || CASE WHEN v_state = '42501' AND v_n2 = v_n
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4c. outra conta: ' || COALESCE(v_state, 'sem erro') || ', nos intactos' || E'\n';

    -- 4d. falha no meio (node_key repetido, UNIQUE da 010) com nome novo:
    --     nada muda, nem o cabeçalho.
    v_state := NULL;
    BEGIN
      PERFORM public.flow_nodes_replace_for_account(
        v_facct, v_flow, v_fstatus,
        '[{"node_key":"__dup__","node_type":"start","config":{}},
          {"node_key":"__dup__","node_type":"end","config":{}}]'::jsonb,
        '{"name":"__verify_114__"}'::jsonb, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*), array_agg(n.node_key ORDER BY n.created_at, n.node_key)
      INTO v_n2, v_keys2 FROM flow_nodes n WHERE n.flow_id = v_flow;
    SELECT f.name, f.updated_at INTO v_txt, v_fupd2 FROM flows f WHERE f.id = v_flow;
    v_r := v_r || CASE WHEN v_state = '23505' AND v_n2 = v_n AND v_keys2 = v_keys1
                            AND v_txt IS NOT DISTINCT FROM v_fname AND v_fupd2 = v_fupd
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4d. erro na insercao: ' || COALESCE(v_state, 'sem erro') || ', nos e cabecalho intactos' || E'\n';

    -- 4e. conta e status certos: regrava os mesmos nós, mesma ordem, e sobe
    --     updated_at (o bloco roda numa transação: now() é o início dela,
    --     depois de qualquer updated_at gravado antes).
    PERFORM public.flow_nodes_replace_for_account(v_facct, v_flow, v_fstatus, v_nodes, NULL, v_fupd);
    SELECT count(*), array_agg(n.node_key ORDER BY n.created_at, n.node_key)
      INTO v_n2, v_keys2 FROM flow_nodes n WHERE n.flow_id = v_flow;
    SELECT f.updated_at, f.status INTO v_fupd2, v_txt FROM flows f WHERE f.id = v_flow;
    v_r := v_r || CASE WHEN v_n2 = v_n AND v_keys2 = v_keys1
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4e. mesmos nos, mesma ordem (' || v_n || ')' || E'\n';
    v_r := v_r || CASE WHEN v_fupd2 > v_fupd AND v_txt = v_fstatus
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4f. updated_at subiu, status mantido (' || v_fstatus || ')' || E'\n';

    -- 4g. a ativação condicionada ao updated_at ANTIGO não pega linha.
    UPDATE flows f SET status = f.status
     WHERE f.id = v_flow AND f.account_id = v_facct AND f.updated_at = v_fupd;
    GET DIAGNOSTICS v_n2 = ROW_COUNT;
    v_r := v_r || CASE WHEN v_n2 = 0
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4g. UPDATE condicionado ao updated_at lido antes: ' || v_n2 || ' linha(s)' || E'\n';

    -- 4h. status fora da lista: 22023.
    v_state := NULL;
    BEGIN
      PERFORM public.flow_nodes_replace_for_account(v_facct, v_flow, 'paused', NULL, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    v_r := v_r || CASE WHEN v_state = '22023'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4h. status esperado invalido: ' || COALESCE(v_state, 'sem erro') || E'\n';
  END IF;

  -- ---------- 5) esperas pendentes (Q-24) ----------
  SELECT a.id, a.account_id, a.user_id, a.is_active, s.id, s.parent_step_id, s.branch, s.position
    INTO v_wauto, v_wacct, v_wuser, v_wactive, v_wstep, v_wparent, v_wbranch, v_wpos
    FROM automations a
    JOIN automation_steps s ON s.automation_id = a.id AND s.step_type = 'wait'
   ORDER BY a.updated_at DESC, s.position
   LIMIT 1;

  IF v_wauto IS NULL THEN
    v_r := v_r || 'info  5. nenhuma automacao com passo wait: testes de espera pulados' || E'\n';
  ELSE
    INSERT INTO automation_pending_executions
      (id, automation_id, account_id, user_id, parent_step_id, branch, next_step_position, run_at, status)
    VALUES
      (v_pend1, v_wauto, v_wacct, v_wuser, v_wparent,
       CASE WHEN v_wparent IS NULL THEN NULL ELSE COALESCE(v_wbranch, 'yes') END,
       v_wpos + 1, now() + interval '1 day', 'pending'),
      -- órfã: ramo sem pai (o dano que a FK ON DELETE SET NULL deixava)
      (v_pend2, v_wauto, v_wacct, v_wuser, NULL, 'yes', 1, now() + interval '1 day', 'pending');

    -- Mesmos passos, ids NOVOS (o que o painel e a v1 mandam).
    WITH m AS (
      SELECT s.id AS old_id, gen_random_uuid() AS new_id
        FROM automation_steps s WHERE s.automation_id = v_wauto
    )
    SELECT jsonb_agg(jsonb_build_object(
             'id', m.new_id, 'parent_step_id', mp.new_id, 'branch', s.branch,
             'step_type', s.step_type, 'step_config', s.step_config, 'position', s.position))
      INTO v_steps
      FROM automation_steps s
      JOIN m ON m.old_id = s.id
      LEFT JOIN m mp ON mp.old_id = s.parent_step_id
     WHERE s.automation_id = v_wauto;

    v_res := public.automation_steps_replace_for_account(v_wacct, v_wauto, v_steps, NULL, v_wactive, NULL);

    SELECT pe.status, pe.parent_step_id, pe.next_step_position INTO v_pst, v_ppar, v_ppos
      FROM automation_pending_executions pe WHERE pe.id = v_pend1;
    v_r := v_r || CASE WHEN v_pst = 'pending' AND v_ppos = v_wpos + 1
                            AND EXISTS (
                              SELECT 1 FROM automation_steps s
                               WHERE s.automation_id = v_wauto AND s.step_type = 'wait'
                                 AND s.position = v_ppos - 1
                                 AND s.parent_step_id IS NOT DISTINCT FROM v_ppar
                                 AND s.id <> v_wstep)
                   THEN 'ok   ' ELSE 'FALHA' END || ' 5a. espera realocada para o mesmo wait com id novo (' || COALESCE(v_pst, 'sumiu') || ')' || E'\n';
    v_r := v_r || CASE WHEN (SELECT pe.status FROM automation_pending_executions pe WHERE pe.id = v_pend2) = 'failed'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 5b. espera orfa cancelada' || E'\n';
    v_r := v_r || CASE WHEN (v_res ->> 'waits_moved')::int >= 1 AND (v_res ->> 'waits_cancelled')::int >= 1
                   THEN 'ok   ' ELSE 'FALHA' END || ' 5c. retorno da funcao: ' || COALESCE(v_res::text, 'nulo') || E'\n';
  END IF;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'Q12_114_TESTE_REVERTIDO\n%falhas: %', v_r, v_fail;
END;
$$;
