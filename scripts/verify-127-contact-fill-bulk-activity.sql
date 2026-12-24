-- verify-127-contact-fill-bulk-activity.sql — conferência da 127
-- (preenchimento em lote de contatos e registro de atividade por comando).
-- NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Uma consulta só,
-- que sempre termina em RAISE EXCEPTION: o Postgres desfaz tudo. O relatório
-- vem na mensagem do erro, que começa com `M127_TESTE_REVERTIDO`; a última
-- linha diz quantas falharam. Depois,
--   select count(*) from auth.users where email like 'zz-verify-127-%'
-- deve dar 0. Nenhuma conta real é tocada.
--
-- O gatilho da 127 engole os próprios erros (o rastro nunca derruba a ação
-- do usuário), então "Success" ao aplicar não prova que o registro grava:
-- é o que os itens 2 a 5 conferem.

DO $$
DECLARE
  v_a     UUID := gen_random_uuid();
  v_b     UUID := gen_random_uuid();
  v_sa    UUID;
  v_c1    UUID;
  v_c2    UUID;
  v_c3    UUID;
  v_c4    UUID;
  v_n     INTEGER;
  v_fill  INTEGER;
  v_upd   INTEGER;
  v_msg   TEXT;
  v_meta  JSONB;
  v_actor TEXT;
  v_r     TEXT := '';
  v_fail  INT;
