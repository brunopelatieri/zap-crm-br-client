-- ============================================================
-- 113 — RPCs de formulário por conta, só para service_role
--       (SPEC 090 F4, P-3; inventário F0 §1.5)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-113-forms-service-role-rpcs.sql e `get_advisors` (security).
-- Não depende da 109 (idempotência); pode ir antes ou depois dela.
--
-- Por que
--   A API pública (`/api/v1/forms/**`) roda com o cliente da chave de API,
--   que é `service_role`: sem RLS e sem `auth.uid()`. As duas RPCs da 097
--   que gravam blocos e apagam respostas guardam a conta com
--   `is_account_member(…, 'admin')`, que lê `auth.uid()`; com a chave,
--   `auth.uid()` é nulo e as duas levantam 42501 (conferido no `vn` na F0).
--
-- O que muda
--   * `form_fields_replace_for_account(p_account_id, p_form_id, p_fields)`
--   * `form_responses_delete_for_account(p_account_id, p_form_id, p_ids)`
--   Mesmo corpo das originais, com a guarda trocada: o formulário tem de
--   existir NA CONTA recebida (`WHERE id = p_form_id AND account_id =
--   p_account_id`); senão 42501, a mesma resposta para "não existe" e "é de
--   outra conta". A conta vem do servidor (resolvida pela chave de API),
--   nunca do corpo do pedido.
--   * SECURITY DEFINER com `search_path = public, pg_temp`, dono `postgres`.
--   * Só `service_role` executa: REVOKE de PUBLIC, anon e authenticated.
--     Um usuário logado chamando pela sessão poderia passar a conta que
--     quisesse; por isso `authenticated` fica de fora.
--   * As RPCs da 097 continuam como estão, para o painel (sessão).
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) form_fields_replace_for_account
--
-- Cópia da 097 §9b (`form_fields_replace`). Substitui todos os blocos numa
-- transação: item com `id` de um bloco deste formulário é atualizado (o id
-- se mantém); os demais são inseridos; os que não vieram são apagados.
-- `position` = índice no array. `UNIQUE (form_id, key)` é adiado e
-- reconferido no fim; `is_identity` é limpo antes e regravado. Sobe
-- `forms.version`.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.form_fields_replace_for_account(
  p_account_id UUID,
  p_form_id    UUID,
  p_fields     JSONB
)
RETURNS SETOF public.form_fields
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account_id UUID;
  v_item       JSONB;
  v_id         UUID;
  v_pos        INTEGER := 0;
  v_keep       UUID[]  := ARRAY[]::UUID[];
BEGIN
  IF p_account_id IS NULL OR p_form_id IS NULL THEN
    RAISE EXCEPTION 'p_account_id and p_form_id are required' USING ERRCODE = '22023';
  END IF;
  IF p_fields IS NULL OR jsonb_typeof(p_fields) <> 'array' THEN
    RAISE EXCEPTION 'p_fields must be a JSON array' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_fields) > 100 THEN
    RAISE EXCEPTION 'A form can have at most 100 blocks' USING ERRCODE = '22023';
  END IF;

  -- Guarda por conta + trava a linha (serializa duas gravações do mesmo
  -- formulário).
  SELECT f.account_id INTO v_account_id
    FROM public.forms f
   WHERE f.id = p_form_id
     AND f.account_id = p_account_id
   FOR UPDATE;
  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Form not found or not accessible' USING ERRCODE = '42501';
  END IF;

  SET CONSTRAINTS ALL DEFERRED;

  SELECT COALESCE(array_agg(ff.id), ARRAY[]::UUID[]) INTO v_keep
    FROM public.form_fields ff
   WHERE ff.form_id = p_form_id
     AND ff.account_id = v_account_id
     AND ff.id IN (
       SELECT NULLIF(e ->> 'id', '')::uuid
         FROM jsonb_array_elements(p_fields) AS e
     );

  DELETE FROM public.form_fields ff
   WHERE ff.form_id = p_form_id
     AND ff.account_id = v_account_id
     AND NOT (ff.id = ANY (v_keep));

  UPDATE public.form_fields ff SET is_identity = FALSE
   WHERE ff.form_id = p_form_id
     AND ff.account_id = v_account_id
     AND ff.is_identity;

  FOR v_item IN SELECT e FROM jsonb_array_elements(p_fields) AS e LOOP
    v_id := NULLIF(v_item ->> 'id', '')::uuid;

    IF v_id IS NOT NULL AND v_id = ANY (v_keep) THEN
      UPDATE public.form_fields ff SET
        key         = v_item ->> 'key',
        position    = v_pos,
        type        = v_item ->> 'type',
        label       = v_item ->> 'label',
        description = NULLIF(v_item ->> 'description', ''),
        required    = COALESCE((v_item ->> 'required')::boolean, FALSE),
        is_identity = COALESCE((v_item ->> 'is_identity')::boolean, FALSE),
        options     = NULLIF(v_item -> 'options', 'null'::jsonb),
        validation  = COALESCE(NULLIF(v_item -> 'validation', 'null'::jsonb), '{}'::jsonb),
        media       = NULLIF(v_item -> 'media', 'null'::jsonb),
        mapping     = NULLIF(v_item -> 'mapping', 'null'::jsonb),
        show_if     = NULLIF(v_item -> 'show_if', 'null'::jsonb)
       WHERE ff.id = v_id
         AND ff.form_id = p_form_id
         AND ff.account_id = v_account_id;
    ELSE
      INSERT INTO public.form_fields (
        form_id, account_id, key, position, type, label, description,
        required, is_identity, options, validation, media, mapping, show_if
      ) VALUES (
        p_form_id, v_account_id,
        v_item ->> 'key', v_pos, v_item ->> 'type', v_item ->> 'label',
        NULLIF(v_item ->> 'description', ''),
        COALESCE((v_item ->> 'required')::boolean, FALSE),
        COALESCE((v_item ->> 'is_identity')::boolean, FALSE),
        NULLIF(v_item -> 'options', 'null'::jsonb),
        COALESCE(NULLIF(v_item -> 'validation', 'null'::jsonb), '{}'::jsonb),
        NULLIF(v_item -> 'media', 'null'::jsonb),
        NULLIF(v_item -> 'mapping', 'null'::jsonb),
        NULLIF(v_item -> 'show_if', 'null'::jsonb)
      );
    END IF;

    v_pos := v_pos + 1;
  END LOOP;

  -- Reconfere `UNIQUE (form_id, key)` AQUI, para o erro sair desta chamada.
  SET CONSTRAINTS ALL IMMEDIATE;

  UPDATE public.forms f SET version = f.version + 1
   WHERE f.id = p_form_id AND f.account_id = v_account_id;

  RETURN QUERY
    SELECT ff.* FROM public.form_fields ff
     WHERE ff.form_id = p_form_id
       AND ff.account_id = v_account_id
     ORDER BY ff.position;
