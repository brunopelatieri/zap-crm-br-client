-- verify-113-forms-service-role-rpcs.sql — conferência da migração 113
-- (SPEC 090 F4, P-3). NÃO é migração.
--
-- Para o SQL Editor do `vn`. Rode DEPOIS de aplicar
-- `supabase/migrations/113_forms_service_role_rpcs.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (inclusive o `version` que a regravação de blocos
-- sobe). O relatório vem na mensagem do erro, que começa com
-- `F4_113_TESTE_REVERTIDO`; cada linha começa com `ok`, `FALHA` ou `info`, e a
-- última diz quantas falharam.
--
-- Comportamento: usa o formulário com blocos mais recente do banco (qualquer
-- conta) e regrava os MESMOS blocos (mesmos ids, mesma ordem), dentro do bloco
-- revertido. Nenhuma resposta é apagada: o teste de `…delete_for_account` usa
-- um id que não existe. Sem formulário com blocos no banco, os testes de
-- comportamento viram `info` e só os de estrutura e privilégio rodam.

DO $$
DECLARE
  v_fn_rep  TEXT := 'public.form_fields_replace_for_account(uuid,uuid,jsonb)';
  v_fn_del  TEXT := 'public.form_responses_delete_for_account(uuid,uuid,uuid[])';
  v_fn      TEXT;
  v_form    UUID;
  v_acct    UUID;
  v_other   UUID := gen_random_uuid();
  v_fields  JSONB;
  v_ver     INTEGER;
  v_ver2    INTEGER;
  v_n       BIGINT;
  v_n2      BIGINT;
  v_ids1    UUID[];
  v_ids2    UUID[];
  v_cnt     INTEGER;
  v_state   TEXT;
  v_r       TEXT := '';
  v_fail    INT;
BEGIN
  -- ---------- 1) estrutura ----------
  IF to_regprocedure(v_fn_rep) IS NULL OR to_regprocedure(v_fn_del) IS NULL THEN
    RAISE EXCEPTION 'F4_113_TESTE_ABORTADO a 113 nao foi aplicada';
  END IF;

  FOREACH v_fn IN ARRAY ARRAY[v_fn_rep, v_fn_del] LOOP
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

  -- As RPCs do painel (097) continuam lá, com authenticated.
  v_r := v_r || CASE WHEN to_regprocedure('public.form_fields_replace(uuid,jsonb)') IS NOT NULL
                      AND has_function_privilege('authenticated', 'public.form_fields_replace(uuid,jsonb)', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 2e. form_fields_replace (painel) intacta' || E'\n';
  v_r := v_r || CASE WHEN to_regprocedure('public.form_responses_delete(uuid,uuid[])') IS NOT NULL
                      AND has_function_privilege('authenticated', 'public.form_responses_delete(uuid,uuid[])', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 2f. form_responses_delete (painel) intacta' || E'\n';

  -- ---------- 3) comportamento ----------
  SELECT f.id, f.account_id, f.version INTO v_form, v_acct, v_ver
    FROM forms f
   WHERE EXISTS (SELECT 1 FROM form_fields ff WHERE ff.form_id = f.id)
   ORDER BY f.updated_at DESC
   LIMIT 1;

  IF v_form IS NULL THEN
    v_r := v_r || 'info  3. nenhum formulario com blocos: testes de comportamento pulados' || E'\n';
  ELSE
    SELECT count(*), array_agg(ff.id ORDER BY ff.position),
           jsonb_agg(jsonb_build_object(
             'id', ff.id, 'key', ff.key, 'type', ff.type, 'label', ff.label,
             'description', ff.description, 'required', ff.required,
             'is_identity', ff.is_identity, 'options', ff.options,
             'validation', ff.validation, 'media', ff.media,
             'mapping', ff.mapping, 'show_if', ff.show_if
           ) ORDER BY ff.position)
      INTO v_n, v_ids1, v_fields
      FROM form_fields ff WHERE ff.form_id = v_form;

    -- 3a. conta certa: regrava os mesmos blocos, mantém ids, sobe a versão.
    PERFORM public.form_fields_replace_for_account(v_acct, v_form, v_fields);
    SELECT count(*), array_agg(ff.id ORDER BY ff.position)
      INTO v_n2, v_ids2 FROM form_fields ff WHERE ff.form_id = v_form;
    SELECT f.version INTO v_ver2 FROM forms f WHERE f.id = v_form;
    v_r := v_r || CASE WHEN v_n2 = v_n AND v_ids2 = v_ids1
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3a. mesmos blocos, mesmos ids (' || v_n || ')' || E'\n';
    v_r := v_r || CASE WHEN v_ver2 = v_ver + 1
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3b. forms.version subiu (' || v_ver || ' -> ' || v_ver2 || ')' || E'\n';

    -- 3c. outra conta: 42501, nada muda.
    v_state := NULL;
    BEGIN
      PERFORM public.form_fields_replace_for_account(v_other, v_form, '[]'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    SELECT count(*) INTO v_n2 FROM form_fields ff WHERE ff.form_id = v_form;
    v_r := v_r || CASE WHEN v_state = '42501' AND v_n2 = v_n
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3c. replace com outra conta: ' || COALESCE(v_state, 'sem erro') || ', blocos intactos' || E'\n';

    -- 3d. delete com outra conta: 42501.
    v_state := NULL;
    BEGIN
      PERFORM public.form_responses_delete_for_account(v_other, v_form, NULL);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    v_r := v_r || CASE WHEN v_state = '42501'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3d. delete com outra conta: ' || COALESCE(v_state, 'sem erro') || E'\n';

    -- 3e. delete com id que não existe: zero apagadas.
    SELECT d.deleted_count INTO v_cnt
      FROM public.form_responses_delete_for_account(v_acct, v_form, ARRAY[gen_random_uuid()]) d
     LIMIT 1;
    v_r := v_r || CASE WHEN v_cnt = 0
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3e. delete de id inexistente apaga 0' || E'\n';

    -- 3f. parâmetro nulo: 22023.
    v_state := NULL;
    BEGIN
      PERFORM public.form_fields_replace_for_account(NULL, v_form, '[]'::jsonb);
    EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
    END;
    v_r := v_r || CASE WHEN v_state = '22023'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3f. conta nula: ' || COALESCE(v_state, 'sem erro') || E'\n';
  END IF;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'F4_113_TESTE_REVERTIDO\n%falhas: %', v_r, v_fail;
END;
$$;
