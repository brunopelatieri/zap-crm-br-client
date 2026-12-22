-- verify-122-anon-write-privileges.sql — conferência da 122 (folga de privilégio
-- de `anon` em tabelas de `public`). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/122_anon_write_privileges_lockdown.sql` (rodar
-- ANTES mostra as FALHAs que a 122 corrige). Uma consulta só. Roda os testes
-- DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o Postgres desfaz
-- tudo (usuários sintéticos, contas, perfis, etiqueta e as escritas). O
-- relatório vem na mensagem do erro, que começa com `M122_TESTE_REVERTIDO`;
-- cada linha começa com `ok` ou `FALHA`, e a última diz quantas falharam.
-- Depois de rodar, confira que
--   select count(*) from auth.users where email like 'zz-verify-122-%'
-- dá 0.
--
-- Cria usuários SINTÉTICOS: `B` (dono da conta SB, o "usuário legítimo") e
-- `C` (para provar que o cadastro segue criando conta + perfil). Nenhuma
-- conta real é tocada. As tentativas de `anon` miram só as linhas de B.
-- TRUNCATE e TRIGGER de `anon` são conferidos pelo CATÁLOGO
-- (has_table_privilege), nunca executados: um TRUNCATE de teste num banco
-- sem backup não vale o risco, mesmo dentro de uma transação que reverte.
--
-- Cobre:
--   1. catálogo: nenhuma tabela de public dá INSERT/UPDATE/DELETE/TRUNCATE/
--      TRIGGER a anon (tabela ou coluna); profiles em particular; anon
--      mantém SELECT em plans (catálogo) e EXECUTE em peek_invitation;
--      authenticated mantém SELECT/UPDATE em profiles e CRUD em tags;
--      service_role mantém tudo em profiles;
--   2. anon NÃO faz UPDATE em profiles: com o JWT vazio e com claims forjadas
--      `sub = B` (defesa em profundidade). Antes da 122 a recusa já vinha de
--      outra camada (`permission denied for function is_account_member`, da
--      090); a 122 a move para o privilégio de tabela, independente de policy.
--      Por isso o teste exige `permission denied for table profiles`, não
--      qualquer 42501;
--   3. anon NÃO faz INSERT/DELETE em tabela de negócio (tags) nem INSERT/
--      UPDATE/DELETE em profiles;
--   4. regressão: authenticated edita o próprio full_name (1 linha);
--      account_role e account_id seguem barrados pelo trigger 034/069;
--   5. regressão: authenticated segue com CRUD numa tabela de negócio (tags,
--      pela RLS de admin da própria conta);
--   6. o cadastro segue de pé (handle_new_user): C nasce com conta e perfil
--      owner;
--   7. service_role segue lendo e escrevendo perfil.

DO $$
DECLARE
  v_b      UUID := gen_random_uuid();
  v_c      UUID := gen_random_uuid();
  v_sb     UUID;
  v_n      INTEGER;
  v_msg    TEXT;
  v_role   TEXT;
  v_name   TEXT;
  v_tag    UUID;
  v_r      TEXT := '';
  v_fail   INT;
  v_bad    TEXT;
  v_cnt    INTEGER;
BEGIN
  -- ---------- 1) catálogo ----------
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
     AND (has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
       OR has_any_column_privilege('anon', c.oid, 'INSERT')
       OR has_any_column_privilege('anon', c.oid, 'UPDATE'));
  v_r := v_r || CASE WHEN v_bad IS NULL THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. nenhuma tabela de public da escrita/TRUNCATE/TRIGGER a anon'
        || COALESCE(' — ainda dao: ' || v_bad, '') || E'\n';

  v_r := v_r || CASE WHEN NOT has_table_privilege('anon', 'public.profiles', 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
                      AND NOT has_any_column_privilege('anon', 'public.profiles', 'UPDATE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1b. profiles: anon sem INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER (tabela e coluna)' || E'\n';

  v_r := v_r || CASE WHEN has_table_privilege('authenticated', 'public.profiles', 'SELECT')
                      AND has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
                      AND has_table_privilege('service_role', 'public.profiles', 'SELECT')
                      AND has_table_privilege('service_role', 'public.profiles', 'INSERT')
                      AND has_table_privilege('service_role', 'public.profiles', 'UPDATE')
                      AND has_table_privilege('service_role', 'public.profiles', 'DELETE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1c. profiles: authenticated com SELECT e UPDATE; service_role com SELECT/INSERT/UPDATE/DELETE' || E'\n';

  v_r := v_r || CASE WHEN has_table_privilege('anon', 'public.plans', 'SELECT')
                      AND has_function_privilege('anon', 'public.peek_invitation(text)', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1d. anon mantem o que e legitimamente anonimo: SELECT em plans (catalogo) e EXECUTE em peek_invitation' || E'\n';

  v_r := v_r || CASE WHEN has_table_privilege('authenticated', 'public.tags', 'INSERT')
                      AND has_table_privilege('authenticated', 'public.tags', 'UPDATE')
                      AND has_table_privilege('authenticated', 'public.tags', 'DELETE')
                      AND has_table_privilege('authenticated', 'public.contacts', 'INSERT')
                      AND has_table_privilege('authenticated', 'public.messages', 'INSERT')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1e. authenticated segue com INSERT/UPDATE/DELETE nas tabelas de negocio (tags, contacts, messages)' || E'\n';

  -- ---------- Dados: B (usuário legítimo) e C (cadastro) ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-122-' || v_b || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT a.id INTO v_sb FROM accounts a WHERE a.owner_user_id = v_b;
  IF v_sb IS NULL THEN
    RAISE EXCEPTION 'M122_TESTE_ABORTADO o trigger de cadastro nao criou a conta do usuario B';
  END IF;
  INSERT INTO public.tags (account_id, user_id, name)
  VALUES (v_sb, v_b, 'zz-122 etiqueta') RETURNING id INTO v_tag;

  -- ---------- 2) anon NAO faz UPDATE em profiles ----------
  -- 2a. JWT vazio: a RLS (auth.uid() = user_id) já dava zero linhas, mas o
  -- privilégio de tabela agora recusa antes (permission denied for table).
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  BEGIN
    SET LOCAL ROLE anon;
    UPDATE public.profiles SET full_name = 'zz-122 anon' WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 2a. anon (sem sub) executou UPDATE em profiles sem erro de privilegio (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table profiles%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 2a. anon (sem sub) barrado no UPDATE de profiles: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2a. o UPDATE de anon caiu em outro erro: ' || v_msg || E'\n';
  END;

  -- 2b. Claims forjadas (`sub` = B). Num banco real o PostgREST só monta
  -- claims de JWT verificado, e o JWT anônimo não traz `sub`; este é o
  -- cenário de defesa em profundidade. ANTES da 122 a recusa vem de outra
  -- camada (a policy de SELECT chama is_account_member, e a 090 tirou o
  -- EXECUTE de anon: `permission denied for function`), o que faz o teste
  -- acusar FALHA por design: a 122 põe a recusa na camada do privilégio de
  -- tabela, que não depende de nenhuma policy nem predicado.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_b, 'role', 'anon')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_b::text, true);
  BEGIN
    SET LOCAL ROLE anon;
    UPDATE public.profiles SET full_name = 'zz-122 anon forjado' WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 2b. anon com sub forjado alterou profiles (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table profiles%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 2b. anon com sub forjado barrado no UPDATE de profiles: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2b. o UPDATE de anon (sub forjado) caiu em outro erro: ' || v_msg || E'\n';
  END;
  SELECT p.full_name INTO v_name FROM profiles p WHERE p.user_id = v_b;
  v_r := v_r || CASE WHEN v_name IS DISTINCT FROM 'zz-122 anon' AND v_name IS DISTINCT FROM 'zz-122 anon forjado' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2c. o perfil de B nao foi alterado por anon: full_name = %L', v_name) || E'\n';

  -- ---------- 3) anon NAO faz INSERT/DELETE (profiles e tabela de negocio) ----------
  BEGIN
    SET LOCAL ROLE anon;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    VALUES (gen_random_uuid(), 'zz-122', 'zz-verify-122-x@example.invalid', v_sb, 'owner');
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. anon inseriu em profiles' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table profiles%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 3a. anon barrado no INSERT em profiles: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. o INSERT de anon em profiles caiu em outro erro: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE anon;
    DELETE FROM public.profiles WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 3b. anon executou DELETE em profiles sem erro de privilegio (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table profiles%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 3b. anon barrado no DELETE em profiles: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3b. o DELETE de anon em profiles caiu em outro erro: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE anon;
    INSERT INTO public.tags (account_id, user_id, name) VALUES (v_sb, v_b, 'zz-122 anon');
    RESET ROLE;
    v_r := v_r || 'FALHA 3c. anon inseriu em tags' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table tags%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 3c. anon barrado no INSERT em tags: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3c. o INSERT de anon em tags caiu em outro erro: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE anon;
    DELETE FROM public.tags WHERE id = v_tag;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 3d. anon executou DELETE em tags sem erro de privilegio (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table tags%' THEN 'ok   ' ELSE 'FALHA' END
          || ' 3d. anon barrado no DELETE em tags: ' || v_msg || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3d. o DELETE de anon em tags caiu em outro erro: ' || v_msg || E'\n';
  END;
  SELECT count(*) INTO v_n FROM public.tags WHERE id = v_tag;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 3e. a etiqueta de B segue la: %s (esperado 1)', v_n) || E'\n';

  -- anon ainda LE o catálogo (sem erro): é o uso anônimo legítimo.
  BEGIN
    SET LOCAL ROLE anon;
    SELECT count(*) INTO v_n FROM public.plans;
    RESET ROLE;
    v_r := v_r || 'ok    3f. anon le plans sem erro (catalogo publico), ' || v_n || ' linha(s)' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3f. anon nao consegue ler plans: ' || v_msg || E'\n';
  END;

  -- ---------- 4) regressão do UPDATE de profiles (034/069) ----------
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_b::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET full_name = 'zz-122 nome novo' WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 4a. authenticated edita o proprio full_name (profile-form): %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4a. authenticated nao conseguiu editar o proprio perfil: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET account_role = 'admin' WHERE user_id = v_b;
    RESET ROLE;
    v_r := v_r || 'FALHA 4b. authenticated mudou o proprio account_role' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    4b. account_role segue barrado pelo trigger no UPDATE' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4b. o UPDATE de account_role caiu em outro erro: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET account_id = gen_random_uuid() WHERE user_id = v_b;
    RESET ROLE;
    v_r := v_r || 'FALHA 4c. authenticated mudou o proprio account_id' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    4c. account_id segue barrado pelo trigger no UPDATE' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    -- uuid aleatório pode cair na FK antes do trigger; o que importa é não passar
    v_r := v_r || CASE WHEN SQLSTATE IN ('23503') THEN 'ok   ' ELSE 'FALHA' END
          || ' 4c. o UPDATE de account_id nao passou (' || SQLSTATE || '): ' || v_msg || E'\n';
  END;
  SELECT p.account_role::text, p.full_name INTO v_role, v_name FROM profiles p WHERE p.user_id = v_b;
  v_r := v_r || CASE WHEN v_role = 'owner' AND v_name = 'zz-122 nome novo' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4d. B continua owner de SB e com o nome novo: %s / %s', v_role, v_name) || E'\n';

  -- ---------- 5) regressão: authenticated segue com CRUD em tabela de negócio ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.tags SET name = 'zz-122 etiqueta 2' WHERE id = v_tag;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5a. authenticated (admin da conta) edita etiqueta propria: %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5a. authenticated nao editou a etiqueta: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.tags (account_id, user_id, name) VALUES (v_sb, v_b, 'zz-122 etiqueta nova');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    DELETE FROM public.tags WHERE account_id = v_sb AND name = 'zz-122 etiqueta nova';
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || ' 5b. authenticated insere e apaga etiqueta na propria conta' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5b. authenticated nao inseriu/apagou etiqueta: ' || v_msg || E'\n';
  END;

  -- ---------- 6) o cadastro segue de pé ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-122-' || v_c || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT p.account_role::text INTO v_role
    FROM profiles p JOIN accounts a ON a.id = p.account_id AND a.owner_user_id = v_c
   WHERE p.user_id = v_c;
  v_r := v_r || CASE WHEN v_role = 'owner' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6a. cadastro novo (handle_new_user) cria conta + perfil owner: %s (esperado owner)', COALESCE(v_role, '(sem perfil)')) || E'\n';

  -- ---------- 7) service_role segue operando em profiles ----------
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  BEGIN
    SET LOCAL ROLE service_role;
    UPDATE public.profiles SET full_name = 'zz-122 service' WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    SELECT count(*) INTO v_cnt FROM public.profiles WHERE user_id = v_b;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 AND v_cnt = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 7a. service_role le e atualiza perfil: UPDATE %s linha(s), SELECT %s (esperado 1 e 1)', v_n, v_cnt) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 7a. service_role barrado: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'M122_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
