-- ============================================================
-- 127_contact_fill_bulk_activity.sql — preenchimento em lote de contatos:
-- uma gravação que não sobrescreve e um evento por lote no registro de
-- atividade.
--
-- Problema
--   Reimportar uma planilha preenche o nome de quem está sem nome. O gatilho
--   da 084 grava um `contact.updated` POR contato: 5 mil nomes preenchidos
--   são 5 mil linhas em "Atividades", e o que as pessoas fizeram some no
--   meio. A 084 já evita isso no INSERT (importação é um ato só), mas não no
--   UPDATE.
--
-- O que muda
--   1. `fill_contact_fields(conta, linhas)`: grava nome, e-mail e empresa de
--      muitos contatos num comando só, cada campo apenas se AINDA estiver
--      como o chamador leu (compare-and-swap). Nunca insere e nunca toca em
--      outra coluna. SECURITY INVOKER: valem a RLS e o papel de quem chama
--      (`contacts_update`, agente ou acima). Sem ela, o app faz um UPDATE por
--      contato (`src/lib/contacts/fill-missing-fields.ts`).
--   2. O registro de UPDATE em `contacts` passa a ser por COMANDO. Dois ou
--      mais contatos da mesma conta PREENCHIDOS no mesmo comando viram um
--      `contact.fields_filled` com a contagem. Todo o resto segue com um
--      `contact.updated` por contato, igual à 084.
--
-- Por que isto não afrouxa a auditoria de edição manual
--   - Não há sinal que o cliente ligue para calar o registro: quem decide é
--     o que o comando fez. A tela edita um contato por comando e gera o
--     mesmo evento detalhado de antes, inclusive quando preenche um nome.
--   - Só entra no resumo a linha em que TODO campo mudado estava vazio (ou
--     era um nome igual ao próprio telefone). Trocar ou apagar valor, ou
--     mudar telefone, em lote ou não, continua linha a linha com o de→para.
--   - O que o resumo deixa de guardar é o valor novo e quais contatos foram.
--
-- Ordem: aplicar DEPOIS do deploy do código que a acompanha (o feed antigo
-- não tem texto para `contact.fields_filled`). O código novo funciona sem ela.
--
-- Reverter:
--   DROP TRIGGER log_contact_updates_trigger ON contacts;
--   DROP TRIGGER log_contact_activity_trigger ON contacts;
--   CREATE TRIGGER log_contact_activity_trigger
--     AFTER INSERT OR UPDATE OR DELETE ON contacts
--     FOR EACH ROW EXECUTE FUNCTION trg_log_contact_activity();
--   DROP FUNCTION trg_log_contact_updates();
--   DROP FUNCTION fill_contact_fields(UUID, JSONB);
--
-- Idempotente.
-- ============================================================