BEGIN
  -- ---------- 1) catálogo ----------
  v_r := v_r || CASE WHEN NOT has_function_privilege('anon', 'public.fill_contact_fields(uuid, jsonb)', 'EXECUTE')
                      AND has_function_privilege('authenticated', 'public.fill_contact_fields(uuid, jsonb)', 'EXECUTE')
                      AND NOT has_function_privilege('authenticated', 'public.trg_log_contact_updates()', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. privilegios das funcoes' || E'\n';
  v_r := v_r || CASE WHEN NOT (SELECT prosecdef FROM pg_proc
                                WHERE oid = 'public.fill_contact_fields(uuid, jsonb)'::regprocedure)
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1b. fill_contact_fields e SECURITY INVOKER' || E'\n';

  -- ---------- Dados: duas contas; quatro contatos na primeira ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  SELECT u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'zz-verify-127-' || u || '@example.invalid', '', now(), now(), now(),
         '{}'::jsonb, '{}'::jsonb
    FROM unnest(ARRAY[v_a, v_b]) AS u;
  SELECT id INTO v_sa FROM accounts WHERE owner_user_id = v_a;
  IF v_sa IS NULL THEN
    RAISE EXCEPTION 'M127_TESTE_ABORTADO o trigger de cadastro nao criou a conta';
  END IF;

  INSERT INTO contacts (account_id, user_id, phone, name)
  VALUES (v_sa, v_a, '+5511900000001', NULL) RETURNING id INTO v_c1;
  INSERT INTO contacts (account_id, user_id, phone, name)
  VALUES (v_sa, v_a, '+5511900000002', '5511900000002') RETURNING id INTO v_c2;
  INSERT INTO contacts (account_id, user_id, phone, name)
  VALUES (v_sa, v_a, '+5511900000003', 'Nome Original') RETURNING id INTO v_c3;
  INSERT INTO contacts (account_id, user_id, phone, name)
  VALUES (v_sa, v_a, '+5511900000004', NULL) RETURNING id INTO v_c4;

  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_a::text, true);

  -- ---------- 2) lote: preenche os vazios, nao sobrescreve, 1 evento ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    v_n := public.fill_contact_fields(v_sa, jsonb_build_array(
      jsonb_build_object('id', v_c1, 'patch', jsonb_build_object('name', 'Maria'),
                         'previous', jsonb_build_object('name', NULL)),
      jsonb_build_object('id', v_c2, 'patch', jsonb_build_object('name', 'Joao'),
                         'previous', jsonb_build_object('name', '5511900000002')),
      -- Leitura velha: alguem mudou o nome no meio do caminho.
      jsonb_build_object('id', v_c3, 'patch', jsonb_build_object('name', 'Da Planilha'),
                         'previous', jsonb_build_object('name', NULL))));
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 2 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 2a. contatos gravados: %s (esperado 2)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2a. a RPC falhou: ' || v_msg || E'\n';
  END;

  SELECT count(*) INTO v_n FROM contacts
   WHERE (id = v_c1 AND name = 'Maria')
      OR (id = v_c2 AND name = 'Joao')
      OR (id = v_c3 AND name = 'Nome Original');
  v_r := v_r || CASE WHEN v_n = 3 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2b. nomes como esperado: %s de 3', v_n) || E'\n';

  SELECT count(*) FILTER (WHERE action = 'contact.fields_filled'),
         count(*) FILTER (WHERE action = 'contact.updated')
    INTO v_fill, v_upd
    FROM account_activity_log WHERE account_id = v_sa;
  SELECT metadata, actor_kind INTO v_meta, v_actor
    FROM account_activity_log
   WHERE account_id = v_sa AND action = 'contact.fields_filled' LIMIT 1;
  v_r := v_r || CASE WHEN v_fill = 1 AND v_upd = 0 AND v_meta->>'count' = '2' AND v_actor = 'user'
                 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2c. um evento de lote: fields_filled=%s updated=%s count=%s autor=%s',
                  v_fill, v_upd, COALESCE(v_meta->>'count', '-'), COALESCE(v_actor, '-')) || E'\n';

  -- ---------- 3) edicao manual continua detalhada ----------
  SET LOCAL ROLE authenticated;
  UPDATE public.contacts SET name = 'Editado' WHERE id = v_c3;
  RESET ROLE;
  SELECT count(*) INTO v_n FROM account_activity_log
   WHERE account_id = v_sa AND action = 'contact.updated' AND contact_id = v_c3
     AND metadata->'name'->>'from' = 'Nome Original'
     AND metadata->'name'->>'to' = 'Editado';
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3a. edicao de um contato guarda de/para: %s (esperado 1)', v_n) || E'\n';

  -- ---------- 4) trocar valor em lote NAO vira resumo ----------
  SET LOCAL ROLE authenticated;
  UPDATE public.contacts SET name = name || ' X' WHERE id IN (v_c1, v_c2);
  RESET ROLE;
  SELECT count(*) FILTER (WHERE action = 'contact.fields_filled'),
         count(*) FILTER (WHERE action = 'contact.updated')
    INTO v_fill, v_upd
    FROM account_activity_log WHERE account_id = v_sa;
  v_r := v_r || CASE WHEN v_fill = 1 AND v_upd = 3 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4a. troca em lote: fields_filled=%s updated=%s (esperado 1 e 3)', v_fill, v_upd) || E'\n';

  -- ---------- 5) preenchimento de um so segue detalhado ----------
  SET LOCAL ROLE authenticated;
  PERFORM public.fill_contact_fields(v_sa, jsonb_build_array(
    jsonb_build_object('id', v_c4, 'patch', jsonb_build_object('name', 'Ana'),
                       'previous', jsonb_build_object('name', NULL))));
  RESET ROLE;
  SELECT count(*) INTO v_n FROM account_activity_log
   WHERE account_id = v_sa AND action = 'contact.updated' AND contact_id = v_c4;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5a. um so contato preenchido: %s evento detalhado (esperado 1)', v_n) || E'\n';

  -- ---------- 6) outra conta nao grava ----------
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_b::text, true);
  SET LOCAL ROLE authenticated;
  v_n := public.fill_contact_fields(v_sa, jsonb_build_array(
    jsonb_build_object('id', v_c4, 'patch', jsonb_build_object('name', 'Invasor'),
                       'previous', jsonb_build_object('name', 'Ana'))));
  RESET ROLE;
  SELECT count(*) INTO v_fill FROM contacts WHERE id = v_c4 AND name = 'Ana';
  v_r := v_r || CASE WHEN v_n = 0 AND v_fill = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6a. outra conta: %s gravado(s) (esperado 0)', v_n) || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'M127_TESTE_REVERTIDO\n%\nFALHAS: %', v_r, v_fail;
END;
$$;
