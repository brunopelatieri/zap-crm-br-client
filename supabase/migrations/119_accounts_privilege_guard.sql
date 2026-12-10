-- ============================================================
-- 119_accounts_privilege_guard.sql — X-1 da revisão de segurança da SPEC 091
-- (`docs/spec-091-revisao-seguranca.md`).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Independe da 118. Depois de aplicar:
-- `get_advisors` (security) no `vn` e
-- `scripts/verify-119-accounts-privilege-guard.sql`.
--
-- O problema: a policy `accounts_update` deixa o ADMIN da conta (não só o
-- dono) atualizar a linha, e `authenticated` tem UPDATE em TODAS as
-- colunas. Pelo `supabase-js` do navegador, um admin podia:
--   - tomar a conta (`owner_user_id` = ele mesmo) sem passar por
--     `transfer_account_ownership`;
--   - desfazer o bloqueio da plataforma (`blocked_at/_reason/_by`), que é
--     escrita só do console (SPEC 062);
--   - subir o próprio `evolution_instance_limit` (limite comercial);
--   - mexer em `id`/`created_at`.
--
-- A correção segue o padrão de `enforce_profile_privilege_columns` (034/069):
-- trigger BEFORE UPDATE, função INVOKER (o `current_user` é quem escreve),
-- que recusa mudança nessas colunas quando `current_user` é `authenticated`
-- ou `anon`. Escritores legítimos seguem livres:
--   - `service_role` (rotas do servidor: `setBlocked` do console, exclusão
--     de conta);
--   - funções SECURITY DEFINER de dono `postgres` (`transfer_account_ownership`,
--     cadastro, exclusão), em que `current_user` = postgres;
--   - SQL Editor/migrações (postgres).
-- O que o app grava pela sessão — `name` (PATCH /api/account) e
-- `default_currency` (Configurações > Negócios) — não muda. `updated_at`
-- fica livre (o trigger `set_updated_at` o reescreve de qualquer forma).
--
-- Por que trigger e não REVOKE UPDATE por coluna: o REVOKE de tabela e GRANT
-- por coluna também funcionaria, mas qualquer coluna nova de `accounts`
-- passaria a precisar de GRANT explícito (o privilégio padrão de `public`
-- dá tudo a `authenticated`, lição da 097), e um esquecimento quebraria a
-- tela em silêncio. O trigger falha alto e nomeia a coluna.
--
-- Reverter (se algo legítimo quebrar):
--   DROP TRIGGER IF EXISTS enforce_account_privilege_columns ON public.accounts;
--   DROP FUNCTION IF EXISTS public.enforce_account_privilege_columns();
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.accounts') IS NULL THEN
    RAISE EXCEPTION '119: public.accounts ausente.' USING ERRCODE = '55006';
  END IF;
  -- As colunas protegidas existem (069: blocked_*; 0xx: evolution_instance_limit).
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'accounts'
         AND column_name IN ('id', 'created_at', 'owner_user_id', 'blocked_at',
                             'blocked_reason', 'blocked_by', 'evolution_instance_limit')) <> 7 THEN
    RAISE EXCEPTION '119: accounts sem alguma das 7 colunas protegidas — confira o schema antes.' USING ERRCODE = '55006';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_account_privilege_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_col TEXT;
BEGIN
  -- Só a sessão do navegador (e o anônimo, que a RLS já barra) é contida.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  v_col := CASE
    WHEN NEW.id                       IS DISTINCT FROM OLD.id                       THEN 'id'
    WHEN NEW.created_at               IS DISTINCT FROM OLD.created_at               THEN 'created_at'
    WHEN NEW.owner_user_id            IS DISTINCT FROM OLD.owner_user_id            THEN 'owner_user_id'
    WHEN NEW.blocked_at               IS DISTINCT FROM OLD.blocked_at               THEN 'blocked_at'
    WHEN NEW.blocked_reason           IS DISTINCT FROM OLD.blocked_reason           THEN 'blocked_reason'
    WHEN NEW.blocked_by               IS DISTINCT FROM OLD.blocked_by               THEN 'blocked_by'
    WHEN NEW.evolution_instance_limit IS DISTINCT FROM OLD.evolution_instance_limit THEN 'evolution_instance_limit'
  END;

  IF v_col IS NOT NULL THEN
    RAISE EXCEPTION 'accounts.% cannot be changed directly; it is managed by the platform', v_col
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_account_privilege_columns() OWNER TO postgres;
-- Função de trigger: ninguém a chama diretamente.
REVOKE ALL ON FUNCTION public.enforce_account_privilege_columns() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_account_privilege_columns() FROM anon;
REVOKE ALL ON FUNCTION public.enforce_account_privilege_columns() FROM authenticated;

COMMENT ON FUNCTION public.enforce_account_privilege_columns() IS
  'SPEC 091 X-1: recusa mudanca em id, created_at, owner_user_id, blocked_*, evolution_instance_limit de accounts quando current_user e authenticated/anon. service_role e funcoes SECURITY DEFINER (postgres) seguem livres.';

DROP TRIGGER IF EXISTS enforce_account_privilege_columns ON public.accounts;
CREATE TRIGGER enforce_account_privilege_columns
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_account_privilege_columns();

-- ------------------------------------------------------------
-- Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT := 'public.enforce_account_privilege_columns()';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                  WHERE t.tgrelid = 'public.accounts'::regclass
                    AND t.tgname = 'enforce_account_privilege_columns'
                    AND NOT t.tgisinternal
                    AND t.tgenabled = 'O'
                    AND t.tgfoid = v_fn::regprocedure) THEN
    RAISE EXCEPTION '119: trigger enforce_account_privilege_columns ausente ou desligado.' USING ERRCODE = '55006';
  END IF;
  -- INVOKER de propósito: com DEFINER o current_user seria sempre postgres e
  -- a guarda nunca dispararia.
  IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef) THEN
    RAISE EXCEPTION '119: enforce_account_privilege_columns nao pode ser SECURITY DEFINER.' USING ERRCODE = '55006';
  END IF;
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '119: EXECUTE de enforce_account_privilege_columns aberto.' USING ERRCODE = '55006';
  END IF;
END;
$$;