-- ------------------------------------------------------------
-- 1. A gravação em lote
--
-- `p_rows`: [{ "id", "patch": { campo: novo }, "previous": { campo: lido } }].
-- Em READ COMMITTED, uma linha travada por outra transação tem o WHERE e o
-- SET reavaliados sobre a versão nova: a comparação vale na concorrência.
-- Devolve quantos contatos receberam ao menos um campo.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fill_contact_fields(
  p_account_id UUID,
  p_rows       JSONB
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_written INTEGER;
BEGIN
  UPDATE contacts c
     SET name = CASE
           WHEN r.patch ? 'name' AND c.name IS NOT DISTINCT FROM r.previous->>'name'
           THEN r.patch->>'name' ELSE c.name END,
         email = CASE
           WHEN r.patch ? 'email' AND c.email IS NOT DISTINCT FROM r.previous->>'email'
           THEN r.patch->>'email' ELSE c.email END,
         company = CASE
           WHEN r.patch ? 'company' AND c.company IS NOT DISTINCT FROM r.previous->>'company'
           THEN r.patch->>'company' ELSE c.company END
    FROM jsonb_to_recordset(p_rows) AS r(id UUID, patch JSONB, previous JSONB)
   WHERE c.id = r.id
     AND c.account_id = p_account_id
     AND (   (r.patch ? 'name'    AND c.name    IS NOT DISTINCT FROM r.previous->>'name')
          OR (r.patch ? 'email'   AND c.email   IS NOT DISTINCT FROM r.previous->>'email')
          OR (r.patch ? 'company' AND c.company IS NOT DISTINCT FROM r.previous->>'company'));
  GET DIAGNOSTICS v_written = ROW_COUNT;
  RETURN v_written;
END;
$$;

ALTER FUNCTION public.fill_contact_fields(UUID, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fill_contact_fields(UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fill_contact_fields(UUID, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.fill_contact_fields(UUID, JSONB) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 2. O registro de UPDATE, por comando
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_log_contact_updates()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r      RECORD;
  v_meta JSONB;
BEGIN
  FOR r IN
    WITH changed AS (
      SELECT n.id, n.account_id,
             n.name, n.phone, n.email, n.company,
             o.name AS old_name, o.phone AS old_phone,
             o.email AS old_email, o.company AS old_company,
             n.name    IS DISTINCT FROM o.name    AS name_changed,
             n.phone   IS DISTINCT FROM o.phone   AS phone_changed,
             n.email   IS DISTINCT FROM o.email   AS email_changed,
             n.company IS DISTINCT FROM o.company AS company_changed,
             regexp_replace(COALESCE(o.name, ''), '[^0-9]', '', 'g') AS name_digits,
             regexp_replace(COALESCE(o.phone, ''), '[^0-9]', '', 'g') AS phone_digits
        FROM new_contacts n
        JOIN old_contacts o ON o.id = n.id
       -- Os quatro campos da 084; o resto muda sozinho e viraria ruído.
       WHERE n.name    IS DISTINCT FROM o.name
          OR n.phone   IS DISTINCT FROM o.phone
          OR n.email   IS DISTINCT FROM o.email
          OR n.company IS DISTINCT FROM o.company
    ), classified AS (
      SELECT c.*,
             NOT c.phone_changed
             AND (NOT c.name_changed OR (
                   btrim(COALESCE(c.name, '')) <> ''
                   AND (btrim(COALESCE(c.old_name, '')) = ''
                        -- Nome que é só o telefone: `isBlankContactName` do app.
                        OR (c.old_name !~ '[^0-9[:space:]()+.-]'
                            AND c.name_digits <> ''
                            AND (c.name_digits = c.phone_digits
                                 OR (length(c.name_digits) >= 8
                                     AND length(c.phone_digits) >= 8
                                     AND right(c.name_digits, 8) = right(c.phone_digits, 8)))))))
             AND (NOT c.email_changed OR (
                   btrim(COALESCE(c.email, '')) <> ''
                   AND btrim(COALESCE(c.old_email, '')) = ''))
             AND (NOT c.company_changed OR (
                   btrim(COALESCE(c.company, '')) <> ''
                   AND btrim(COALESCE(c.old_company, '')) = '')) AS is_fill
        FROM changed c
    ), grouped AS (
      SELECT k.*,
             count(*)                OVER w AS group_size,
             row_number()            OVER w AS group_row,
             bool_or(name_changed)   OVER w AS any_name,
             bool_or(email_changed)  OVER w AS any_email,
             bool_or(company_changed) OVER w AS any_company
        FROM classified k
      WINDOW w AS (PARTITION BY account_id, is_fill)
    )
    SELECT * FROM grouped
     WHERE NOT is_fill OR group_size = 1 OR group_row = 1
  LOOP
    IF r.is_fill AND r.group_size > 1 THEN
      PERFORM log_account_activity(
        r.account_id, 'contact', 'contact.fields_filled', NULL, NULL,
        jsonb_build_object(
          'count', r.group_size,
          'fields', to_jsonb(array_remove(ARRAY[
            CASE WHEN r.any_name    THEN 'name' END,
            CASE WHEN r.any_email   THEN 'email' END,
            CASE WHEN r.any_company THEN 'company' END], NULL))),
        NULL
      );
      CONTINUE;
    END IF;

    -- Igual ao ramo UPDATE da 084.
    v_meta := '{}'::jsonb;
    IF r.name_changed THEN
      v_meta := v_meta || jsonb_build_object(
        'name', jsonb_build_object('from', r.old_name, 'to', r.name));
    END IF;
    IF r.phone_changed THEN
      v_meta := v_meta || jsonb_build_object(
        'phone', jsonb_build_object(
          'from', mask_phone_for_log(r.old_phone),
          'to',   mask_phone_for_log(r.phone)));
    END IF;
    IF r.email_changed THEN
      v_meta := v_meta || jsonb_build_object(
        'email', jsonb_build_object('from', r.old_email, 'to', r.email));
    END IF;
    IF r.company_changed THEN
      v_meta := v_meta || jsonb_build_object(
        'company', jsonb_build_object('from', r.old_company, 'to', r.company));
    END IF;

    PERFORM log_account_activity(
      r.account_id, 'contact', 'contact.updated', r.id,
      COALESCE(NULLIF(r.name, ''), mask_phone_for_log(r.phone)),
      v_meta,
      r.id
    );
  END LOOP;
  RETURN NULL;

EXCEPTION WHEN OTHERS THEN
  -- D-12 da SPEC 075: o rastro nunca derruba a ação do usuário.
  RAISE WARNING 'trg_log_contact_updates falhou (%): %', SQLSTATE, SQLERRM;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.trg_log_contact_updates() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.trg_log_contact_updates() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.trg_log_contact_updates() FROM anon;
REVOKE ALL ON FUNCTION public.trg_log_contact_updates() FROM authenticated;

-- INSERT e DELETE seguem na função da 084 (o ramo UPDATE dela fica sem uso).
DROP TRIGGER IF EXISTS log_contact_activity_trigger ON public.contacts;
CREATE TRIGGER log_contact_activity_trigger
  AFTER INSERT OR DELETE ON public.contacts
  FOR EACH ROW EXECUTE FUNCTION public.trg_log_contact_activity();

DROP TRIGGER IF EXISTS log_contact_updates_trigger ON public.contacts;
CREATE TRIGGER log_contact_updates_trigger
  AFTER UPDATE ON public.contacts
  REFERENCING OLD TABLE AS old_contacts NEW TABLE AS new_contacts
  FOR EACH STATEMENT EXECUTE FUNCTION public.trg_log_contact_updates();

-- ------------------------------------------------------------
-- 3. Asserções — falham alto de propósito
-- ------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.fill_contact_fields(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.trg_log_contact_updates()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.trg_log_contact_updates()', 'EXECUTE') THEN
    RAISE EXCEPTION '127: função executável por quem não devia.';
  END IF;

  IF NOT (has_function_privilege('authenticated', 'public.fill_contact_fields(uuid, jsonb)', 'EXECUTE')
          AND has_function_privilege('service_role', 'public.fill_contact_fields(uuid, jsonb)', 'EXECUTE')) THEN
    RAISE EXCEPTION '127: fill_contact_fields sem EXECUTE para authenticated ou service_role.';
  END IF;

  IF (SELECT prosecdef FROM pg_proc
       WHERE oid = 'public.fill_contact_fields(uuid, jsonb)'::regprocedure) THEN
    RAISE EXCEPTION '127: fill_contact_fields tem de ser SECURITY INVOKER (a RLS é a autorização).';
  END IF;

  IF (SELECT count(*) FROM pg_trigger
       WHERE tgrelid = 'public.contacts'::regclass AND NOT tgisinternal
         AND (tgtype & 16) <> 0
         AND tgname IN ('log_contact_activity_trigger', 'log_contact_updates_trigger')) <> 1 THEN
    RAISE EXCEPTION '127: o UPDATE de contacts precisa de exatamente um gatilho de atividade.';
  END IF;
END;
$$;
