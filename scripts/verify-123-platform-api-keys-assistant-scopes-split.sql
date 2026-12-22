-- verify-123-platform-api-keys-assistant-scopes-split.sql — conferência do
-- F4B-5 (divisão de `platform:assistant:write`). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do `vn`. Rode DEPOIS de aplicar
-- `supabase/migrations/123_platform_api_keys_assistant_scopes_split.sql`.
-- Uma consulta só; roda os testes DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION (o Postgres desfaz tudo). O relatório vem na mensagem do
-- erro, que começa com `F4B5_123_TESTE_REVERTIDO`; cada linha começa com `ok`
-- ou `FALHA`, e a última diz quantas falharam. Depois de rodar, confira que
--   select count(*) from platform_api_keys where name like 'zz-verify-123-%'
-- dá 0.
--
-- Cobre: (1) o CHECK novo aceita os cinco escopos e NÃO aceita o `write`
-- antigo nem escopo de exclusão nem lista vazia; (2) uma chave com os dois
-- escopos novos e a mesma expressão do UPDATE da 123 convertendo `write` em
-- `content` + `config` sem duplicata.

DO $$
DECLARE
  v_report text := '';
  v_fail   int  := 0;
  v_n      int  := 0;
  v_scopes text[];

BEGIN
  -- 1. definição do CHECK
  SELECT pg_get_constraintdef(c.oid) INTO v_report
  FROM pg_constraint c
  WHERE c.conrelid = 'public.platform_api_keys'::regclass
    AND c.conname = 'platform_api_keys_scopes_check';
  IF v_report LIKE '%platform:assistant:content%'
     AND v_report LIKE '%platform:assistant:config%'
     AND v_report NOT LIKE '%platform:assistant:write%' THEN
    v_report := E'ok   CHECK tem content e config e não tem o write antigo\n';
  ELSE
    v_report := E'FALHA CHECK inesperado\n';
    v_fail := v_fail + 1;
  END IF;

  -- 2. aceita cada escopo novo
  FOR v_scopes IN
    SELECT s FROM (VALUES
      (ARRAY['platform:assistant:content']),
      (ARRAY['platform:assistant:config']),
      (ARRAY['platform:assistant:read','platform:assistant:content','platform:assistant:config']),
      (ARRAY['platform:read','platform:accounts:write'])
    ) t(s)
  LOOP
    v_n := v_n + 1;
    BEGIN
      INSERT INTO public.platform_api_keys
        (name, key_prefix, key_hash, scopes, created_by_email)
      VALUES
        ('zz-verify-123-' || v_n, 'zapcrm_platform_AAAAAAA' || v_n,
         lpad(to_hex(v_n), 64, '0'), v_scopes, 'zz-verify@example.com');
      v_report := v_report || format(E'ok   aceita %s\n', v_scopes);
    EXCEPTION WHEN OTHERS THEN
      v_report := v_report || format(E'FALHA recusou %s: %s\n', v_scopes, SQLERRM);
      v_fail := v_fail + 1;
    END;
  END LOOP;

  -- 3. recusa o write antigo, exclusão e lista vazia
  FOR v_scopes IN
    SELECT s FROM (VALUES
      (ARRAY['platform:assistant:write']),
      (ARRAY['platform:assistant:content','platform:assistant:write']),
      (ARRAY['platform:assistant:delete']),
      (ARRAY['platform:assistant'])
    ) t(s)
  LOOP
    v_n := v_n + 1;
    BEGIN
      INSERT INTO public.platform_api_keys
        (name, key_prefix, key_hash, scopes, created_by_email)
      VALUES
        ('zz-verify-123-' || v_n, 'zapcrm_platform_BBBBBBB' || v_n,
         lpad(to_hex(v_n + 100), 64, '0'), v_scopes, 'zz-verify@example.com');
      v_report := v_report || format(E'FALHA aceitou %s\n', v_scopes);
      v_fail := v_fail + 1;
    EXCEPTION WHEN check_violation THEN
      v_report := v_report || format(E'ok   recusa %s\n', v_scopes);
    END;
  END LOOP;

  -- lista vazia
  BEGIN
    INSERT INTO public.platform_api_keys
      (name, key_prefix, key_hash, scopes, created_by_email)
    VALUES ('zz-verify-123-vazio', 'zapcrm_platform_CCCCCCCC',
            lpad('ff', 64, '0'), ARRAY[]::text[], 'zz-verify@example.com');
    v_report := v_report || E'FALHA aceitou lista vazia\n';
    v_fail := v_fail + 1;
  EXCEPTION WHEN check_violation THEN
    v_report := v_report || E'ok   recusa lista vazia\n';
  END;

  -- 4. a expressão do UPDATE da 123 (legado → content + config, sem duplicata)
  SELECT array_agg(s ORDER BY s) INTO v_scopes
  FROM (
    SELECT DISTINCT unnest(
      array_remove(ARRAY['platform:assistant:read','platform:assistant:write','platform:assistant:content'],
                   'platform:assistant:write')
      || ARRAY['platform:assistant:content', 'platform:assistant:config']
    ) AS s
  ) u;
  IF v_scopes = ARRAY['platform:assistant:config','platform:assistant:content','platform:assistant:read'] THEN
    v_report := v_report || E'ok   conversão do legado sem duplicata\n';
  ELSE
    v_report := v_report || format(E'FALHA conversão do legado: %s\n', v_scopes);
    v_fail := v_fail + 1;
  END IF;

  RAISE EXCEPTION E'F4B5_123_TESTE_REVERTIDO\n%falhas: %', v_report, v_fail;
END $$;
