-- verify-119-accounts-privilege-guard.sql — conferência do X-1 da revisão de
-- segurança da SPEC 091. NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar `supabase/migrations/119_accounts_privilege_guard.sql`. Uma
-- consulta só. Roda os testes DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION: o Postgres desfaz tudo (usuário sintético, a conta dele,
-- as escritas e a troca de papel). O relatório vem na mensagem do erro, que
-- começa com `X1_119_TESTE_REVERTIDO`; cada linha começa com `ok` ou
-- `FALHA`, e a última diz quantas falharam. Depois de rodar, confira que
--   select count(*) from auth.users where email like 'zz-verify-119-%'
-- dá 0.
--
-- Cria um usuário SINTÉTICO (o trigger de cadastro dá a ele uma conta
-- própria, S, da qual é owner). Nenhuma conta real é tocada: todas as
-- escritas são na S. Não há exclusão no teste (a exceção final desfaz o
-- cadastro); por isso a lição do verify-115 (apagar S antes do login) não
-- se aplica aqui.
--
-- Cobre:
--   1. trigger presente e ligado, função INVOKER, EXECUTE fechado;
--   2. como `authenticated` com o JWT do owner de S (a policy
--      `accounts_update` deixa passar): cada uma das 7 colunas protegidas é
--      recusada com insufficient_privilege, sem mudar a linha;
--   3. como `authenticated`: `name` e `default_currency` (o que o app grava
--      pela sessão) seguem gravando, 1 linha;
--   4. como `service_role`: bloqueio e `evolution_instance_limit` gravam
--      (console e rotas do servidor);
--   5. como postgres (SQL Editor, funções DEFINER): `owner_user_id` grava.

DO $$
DECLARE
  v_syn    UUID;
  v_s      UUID;
  v_col    TEXT;
  v_sql    TEXT;
  v_n      INTEGER;
  v_before TEXT;
  v_after  TEXT;
  v_msg    TEXT;
  v_r      TEXT := '';
  v_fail   INT;
  v_cols   TEXT[] := ARRAY['id', 'created_at', 'owner_user_id', 'blocked_at',
                           'blocked_reason', 'blocked_by', 'evolution_instance_limit'];
  v_sets   TEXT[] := ARRAY[
    'id = gen_random_uuid()',
    'created_at = created_at - interval ''1 day''',
    'owner_user_id = gen_random_uuid()',
    'blocked_at = now()',
    'blocked_reason = ''zz-119''',
    'blocked_by = ''zz-119''',
    -- CHECK 0..50 (056): troca para outro valor válido.
    'evolution_instance_limit = CASE WHEN COALESCE(evolution_instance_limit, 0) >= 50 THEN 0 ELSE COALESCE(evolution_instance_limit, 0) + 1 END'
  ];
  v_i      INT;
