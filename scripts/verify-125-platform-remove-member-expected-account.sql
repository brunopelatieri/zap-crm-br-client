-- verify-125-platform-remove-member-expected-account.sql — conferência da
-- 125 (a RPC do console só desliga quem ainda está na conta esperada).
-- NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar a 125. Uma consulta só, que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo. O relatório vem na mensagem do erro, que começa com
-- `M125_TESTE_REVERTIDO`; a última linha diz quantas falharam. Depois,
--   select count(*) from auth.users where email like 'zz-verify-125-%'
-- deve dar 0.
--
-- Usuários SINTÉTICOS: A e B (donos das contas SA e SB) e M (membro, que
-- começa em SB). Nenhuma conta real é tocada.

DO $$
DECLARE
  v_a    UUID := gen_random_uuid();
  v_b    UUID := gen_random_uuid();
  v_m    UUID := gen_random_uuid();
  v_sa   UUID;
  v_sb   UUID;
  v_sm   UUID;
  v_new  UUID;
  v_acc  UUID;
  v_msg  TEXT;
  v_r    TEXT := '';
  v_fail INT;
  v_case RECORD;
BEGIN
  v_r := v_r || CASE WHEN NOT has_function_privilege('anon', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE')
                      AND NOT has_function_privilege('authenticated', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE')
                      AND has_function_privilege('service_role', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. so service_role executa a versao nova' || E'\n';

  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  SELECT u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'zz-verify-125-' || u || '@example.invalid', '', now(), now(), now(),
         '{}'::jsonb, '{}'::jsonb
    FROM unnest(ARRAY[v_a, v_b, v_m]) AS u;
  SELECT id INTO v_sa FROM accounts WHERE owner_user_id = v_a;
  SELECT id INTO v_sb FROM accounts WHERE owner_user_id = v_b;
  SELECT id INTO v_sm FROM accounts WHERE owner_user_id = v_m;
  IF v_sa IS NULL OR v_sb IS NULL OR v_sm IS NULL THEN
    RAISE EXCEPTION 'M125_TESTE_ABORTADO o trigger de cadastro nao criou as contas';
  END IF;

  -- M entra em SB, como `redeem_invitation` faz.
  UPDATE profiles SET account_id = v_sb, account_role = 'agent' WHERE user_id = v_m;
  DELETE FROM accounts WHERE id = v_sm;

  FOR v_case IN
    SELECT * FROM (VALUES
      ('2a. conta esperada SA, membro em SB: recusa', v_m, v_sa),
      ('2b. conta esperada nula: recusa',             v_m, NULL::uuid),
      ('2c. dono da conta esperada: recusa',          v_a, v_sa),
      ('2d. usuario inexistente: recusa',             gen_random_uuid(), v_sa)
    ) AS t(label, usr, acc)
  LOOP
    BEGIN
      SET LOCAL ROLE service_role;
      PERFORM public.platform_remove_account_member(v_case.usr, v_case.acc);
      RESET ROLE;
      v_r := v_r || 'FALHA ' || v_case.label || ': executou sem erro' || E'\n';
    EXCEPTION WHEN SQLSTATE '22023' THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || 'ok    ' || v_case.label || ': ' || v_msg || E'\n';
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || 'FALHA ' || v_case.label || ': caiu em outro erro: ' || v_msg || E'\n';
    END;
  END LOOP;

  SELECT account_id INTO v_acc FROM profiles WHERE user_id = v_m;
  v_r := v_r || CASE WHEN v_acc = v_sb THEN 'ok   ' ELSE 'FALHA' END
        || ' 2e. depois das recusas, M continua em SB' || E'\n';

  BEGIN
    SET LOCAL ROLE service_role;
    v_new := public.platform_remove_account_member(v_m, v_sb);
    RESET ROLE;
    SELECT account_id INTO v_acc FROM profiles WHERE user_id = v_m;
    v_r := v_r || CASE WHEN v_new IS NOT NULL AND v_acc = v_new AND v_new <> v_sb THEN 'ok   ' ELSE 'FALHA' END
          || ' 3a. conta esperada certa: M vai para conta pessoal nova' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. desligamento valido falhou: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'M125_TESTE_REVERTIDO\n%\nFALHAS: %', v_r, v_fail;
END;
$$;
