-- verify-109-api-idempotency-keys.sql — conferência da migração 109 (SPEC 090 F1,
-- M-11). NÃO é migração.
--
-- Para o SQL Editor do `vn`. Rode DEPOIS de aplicar
-- `supabase/migrations/109_api_idempotency_keys.sql`. Uma consulta só.
-- Roda os testes DENTRO de um bloco que sempre termina em RAISE EXCEPTION: o
-- Postgres desfaz tudo (as linhas de teste de `api_idempotency_keys`). O
-- relatório vem na mensagem do erro, que começa com `F1_109_TESTE_REVERTIDO`;
-- cada linha começa com `ok`, `FALHA` ou `info`, e a última diz quantas
-- falharam. Depois, confira que
--   select count(*) from api_idempotency_keys where idempotency_key like 'zz-109-%'
-- é 0.
--
-- Usa uma chave de API existente (qualquer uma, ativa ou não) só como alvo
-- da FK; nada é gravado nela. Sem chave de API no banco, os testes de
-- comportamento viram `info` e só os de estrutura e privilégio rodam.

DO $$
DECLARE
  v_key     UUID;
  v_h1      TEXT := repeat('a', 64);
  v_h2      TEXT := repeat('b', 64);
  v_out     TEXT;
  v_tok     UUID;
  v_tok2    UUID;
  v_status  INTEGER;
  v_body    JSONB;
  v_ok      BOOLEAN;
  v_n       BIGINT;
  v_r       TEXT := '';
  v_fail    INT;
  v_tbl     TEXT := 'public.api_idempotency_keys';
  v_fn_cl   TEXT := 'public.api_idempotency_claim(uuid,text,text,integer)';
  v_fn_co   TEXT := 'public.api_idempotency_complete(uuid,text,uuid,integer,jsonb)';
  v_fn_re   TEXT := 'public.api_idempotency_release(uuid,text,uuid)';
  v_fn      TEXT;
