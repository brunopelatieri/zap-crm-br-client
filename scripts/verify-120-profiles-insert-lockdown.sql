-- verify-120-profiles-insert-lockdown.sql — conferência do M-1 da revisão de
-- segurança da SPEC 091. NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/120_profiles_insert_lockdown.sql`. Uma
-- consulta só. Roda os testes DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION: o Postgres desfaz tudo (usuários sintéticos, as contas e
-- perfis deles, as escritas e a troca de papel). O relatório vem na mensagem
-- do erro, que começa com `M1_120_TESTE_REVERTIDO`; cada linha começa com
-- `ok` ou `FALHA`, e a última diz quantas falharam. Depois de rodar,
-- confira que
--   select count(*) from auth.users where email like 'zz-verify-120-%'
-- dá 0.
--
-- Cria usuários SINTÉTICOS: `A` (o atacante: login SEM linha em profiles,
-- obtida apagando a que o cadastro criou), `B` (a vítima, dona da conta SB) e
-- `C` (para provar que o cadastro segue criando conta + perfil). Nenhuma
-- conta real é tocada. Não há exclusão de conta: a exceção final desfaz tudo.
--
-- Cobre:
--   1. a policy `profiles_insert` é WITH CHECK (false), é a única de INSERT,
--      não há policy de DELETE; anon/authenticated sem INSERT, DELETE,
--      TRUNCATE, TRIGGER; authenticated mantém SELECT e UPDATE;
--   2. o ataque do M-1: A (sem perfil), como `authenticated` com o JWT dele,
--      tenta inserir { account_id: SB, account_role: 'owner' } e a versão com
--      a PRÓPRIA conta: as duas recusadas (insufficient_privilege), nenhuma
--      linha criada, e A não passa a ser membro de SB;
--   3. upsert (INSERT ... ON CONFLICT DO UPDATE) também recusado;
--   4. DELETE do próprio perfil como authenticated: recusado, perfil de B
--      intacto;
--   5. regressão do UPDATE: authenticated edita o próprio full_name (1
--      linha), mas account_role/account_id/blocked_at seguem barrados pelo
--      trigger 034/069;
--   6. o cadastro segue de pé (handle_new_user): C nasce com conta e perfil
--      owner;
--   7. service_role e postgres seguem inserindo perfil.

DO $$
DECLARE
  v_a      UUID := gen_random_uuid();
  v_b      UUID := gen_random_uuid();
  v_c      UUID := gen_random_uuid();
  v_sb     UUID;
  v_sa     UUID;   -- conta que o cadastro deu a A
  v_n      INTEGER;
  v_msg    TEXT;
  v_role   TEXT;
  v_name   TEXT;
  v_r      TEXT := '';
  v_fail   INT;
  v_u      UUID;
BEGIN
  -- ---------- 1) estrutura e privilégios ----------
  v_r := v_r || CASE WHEN (SELECT count(*) FROM pg_policies
                            WHERE schemaname = 'public' AND tablename = 'profiles'
                              AND cmd IN ('INSERT', 'ALL')) = 1
                      AND EXISTS (SELECT 1 FROM pg_policies
                                   WHERE schemaname = 'public' AND tablename = 'profiles'
                                     AND policyname = 'profiles_insert' AND cmd = 'INSERT'
                                     AND with_check = 'false')
                      AND NOT EXISTS (SELECT 1 FROM pg_policies
                                       WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'DELETE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. profiles_insert e a unica policy de INSERT e e WITH CHECK (false); nenhuma de DELETE' || E'\n';
  v_r := v_r || CASE WHEN NOT has_table_privilege('anon', 'public.profiles', 'INSERT, DELETE, TRUNCATE, TRIGGER')
                      AND NOT has_table_privilege('authenticated', 'public.profiles', 'INSERT, DELETE, TRUNCATE, TRIGGER')
                      AND NOT has_any_column_privilege('anon', 'public.profiles', 'INSERT')
                      AND NOT has_any_column_privilege('authenticated', 'public.profiles', 'INSERT')
                      AND has_table_privilege('authenticated', 'public.profiles', 'SELECT')
                      AND has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
                      AND has_table_privilege('service_role', 'public.profiles', 'INSERT')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1b. anon/authenticated sem INSERT, DELETE, TRUNCATE, TRIGGER; authenticated com SELECT e UPDATE; service_role com INSERT' || E'\n';

  -- ---------- Dados: A (atacante), B (vítima), C (cadastro) ----------
  FOREACH v_u IN ARRAY ARRAY[v_a, v_b] LOOP
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                            email_confirmed_at, created_at, updated_at,
                            raw_app_meta_data, raw_user_meta_data)
    VALUES (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'zz-verify-120-' || v_u || '@example.invalid', '', now(), now(), now(),
            '{}'::jsonb, '{}'::jsonb);
  END LOOP;
  SELECT a.id INTO v_sb FROM accounts a WHERE a.owner_user_id = v_b;
  IF v_sb IS NULL THEN
    RAISE EXCEPTION 'M1_120_TESTE_ABORTADO o trigger de cadastro nao criou a conta do usuario B';
  END IF;

  SELECT a.id INTO v_sa FROM accounts a WHERE a.owner_user_id = v_a;

  -- A passa a ser um login SEM linha em profiles (o que o `EXCEPTION WHEN
  -- OTHERS` do handle_new_user pode produzir). A conta que o cadastro deu a
  -- A fica órfã de perfil; tudo é desfeito no fim.
  DELETE FROM profiles WHERE user_id = v_a;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'M1_120_TESTE_ABORTADO nao consegui deixar A sem perfil (% linhas apagadas)', v_n;
  END IF;

  -- ---------- 2) o ataque do M-1: A insere perfil de owner na conta de B ----------
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_a::text, true);

  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    VALUES (v_a, 'zz-120 atacante', 'zz-verify-120-a@example.invalid', v_sb, 'owner');
    RESET ROLE;
    v_r := v_r || 'FALHA 2a. A (sem perfil) inseriu perfil owner na conta alheia SB' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    2a. A barrado ao inserir perfil owner na conta alheia (insufficient_privilege)' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2a. o INSERT caiu em outro erro, nao no 42501: ' || v_msg || E'\n';
  END;

  -- A mesma coisa com a conta que A "teria" (a que o cadastro criou): também
  -- recusada, porque ninguém insere pela sessão.
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    VALUES (v_a, 'zz-120 atacante', 'zz-verify-120-a@example.invalid', v_sa, 'owner');
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || format('FALHA 2b. A inseriu perfil na propria conta (%s linha[s])', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    2b. A barrado ao inserir perfil na propria conta' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 2b. o INSERT caiu em outro erro, nao no 42501: ' || v_msg || E'\n';
  END;

  SELECT count(*) INTO v_n FROM profiles WHERE user_id = v_a;
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2c. A segue sem perfil: %s linha (esperado 0)', v_n) || E'\n';
  SELECT count(*) INTO v_n FROM profiles WHERE account_id = v_sb;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 2d. a conta SB segue com 1 membro (B): %s (esperado 1)', v_n) || E'\n';

  -- ---------- 3) upsert também recusado ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    VALUES (v_a, 'zz-120', 'zz-verify-120-a@example.invalid', v_sb, 'owner')
    ON CONFLICT (user_id) DO UPDATE SET account_id = EXCLUDED.account_id, account_role = EXCLUDED.account_role;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. upsert de perfil owner na conta alheia passou' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    3a. upsert (ON CONFLICT DO UPDATE) barrado' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. o upsert caiu em outro erro, nao no 42501: ' || v_msg || E'\n';
  END;

  -- ---------- 4) DELETE do próprio perfil como authenticated ----------
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_b, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_b::text, true);
  BEGIN
    SET LOCAL ROLE authenticated;
    DELETE FROM public.profiles WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 4a. DELETE do proprio perfil nao apagou nada: %s linha (esperado 0 ou erro)', v_n) || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    4a. DELETE do proprio perfil barrado (insufficient_privilege)' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4a. o DELETE caiu em outro erro: ' || v_msg || E'\n';
  END;
  SELECT count(*) INTO v_n FROM profiles WHERE user_id = v_b;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 4b. o perfil de B segue la: %s (esperado 1)', v_n) || E'\n';

  -- ---------- 5) regressão do UPDATE (034/069) ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET full_name = 'zz-120 nome novo' WHERE user_id = v_b;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5a. authenticated edita o proprio full_name (profile-form): %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5a. authenticated nao conseguiu editar o proprio perfil: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET account_role = 'admin' WHERE user_id = v_b;
    RESET ROLE;
    v_r := v_r || 'FALHA 5b. authenticated mudou o proprio account_role' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    5b. account_role segue barrado pelo trigger no UPDATE' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5b. o UPDATE de account_role caiu em outro erro: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.profiles SET account_id = v_sa WHERE user_id = v_b;
    RESET ROLE;
    v_r := v_r || 'FALHA 5c. authenticated mudou o proprio account_id' || E'\n';
  EXCEPTION WHEN insufficient_privilege THEN
    RESET ROLE;
    v_r := v_r || 'ok    5c. account_id segue barrado pelo trigger no UPDATE' || E'\n';
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5c. o UPDATE de account_id caiu em outro erro: ' || v_msg || E'\n';
  END;
  SELECT p.account_role::text, p.full_name INTO v_role, v_name FROM profiles p WHERE p.user_id = v_b;
  v_r := v_r || CASE WHEN v_role = 'owner' AND v_name = 'zz-120 nome novo' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5d. B continua owner de SB e com o nome novo: %s / %s', v_role, v_name) || E'\n';

  -- ---------- 6) o cadastro segue de pé ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-120-' || v_c || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT p.account_role::text INTO v_role
    FROM profiles p JOIN accounts a ON a.id = p.account_id AND a.owner_user_id = v_c
   WHERE p.user_id = v_c;
  v_r := v_r || CASE WHEN v_role = 'owner' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6a. cadastro novo (handle_new_user) cria conta + perfil owner: %s (esperado owner)', COALESCE(v_role, '(sem perfil)')) || E'\n';

  -- ---------- 7) service_role e postgres seguem inserindo ----------
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN
    SET LOCAL ROLE service_role;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    SELECT v_a, 'zz-120 service', 'zz-verify-120-a@example.invalid', a.id, 'owner'
      FROM public.accounts a WHERE a.owner_user_id = v_a;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 7a. service_role insere perfil: %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 7a. service_role barrado: ' || v_msg || E'\n';
  END;
  BEGIN
    DELETE FROM profiles WHERE user_id = v_a;
    INSERT INTO public.profiles (user_id, full_name, email, account_id, account_role)
    SELECT v_a, 'zz-120 postgres', 'zz-verify-120-a@example.invalid', a.id, 'owner'
      FROM public.accounts a WHERE a.owner_user_id = v_a;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 7b. %s (dono da tabela e das funcoes DEFINER) insere perfil: %s linha (esperado 1)', current_user, v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 7b. o dono da tabela foi barrado: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'M1_120_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
