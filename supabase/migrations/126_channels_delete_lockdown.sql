-- ============================================================
-- 126_channels_delete_lockdown.sql — `channels` passa a ser apagada só
-- pelo servidor, e sai a versão antiga da RPC de desligar membro.
--
-- Escrita LOCAL; aplicar no `vn` só com confirmação do mantenedor.
-- Idempotente. Depois de aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-126-channels-delete-lockdown.sql`.
--
-- Ordem de deploy: aplique DEPOIS que o código novo estiver em produção.
-- Com o código antigo no ar, "Remover número" de um canal oficial sem
-- conversas responderia 500 (ele apagava com a sessão do usuário), e a
-- exclusão pelo console falharia em conta com membros (RPC antiga).
--
-- O problema. A 124 fechou o DELETE direto em `evolution_instances`, mas a
-- linha também some pela cascata de `channels`, que o admin da conta podia
-- apagar pelo PostgREST. A instância seguia viva na VPS, sem registro no
-- banco e fora da contagem de `maxInstancesPerAccount` e
-- `maxInstancesTotal`: criar e apagar em laço enchia a VPS compartilhada.
--
-- Quem apaga hoje (todos com service_role, depois de validar a conta):
-- `src/lib/evolution/instances.ts` e `src/lib/whatsapp/cloud-channel-crud.ts`
-- (remover número oficial e desfazer uma criação que falhou).
--
-- O que ESTA migração faz
--   - `authenticated`, `anon` e `PUBLIC` perdem DELETE e TRUNCATE em
--     `channels`, e a policy `channels_delete` sai.
--   - Remove `platform_remove_account_member(uuid)`, trocada na 125 pela
--     versão que confere a conta.
--
-- O que NÃO faz (de propósito)
--   - SELECT, INSERT e UPDATE de `channels` seguem iguais (membro lê,
--     admin+ grava).
--   - A cascata de `accounts` segue funcionando: a ação de FK roda como dona
--     da tabela, sem depender destes privilégios.
--
-- Reverter (reabre a falha):
--   GRANT DELETE ON TABLE public.channels TO authenticated;
--   e recriar a policy `channels_delete` da 055.
-- ============================================================

DO $$
BEGIN
  IF to_regprocedure('public.platform_remove_account_member(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION '126: platform_remove_account_member(uuid, uuid) ausente — rode a 125 primeiro.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

REVOKE DELETE, TRUNCATE ON TABLE public.channels FROM PUBLIC;
REVOKE DELETE, TRUNCATE ON TABLE public.channels FROM anon;
REVOKE DELETE, TRUNCATE ON TABLE public.channels FROM authenticated;

DROP POLICY IF EXISTS channels_delete ON public.channels;

DROP FUNCTION IF EXISTS public.platform_remove_account_member(UUID);

-- ------------------------------------------------------------
-- Asserções — falham alto de propósito
-- ------------------------------------------------------------
DO $$
DECLARE
  v_role TEXT;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(v_role, 'public.channels', 'DELETE, TRUNCATE') THEN
      RAISE EXCEPTION '126: % ainda apaga channels.', v_role;
    END IF;
  END LOOP;

  IF NOT (has_table_privilege('authenticated', 'public.channels', 'SELECT')
          AND has_table_privilege('authenticated', 'public.channels', 'INSERT')
          AND has_table_privilege('authenticated', 'public.channels', 'UPDATE')) THEN
    RAISE EXCEPTION '126: authenticated perdeu SELECT, INSERT ou UPDATE em channels.';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.channels', 'DELETE') THEN
    RAISE EXCEPTION '126: service_role perdeu DELETE em channels.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'channels'
       AND cmd IN ('DELETE', 'ALL')
  ) THEN
    RAISE EXCEPTION '126: channels ainda tem policy que permite DELETE.';
  END IF;
END;
$$;