BEGIN
  -- ---------- 1) estrutura ----------
  v_r := v_r || CASE WHEN to_regclass(v_tbl) IS NOT NULL
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1a. tabela api_idempotency_keys existe' || E'\n';
  IF to_regclass(v_tbl) IS NULL THEN
    RAISE EXCEPTION 'F1_109_TESTE_ABORTADO a 109 nao foi aplicada';
  END IF;

  v_r := v_r || CASE WHEN (SELECT relrowsecurity FROM pg_class WHERE oid = v_tbl::regclass)
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1b. RLS ligada' || E'\n';
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'api_idempotency_keys';
  v_r := v_r || CASE WHEN v_n = 0
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1c. nenhuma policy (' || v_n || ')' || E'\n';

  v_r := v_r || CASE WHEN EXISTS (
                   SELECT 1 FROM pg_constraint
                    WHERE conrelid = v_tbl::regclass AND contype = 'u'
                      AND conname = 'api_idempotency_keys_unique')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1d. unico por (api_key_id, idempotency_key)' || E'\n';
  v_r := v_r || CASE WHEN EXISTS (
                   SELECT 1 FROM pg_constraint
                    WHERE conrelid = v_tbl::regclass AND contype = 'f'
                      AND confrelid = 'public.api_keys'::regclass AND confdeltype = 'c')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1e. FK para api_keys com ON DELETE CASCADE' || E'\n';
  v_r := v_r || CASE WHEN to_regclass('public.api_idempotency_keys_expires_at_idx') IS NOT NULL
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1f. indice em expires_at' || E'\n';
  v_r := v_r || CASE WHEN (SELECT pg_get_expr(adbin, adrelid) FROM pg_attrdef
                            WHERE adrelid = v_tbl::regclass
                              AND adnum = (SELECT attnum FROM pg_attribute
                                            WHERE attrelid = v_tbl::regclass AND attname = 'expires_at'))
                          LIKE '%24:00:00%'
                 THEN 'ok   ' ELSE 'FALHA' END || ' 1g. validade padrao de 24 h' || E'\n';

  -- ---------- 2) privilégios de tabela ----------
  v_r := v_r || CASE WHEN NOT has_table_privilege('anon', v_tbl, 'SELECT')
                      AND NOT has_table_privilege('anon', v_tbl, 'INSERT')
                      AND NOT has_table_privilege('anon', v_tbl, 'UPDATE')
                      AND NOT has_table_privilege('anon', v_tbl, 'DELETE')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 2a. anon sem privilegio na tabela' || E'\n';
  v_r := v_r || CASE WHEN NOT has_table_privilege('authenticated', v_tbl, 'SELECT')
                      AND NOT has_table_privilege('authenticated', v_tbl, 'INSERT')
                      AND NOT has_table_privilege('authenticated', v_tbl, 'UPDATE')
                      AND NOT has_table_privilege('authenticated', v_tbl, 'DELETE')
                 THEN 'ok   ' ELSE 'FALHA' END || ' 2b. authenticated sem privilegio na tabela' || E'\n';

  -- ---------- 3) privilégios e forma das funções ----------
  FOREACH v_fn IN ARRAY ARRAY[v_fn_cl, v_fn_co, v_fn_re] LOOP
    v_r := v_r || CASE WHEN NOT has_function_privilege('public', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                        AND has_function_privilege('service_role', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3. ' || v_fn || ': so service_role' || E'\n';
    v_r := v_r || CASE WHEN (SELECT p.prosecdef
                                AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c
                                             WHERE c LIKE 'search_path=%pg_temp%')
                               FROM pg_proc p WHERE p.oid = v_fn::regprocedure)
                   THEN 'ok   ' ELSE 'FALHA' END || ' 3. ' || v_fn || ': SECURITY DEFINER com search_path fixo' || E'\n';
  END LOOP;

  -- ---------- 4) comportamento ----------
  SELECT id INTO v_key FROM public.api_keys ORDER BY created_at LIMIT 1;
  IF v_key IS NULL THEN
    v_r := v_r || 'info  4. sem chave de API no banco: testes de comportamento pulados' || E'\n';
  ELSE
    -- 4a) primeira chamada reivindica
    SELECT c.outcome, c.claim_token INTO v_out, v_tok
      FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h1, 300) c;
    v_r := v_r || CASE WHEN v_out = 'claimed' AND v_tok IS NOT NULL
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4a. primeira chamada: claimed (' || coalesce(v_out, 'null') || ')' || E'\n';

    -- 4b) repetição enquanto roda
    SELECT c.outcome INTO v_out FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h1, 300) c;
    v_r := v_r || CASE WHEN v_out = 'in_progress'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4b. repeticao em andamento: in_progress (' || coalesce(v_out, 'null') || ')' || E'\n';

    -- 4c) mesma chave, outro pedido
    SELECT c.outcome INTO v_out FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h2, 300) c;
    v_r := v_r || CASE WHEN v_out = 'mismatch'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4c. outro pedido: mismatch (' || coalesce(v_out, 'null') || ')' || E'\n';

    -- 4d) complete com token errado não grava
    SELECT public.api_idempotency_complete(v_key, 'zz-109-a', gen_random_uuid(), 201, '{"x":1}') INTO v_ok;
    v_r := v_r || CASE WHEN NOT v_ok
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4d. complete com token errado: false' || E'\n';

    -- 4e) complete com o token certo
    SELECT public.api_idempotency_complete(v_key, 'zz-109-a', v_tok, 201, '{"data":{"id":"r1"}}') INTO v_ok;
    v_r := v_r || CASE WHEN v_ok
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4e. complete com token certo: true' || E'\n';

    -- 4f) repetição depois de concluída devolve a resposta gravada
    SELECT c.outcome, c.response_status, c.response_body INTO v_out, v_status, v_body
      FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h1, 300) c;
    v_r := v_r || CASE WHEN v_out = 'replay' AND v_status = 201 AND v_body = '{"data":{"id":"r1"}}'::jsonb
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4f. repeticao concluida: replay 201 com o corpo (' || coalesce(v_out, 'null') || ')' || E'\n';

    -- 4g) concluída + outro pedido continua mismatch
    SELECT c.outcome INTO v_out FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h2, 300) c;
    v_r := v_r || CASE WHEN v_out = 'mismatch'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4g. concluida + outro pedido: mismatch' || E'\n';

    -- 4h) release não apaga a concluída
    SELECT public.api_idempotency_release(v_key, 'zz-109-a', v_tok) INTO v_ok;
    v_r := v_r || CASE WHEN NOT v_ok
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4h. release de concluida: false' || E'\n';

    -- 4i) release libera a chave para nova tentativa
    SELECT c.claim_token INTO v_tok FROM public.api_idempotency_claim(v_key, 'zz-109-b', v_h1, 300) c;
    SELECT public.api_idempotency_release(v_key, 'zz-109-b', v_tok) INTO v_ok;
    SELECT c.outcome INTO v_out FROM public.api_idempotency_claim(v_key, 'zz-109-b', v_h2, 300) c;
    v_r := v_r || CASE WHEN v_ok AND v_out = 'claimed'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4i. release + nova chamada (outro corpo): claimed' || E'\n';

    -- 4j) reivindicação vencida é assumida com token novo; o antigo perde a vez
    SELECT c.claim_token INTO v_tok FROM public.api_idempotency_claim(v_key, 'zz-109-c', v_h1, 300) c;
    UPDATE public.api_idempotency_keys SET locked_until = now() - interval '1 second'
     WHERE api_key_id = v_key AND idempotency_key = 'zz-109-c';
    SELECT c.outcome, c.claim_token INTO v_out, v_tok2
      FROM public.api_idempotency_claim(v_key, 'zz-109-c', v_h1, 300) c;
    SELECT public.api_idempotency_complete(v_key, 'zz-109-c', v_tok, 200, '{}') INTO v_ok;
    v_r := v_r || CASE WHEN v_out = 'claimed' AND v_tok2 IS DISTINCT FROM v_tok AND NOT v_ok
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4j. lease vencida: assumida, token antigo recusado' || E'\n';

    -- 4k) vencida (24 h) recomeça mesmo com outro pedido
    UPDATE public.api_idempotency_keys SET expires_at = now() - interval '1 second'
     WHERE api_key_id = v_key AND idempotency_key = 'zz-109-a';
    SELECT c.outcome INTO v_out FROM public.api_idempotency_claim(v_key, 'zz-109-a', v_h2, 300) c;
    v_r := v_r || CASE WHEN v_out = 'claimed'
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4k. vencida: claimed com outro pedido (' || coalesce(v_out, 'null') || ')' || E'\n';

    -- 4l) limpeza na gravação apaga vencidas de qualquer chave
    UPDATE public.api_idempotency_keys SET expires_at = now() - interval '1 second'
     WHERE api_key_id = v_key AND idempotency_key = 'zz-109-b';
    PERFORM public.api_idempotency_claim(v_key, 'zz-109-d', v_h1, 300);
    SELECT count(*) INTO v_n FROM public.api_idempotency_keys
     WHERE api_key_id = v_key AND idempotency_key = 'zz-109-b';
    v_r := v_r || CASE WHEN v_n = 0
                   THEN 'ok   ' ELSE 'FALHA' END || ' 4l. vencida apagada na gravacao' || E'\n';

    -- 4m) entrada inválida é recusada
    BEGIN
      PERFORM public.api_idempotency_claim(v_key, 'zz-109-e', 'nao-e-hash', 300);
      v_r := v_r || 'FALHA 4m. hash invalido aceito' || E'\n';
    EXCEPTION WHEN invalid_parameter_value THEN
      v_r := v_r || 'ok    4m. hash invalido: 22023' || E'\n';
    END;
    BEGIN
      PERFORM public.api_idempotency_claim(v_key, repeat('k', 256), v_h1, 300);
      v_r := v_r || 'FALHA 4n. chave de 256 caracteres aceita' || E'\n';
    EXCEPTION WHEN invalid_parameter_value THEN
      v_r := v_r || 'ok    4n. chave de 256 caracteres: 22023' || E'\n';
    END;
  END IF;

  v_fail := (SELECT count(*) FROM regexp_split_to_table(v_r, E'\n') l WHERE l LIKE 'FALHA%');
  RAISE EXCEPTION 'F1_109_TESTE_REVERTIDO%', E'\n' || v_r || 'falhas: ' || v_fail;
END;
$$;
