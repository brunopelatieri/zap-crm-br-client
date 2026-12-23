-- ============================================================
-- 125_platform_remove_member_expected_account.sql — a RPC de desligar
-- membro do console passa a receber a conta esperada.
--
-- Escrita LOCAL; aplicar no `vn` só com confirmação do mantenedor.
-- Idempotente. Depois de aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-125-platform-remove-member-expected-account.sql`.
--
-- Ordem de deploy: aplique ANTES do código novo. A rota
-- `/api/platform/accounts/[accountId]/delete` passa a chamar a versão de
-- dois argumentos; sem ela, excluir pelo console uma conta COM membros
-- responde 500 antes de apagar qualquer coisa. O código antigo segue
-- funcionando depois desta migração: a versão de um argumento só sai na 126.
--
-- O problema. `platform_remove_account_member(p_user_id)` desliga o usuário
-- da conta em que ele estiver NAQUELE momento. A rota lê os membros da conta
-- A e desliga um por um; quem saiu de A e entrou em B nesse intervalo era
-- expulso de B, com as conversas dele em B devolvidas à fila.
--
-- O que ESTA migração faz
--   - Cria `platform_remove_account_member(p_user_id, p_expected_account_id)`:
--     trava o perfil, recusa com 22023 (400 na rota) se ele não estiver na
--     conta esperada, e delega ao mesmo núcleo da 081.
--
-- O FOR UPDATE é o que fecha a janela: sem ele, o perfil ainda poderia
-- mudar de conta entre a conferência e o desligamento.
-- ============================================================

DO $$
BEGIN
  IF to_regprocedure('public._account_member_detach_core(uuid, text)') IS NULL THEN
    RAISE EXCEPTION '125: _account_member_detach_core() ausente — rode a 081 primeiro.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.platform_remove_account_member(
  p_user_id UUID,
  p_expected_account_id UUID
) RETURNS UUID -- id da nova conta pessoal
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
BEGIN
  SELECT account_id INTO v_account_id
    FROM profiles
   WHERE user_id = p_user_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user not found' USING ERRCODE = '22023';
  END IF;

  IF v_account_id IS DISTINCT FROM p_expected_account_id THEN
    RAISE EXCEPTION 'Target user is no longer a member of this account'
      USING ERRCODE = '22023';
  END IF;

  RETURN public._account_member_detach_core(
    p_user_id,
    'Cannot remove the account owner; delete the account instead'
  );
END;
$$;

ALTER FUNCTION public.platform_remove_account_member(UUID, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.platform_remove_account_member(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.platform_remove_account_member(UUID, UUID) FROM anon;
REVOKE ALL ON FUNCTION public.platform_remove_account_member(UUID, UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.platform_remove_account_member(UUID, UUID) TO service_role;

-- ------------------------------------------------------------
-- Asserções — falham alto de propósito
-- ------------------------------------------------------------
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE')
  THEN
    RAISE EXCEPTION '125: platform_remove_account_member(uuid, uuid) executavel por anon/authenticated.';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.platform_remove_account_member(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION '125: service_role sem EXECUTE em platform_remove_account_member(uuid, uuid).';
  END IF;
END;
$$;