BEGIN
  -- ---------- 1) estrutura ----------
  v_r := v_r || CASE WHEN EXISTS (SELECT 1 FROM pg_trigger t
                                   WHERE t.tgrelid = 'public.accounts'::regclass
                                     AND t.tgname = 'enforce_account_privilege_columns'
                                     AND t.tgenabled = 'O')
                      AND NOT (SELECT prosecdef FROM pg_proc
                                WHERE oid = 'public.enforce_account_privilege_columns()'::regprocedure)
                      AND NOT has_function_privilege('authenticated', 'public.enforce_account_privilege_columns()', 'EXECUTE')
                      AND NOT has_function_privilege('anon', 'public.enforce_account_privilege_columns()', 'EXECUTE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1a. trigger ligado em accounts, funcao INVOKER, EXECUTE fechado' || E'\n';

  -- ---------- Dados: usuário sintético e a conta S dele ----------
  v_syn := gen_random_uuid();
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  VALUES (v_syn, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'zz-verify-119-' || v_syn || '@example.invalid', '', now(), now(), now(),
          '{}'::jsonb, '{}'::jsonb);
  SELECT a.id INTO v_s FROM accounts a WHERE a.owner_user_id = v_syn;
  IF v_s IS NULL THEN
    RAISE EXCEPTION 'X1_119_TESTE_ABORTADO o trigger de cadastro nao criou a conta do usuario sintetico';
  END IF;

  -- Sessão do navegador do owner de S (o que o supabase-js manda).
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_syn, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_syn::text, true);

  -- ---------- 2) colunas protegidas recusadas para authenticated ----------
  SELECT row_to_json(a)::text INTO v_before FROM accounts a WHERE a.id = v_s;
  FOR v_i IN 1 .. array_length(v_cols, 1) LOOP
    v_col := v_cols[v_i];
    v_sql := format('UPDATE public.accounts SET %s WHERE id = $1', v_sets[v_i]);
    BEGIN
      SET LOCAL ROLE authenticated;
      EXECUTE v_sql USING v_s;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      RESET ROLE;
      v_r := v_r || format('FALHA 2a. authenticated mudou accounts.%s (%s linha[s])', v_col, v_n) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || CASE WHEN v_msg LIKE '%accounts.' || v_col || ' %' THEN 'ok   ' ELSE 'FALHA' END
            || format(' 2a. authenticated barrado em accounts.%s (%s)', v_col, v_msg) || E'\n';
    WHEN OTHERS THEN
      -- Outro erro (CHECK, FK) = a guarda não disparou antes.
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || format('FALHA 2a. accounts.%s caiu em outro erro, nao na guarda: %s', v_col, v_msg) || E'\n';
    END;
  END LOOP;
  SELECT row_to_json(a)::text INTO v_after FROM accounts a WHERE a.id = v_s;
  v_r := v_r || CASE WHEN v_before = v_after THEN 'ok   ' ELSE 'FALHA' END
        || ' 2b. a linha da conta S nao mudou depois das 7 tentativas' || E'\n';

  -- ---------- 3) o que o app grava pela sessão segue gravando ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.accounts SET name = 'zz-119 nome novo' WHERE id = v_s;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 3a. authenticated renomeia a conta (PATCH /api/account): %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3a. authenticated nao conseguiu renomear a conta: ' || v_msg || E'\n';
  END;
  BEGIN
    SET LOCAL ROLE authenticated;
    UPDATE public.accounts
       SET default_currency = CASE WHEN default_currency = 'USD' THEN 'BRL' ELSE 'USD' END
     WHERE id = v_s;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 3b. authenticated troca a moeda padrao (Configuracoes > Negocios): %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 3b. authenticated nao conseguiu trocar a moeda: ' || v_msg || E'\n';
  END;

  -- ---------- 4) service_role (console, rotas do servidor) livre ----------
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  BEGIN
    SET LOCAL ROLE service_role;
    UPDATE public.accounts
       SET blocked_at = now(), blocked_reason = 'zz-119', blocked_by = 'zz-119',
           evolution_instance_limit = CASE WHEN COALESCE(evolution_instance_limit, 0) >= 50 THEN 0
                                           ELSE COALESCE(evolution_instance_limit, 0) + 1 END
     WHERE id = v_s;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 4a. service_role bloqueia e muda o limite de instancias: %s linha (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4a. service_role barrado: ' || v_msg || E'\n';
  END;

  -- ---------- 5) postgres (SQL Editor; funções DEFINER como transfer_account_ownership) ----------
  BEGIN
    UPDATE public.accounts SET owner_user_id = owner_user_id, blocked_at = NULL WHERE id = v_s;
    UPDATE public.accounts SET created_at = created_at - interval '1 second' WHERE id = v_s;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5a. %s (dono das funcoes DEFINER) muda coluna protegida: %s linha (esperado 1)', current_user, v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    v_r := v_r || 'FALHA 5a. postgres barrado: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'X1_119_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