END;
$$;

ALTER FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) FROM anon;
REVOKE ALL ON FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) TO service_role;
COMMENT ON FUNCTION public.form_fields_replace_for_account(UUID, UUID, JSONB) IS
  'SPEC 090 F4 (P-3): form_fields_replace para a API publica (service_role). Guarda por p_account_id no lugar de is_account_member; 42501 para formulario de outra conta.';

-- ------------------------------------------------------------
-- 2) form_responses_delete_for_account
--
-- Cópia da 097 §7 (`form_responses_delete`). Apaga as respostas
-- (`p_ids NULL` = todas do formulário) e devolve os caminhos de arquivo
-- (`file_upload` do instantâneo) para o servidor remover do bucket, mais a
-- contagem e os bytes liberados das respostas concluídas.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.form_responses_delete_for_account(
  p_account_id UUID,
  p_form_id    UUID,
  p_ids        UUID[] DEFAULT NULL
)
RETURNS TABLE (storage_path TEXT, deleted_count INTEGER, freed_bytes BIGINT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_account_id UUID;
  v_deleted    INTEGER := 0;
  v_bytes      BIGINT  := 0;
  v_paths      TEXT[]  := ARRAY[]::TEXT[];
BEGIN
  IF p_account_id IS NULL OR p_form_id IS NULL THEN
    RAISE EXCEPTION 'p_account_id and p_form_id are required' USING ERRCODE = '22023';
  END IF;

  SELECT f.account_id INTO v_account_id
    FROM public.forms f
   WHERE f.id = p_form_id
     AND f.account_id = p_account_id;

  -- Mesma resposta para "não existe" e "é de outra conta": 42501.
  IF v_account_id IS NULL THEN
    RAISE EXCEPTION 'Form not found or not accessible' USING ERRCODE = '42501';
  END IF;

  WITH gone AS (
    DELETE FROM public.form_responses r
     WHERE r.form_id = p_form_id
       AND r.account_id = v_account_id
       AND (p_ids IS NULL OR r.id = ANY(p_ids))
    RETURNING r.answers, r.upload_bytes, r.status
  ),
  files AS (
    SELECT (fileref ->> 'path') AS path
      FROM gone g,
           jsonb_each(g.answers) AS a(key, entry),
           jsonb_array_elements(
             CASE WHEN jsonb_typeof(entry -> 'value') = 'array'
                  THEN entry -> 'value' ELSE '[]'::jsonb END
           ) AS fileref
     WHERE entry ->> 'type' = 'file_upload'
       AND jsonb_typeof(fileref) = 'object'
       AND (fileref ->> 'path') IS NOT NULL
  )
  SELECT
    (SELECT count(*) FROM gone),
    (SELECT COALESCE(sum(upload_bytes), 0) FROM gone WHERE status = 'completed'),
    (SELECT COALESCE(array_agg(DISTINCT path), ARRAY[]::TEXT[]) FROM files)
  INTO v_deleted, v_bytes, v_paths;

  RETURN QUERY
  SELECT p, v_deleted, v_bytes
    FROM unnest(v_paths) AS p
  UNION ALL
  SELECT NULL::TEXT, v_deleted, v_bytes
   WHERE cardinality(v_paths) = 0;
END;
$$;

ALTER FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) FROM anon;
REVOKE ALL ON FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) TO service_role;
COMMENT ON FUNCTION public.form_responses_delete_for_account(UUID, UUID, UUID[]) IS
  'SPEC 090 F4 (P-3): form_responses_delete para a API publica (service_role). Guarda por p_account_id; devolve caminhos de arquivo, contagem e bytes liberados. p_ids NULL = todas.';

-- ------------------------------------------------------------
-- 3) Asserções — falham alto
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.form_fields_replace_for_account(uuid,uuid,jsonb)',
    'public.form_responses_delete_for_account(uuid,uuid,uuid[])'
  ] LOOP
    IF has_function_privilege('public', v_fn, 'EXECUTE')
       OR has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '113: % executavel por PUBLIC/anon/authenticated.', v_fn
        USING ERRCODE = '55006';
    END IF;
    IF NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '113: % sem EXECUTE para service_role.', v_fn
        USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc
       WHERE oid = v_fn::regprocedure
         AND prosecdef
         AND EXISTS (SELECT 1 FROM unnest(proconfig) c
                      WHERE c = 'search_path=public, pg_temp')
    ) THEN
      RAISE EXCEPTION '113: % sem SECURITY DEFINER ou sem search_path fixo.', v_fn
        USING ERRCODE = '55006';
    END IF;
  END LOOP;
END;
$$;

COMMIT;
