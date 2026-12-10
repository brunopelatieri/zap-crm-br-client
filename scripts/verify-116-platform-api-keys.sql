-- verify-116-platform-api-keys.sql — conferência da migração 116 (SPEC 091
-- F4a, chaves de API de plataforma). NÃO é migração.
--
-- Para o SQL Editor do `vn`. Rode DEPOIS de aplicar
-- `supabase/migrations/116_platform_api_keys.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (as linhas de teste de `platform_api_keys`). O
-- relatório vem na mensagem do erro, que começa com `F4A_116_TESTE_REVERTIDO`;
-- cada linha começa com `ok` ou `FALHA`, e a última diz quantas falharam.
-- Esperado: todas `ok` e `falhas: 0`. Depois, confira que
--   select count(*) from platform_api_keys where name like 'zz-116-%'
-- é 0.

DO $$
DECLARE
  v_r      TEXT := '';
  v_fail   INT;
  v_tbl    TEXT := 'public.platform_api_keys';
  v_ok     BOOLEAN;
  v_n      BIGINT;
  v_role   TEXT;
  v_priv   TEXT;
  v_hash   TEXT := repeat('a', 64);
  v_prefix TEXT := 'zapcrm_platform_AbCd12_-';
BEGIN
  -- ---------- 1) estrutura ----------
  v_r := v_r || CASE WHEN to_regclass(v_tbl) IS NOT NULL
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1a. tabela platform_api_keys existe' || E'\n';

  SELECT c.relrowsecurity INTO v_ok
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname = 'platform_api_keys';
  v_r := v_r || CASE WHEN v_ok THEN 'ok   ' ELSE 'FALHA' END
               || ' 1b. RLS ligada' || E'\n';

  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'platform_api_keys';
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
               || ' 1c. nenhuma policy (' || v_n || ')' || E'\n';

  SELECT count(*) INTO v_n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'platform_api_keys'
     AND column_name IN ('key_hash', 'key_prefix', 'scopes', 'created_by',
                         'created_by_email', 'last_used_at', 'revoked_at', 'revoked_by');
  v_r := v_r || CASE WHEN v_n = 8 THEN 'ok   ' ELSE 'FALHA' END
               || ' 1d. colunas da SPEC presentes (' || v_n || '/8)' || E'\n';

  SELECT count(*) INTO v_n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'platform_api_keys'
     AND column_name IN ('key', 'secret', 'plaintext', 'account_id');
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
               || ' 1e. sem coluna de segredo em texto nem account_id' || E'\n';

  -- ---------- 2) privilégios ----------
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    v_ok := true;
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(v_role, v_tbl, v_priv) THEN
        v_ok := false;
      END IF;
    END LOOP;
    v_r := v_r || CASE WHEN v_ok THEN 'ok   ' ELSE 'FALHA' END
                 || ' 2. ' || v_role || ' sem nenhum privilégio na tabela' || E'\n';
  END LOOP;

  v_r := v_r || CASE WHEN has_table_privilege('service_role', v_tbl, 'SELECT')
                      AND has_table_privilege('service_role', v_tbl, 'INSERT')
                      AND has_table_privilege('service_role', v_tbl, 'UPDATE')
                 THEN 'ok   ' ELSE 'FALHA' END
               || ' 2c. service_role lê, cria e revoga' || E'\n';

  -- ---------- 3) comportamento (desfeito no fim) ----------
  INSERT INTO public.platform_api_keys
    (name, key_prefix, key_hash, scopes, created_by_email)
  VALUES ('zz-116-valida', v_prefix, v_hash,
          ARRAY['platform:read', 'platform:accounts:write'], 'zz@test.local');
  v_r := v_r || 'ok    3a. chave válida (read + accounts:write) entra' || E'\n';

  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-116-delete', v_prefix, repeat('b', 64),
            ARRAY['platform:accounts:delete'], 'zz@test.local');
    v_r := v_r || 'FALHA 3b. escopo de exclusão foi aceito (A-19)' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3b. escopo de exclusão recusado (A-19)' || E'\n';
  END;

  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-116-vazia', v_prefix, repeat('c', 64), ARRAY[]::text[], 'zz@test.local');
    v_r := v_r || 'FALHA 3c. lista de escopos vazia foi aceita' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3c. lista de escopos vazia recusada' || E'\n';
  END;

  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-116-conta', v_prefix, repeat('d', 64), ARRAY['contacts:read'], 'zz@test.local');
    v_r := v_r || 'FALHA 3d. escopo de conta foi aceito' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3d. escopo de conta recusado' || E'\n';
  END;

  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-116-hash', v_prefix, 'zapcrm_platform_texto_puro', ARRAY['platform:read'], 'zz@test.local');
    v_r := v_r || 'FALHA 3e. hash fora do formato foi aceito (segredo em texto?)' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3e. hash fora do formato SHA-256 hex recusado' || E'\n';
  END;

  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-116-dup', v_prefix, v_hash, ARRAY['platform:read'], 'zz@test.local');
    v_r := v_r || 'FALHA 3f. hash repetido foi aceito' || E'\n';
  EXCEPTION WHEN unique_violation THEN
    v_r := v_r || 'ok    3f. hash repetido recusado (UNIQUE)' || E'\n';
  END;

  BEGIN
    UPDATE public.platform_api_keys SET revoked_at = now()
     WHERE name = 'zz-116-valida';
    v_r := v_r || 'FALHA 3g. revogação sem autor foi aceita' || E'\n';
  EXCEPTION WHEN check_violation THEN
    v_r := v_r || 'ok    3g. revogação exige revoked_by' || E'\n';
  END;

  UPDATE public.platform_api_keys
     SET revoked_at = now(), revoked_by = 'console:zz@test.local'
   WHERE name = 'zz-116-valida';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
               || ' 3h. revogação com autor grava' || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'F4A_116_TESTE_REVERTIDO\n%falhas: %', v_r, v_fail;
END $$;
