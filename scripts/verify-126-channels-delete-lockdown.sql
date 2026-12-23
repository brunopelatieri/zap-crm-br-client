-- verify-126-channels-delete-lockdown.sql — conferência da 126 (`channels`
-- apagada só pelo servidor). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar a 126 (rodar ANTES mostra as FALHAs que ela corrige). Uma
-- consulta só, que sempre termina em RAISE EXCEPTION: o Postgres desfaz
-- tudo. O relatório vem na mensagem do erro, que começa com
-- `M126_TESTE_REVERTIDO`; a última linha diz quantas falharam. Depois,
--   select count(*) from auth.users where email like 'zz-verify-126-%'
-- deve dar 0. Nenhuma conta real é tocada e nada chama a VPS.
--
-- No app, com uma conta de teste: remover um número oficial sem conversas
-- (apaga o canal) e um com conversas (o canal fica `disabled`).

DO $$
DECLARE
  v_a     UUID := gen_random_uuid();
  v_sa    UUID;
  v_ch    UUID;
  v_ch2   UUID;
  v_inst  UUID;
  v_n     INTEGER;
  v_msg   TEXT;
  v_r     TEXT := '';
  v_fail  INT;
  v_role  TEXT;
BEGIN
  -- ---------- 1) catálogo ----------
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    v_r := v_r || CASE WHEN NOT has_table_privilege(v_role, 'public.channels', 'DELETE, TRUNCATE')
                   THEN 'ok   ' ELSE 'FALHA' END
          || ' 1a. ' || v_role || ' sem DELETE/TRUNCATE em channels' || E'\n';
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'channels' AND cmd IN ('DELETE', 'ALL');
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 1b. policies que permitem DELETE: %s (esperado 0)', v_n) || E'\n';
  v_r := v_r || CASE WHEN to_regprocedure('public.platform_remove_account_member(uuid)') IS NULL
                      AND to_regprocedure('public.platform_remove_account_member(uuid, uuid)') IS NOT NULL
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1c. so a versao da RPC com a conta esperada existe' || E'\n';

  -- ---------- Dados ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-126-' || v_a || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT id INTO v_sa FROM accounts WHERE owner_user_id = v_a;
  IF v_sa IS NULL THEN
    RAISE EXCEPTION 'M126_TESTE_ABORTADO o trigger de cadastro nao criou a conta';
  END IF;
  UPDATE account_plans
     SET limit_overrides = COALESCE(limit_overrides, '{}'::jsonb)
                           || '{"channels_whatsapp_qr": 5}'::jsonb
   WHERE account_id = v_sa;
  INSERT INTO channels (account_id, user_id, type, name)
  VALUES (v_sa, v_a, 'whatsapp_qr', 'zz-126 A') RETURNING id INTO v_ch;
  INSERT INTO evolution_instances (channel_id, account_id, remote_instance_id, remote_instance_name)
  VALUES (v_ch, v_sa, gen_random_uuid()::text, 'zz-126-' || v_a) RETURNING id INTO v_inst;

  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_a::text, true);

  -- ---------- 2) o dono NAO apaga o proprio canal pela API ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    DELETE FROM public.channels WHERE id = v_ch;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 2a. DELETE do proprio canal executou (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'ok    2a. DELETE do proprio canal recusado: ' || v_msg || E'\n';
  END;
  SELECT count(*) INTO v_n FROM evolution_instances WHERE id = v_inst;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2b. a instancia continua registrada: %s (esperado 1)', v_n) || E'\n';

  -- ---------- 3) o resto da sessao segue ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.channels (account_id, user_id, type, name)
    VALUES (v_sa, v_a, 'whatsapp_qr', 'zz-126 A2') RETURNING id INTO v_ch2;
    UPDATE public.channels SET name = 'zz-126 A2 renomeado' WHERE id = v_ch2;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || ' 3a. admin segue criando e renomeando canal' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. INSERT/UPDATE da sessao falhou: ' || v_msg || E'\n';
  END;

  -- ---------- 4) o servidor segue apagando, com cascata ----------
  BEGIN
    SET LOCAL ROLE service_role;
    DELETE FROM public.channels WHERE id = v_ch;
    RESET ROLE;
    SELECT count(*) INTO v_n FROM evolution_instances WHERE id = v_inst;
    v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 4a. service_role apaga o canal e a instancia cascateia: sobraram %s', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4a. DELETE do servidor falhou: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'M126_TESTE_REVERTIDO\n%\nFALHAS: %', v_r, v_fail;
END;
$$;
