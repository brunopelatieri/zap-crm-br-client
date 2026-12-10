-- ============================================================
-- 116 — Chaves de API de plataforma (SPEC 091 F4a, A-12 a A-14, A-19)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-116-platform-api-keys.sql e `get_advisors` (security).
-- Só acrescenta objetos: aplicar antes ou depois do código é seguro (sem a
-- tabela, `/api/platform/v1/**` responde 404 e a tela de chaves mostra erro
-- de carga; nada mais muda).
--
-- O que é
--   A credencial do MCP do proprietário e de scripts de operação sobre
--   `/api/platform/v1/**`. A SPEC 091 reservou a 107 provisoriamente; a 107
--   já estava ocupada (SPEC 089 F6), e a 115 é da F1 desta SPEC: esta é a 116.
--
-- Desenho
--   * Tabela própria, separada de `api_keys` (026): chave de conta nunca abre
--     rota de plataforma e o inverso (SPEC 091 §6). O formato também difere:
--     `zapcrm_platform_…` aqui, `wacrm_live_…` lá.
--   * Só o SHA-256 (hex) do segredo é guardado; o texto aparece uma vez, na
--     criação. Mesmo raciocínio da 026: segredo de 32 bytes aleatórios não
--     precisa de KDF lento.
--   * `scopes` só aceita os quatro escopos de plataforma. NÃO existe escopo de
--     exclusão (A-19, ratificada): o CHECK é a mesma regra no banco, e uma
--     chave com `platform:accounts:delete` não cabe na coluna.
--   * Sem `account_id`: a chave é da plataforma, não de uma conta.
--     `created_by` sobrevive à exclusão do usuário (`ON DELETE SET NULL`);
--     `created_by_email` guarda quem criou para a auditoria.
--   * Revogar é `revoked_at` (nunca DELETE pelo app): o histórico de quem
--     criou e quando revogou fica para a auditoria.
--   * RLS ligada e NENHUMA policy, sem privilégio para `anon`/`authenticated`:
--     só `service_role`, nas rotas atrás de `requirePlatformOwner()` (criar,
--     listar, revogar) ou de `requirePlatformApiKey()` (autenticar). Mesmo
--     padrão de `platform_audit_log` (069).
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.platform_api_keys (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text        NOT NULL
                   CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  key_prefix       text        NOT NULL
                   CHECK (key_prefix ~ '^zapcrm_platform_[A-Za-z0-9_-]{8}$'),
  key_hash         text        NOT NULL UNIQUE
                   CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  scopes           text[]      NOT NULL
                   CONSTRAINT platform_api_keys_scopes_check
                   CHECK (
                     cardinality(scopes) > 0
                     AND scopes <@ ARRAY[
                       'platform:read',
                       'platform:accounts:write',
                       'platform:assistant:read',
                       'platform:assistant:write'
                     ]::text[]
                   ),
  created_by       uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_email text        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  last_used_at     timestamptz,
  revoked_at       timestamptz,
  revoked_by       text,
  CONSTRAINT platform_api_keys_revoked_has_actor
    CHECK (revoked_at IS NULL OR revoked_by IS NOT NULL)
);

COMMENT ON TABLE public.platform_api_keys IS
  'SPEC 091 A-12: chaves de API de plataforma (/api/platform/v1). Só o hash SHA-256; sem escopo de exclusão (A-19). Só service_role.';

-- Lista do console: ativas primeiro, mais novas primeiro.
CREATE INDEX IF NOT EXISTS platform_api_keys_created_at_idx
  ON public.platform_api_keys (created_at DESC);

ALTER TABLE public.platform_api_keys ENABLE ROW LEVEL SECURITY;
-- Sem policy de propósito. O privilégio padrão de tabela do dono `postgres`
-- em `public` concede tudo a `anon`/`authenticated` (lição da 097): revogar
-- nominalmente, um comando por papel.
REVOKE ALL ON TABLE public.platform_api_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.platform_api_keys FROM anon;
REVOKE ALL ON TABLE public.platform_api_keys FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.platform_api_keys TO service_role;

-- ------------------------------------------------------------
-- Asserções finais — falham alto de propósito (padrão da 069)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_policies INTEGER;
  v_role     TEXT;
  v_priv     TEXT;
BEGIN
  IF NOT (SELECT c.relrowsecurity FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relname = 'platform_api_keys') THEN
    RAISE EXCEPTION '116: platform_api_keys sem RLS ligada.';
  END IF;

  SELECT count(*) INTO v_policies
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_api_keys';
  IF v_policies <> 0 THEN
    RAISE EXCEPTION '116: platform_api_keys tem % policy(ies) — deveria ser so service_role.', v_policies;
  END IF;

  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(v_role, 'public.platform_api_keys', v_priv) THEN
        RAISE EXCEPTION '116: % tem % em platform_api_keys — so service_role pode.', v_role, v_priv;
      END IF;
    END LOOP;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.platform_api_keys'::regclass
       AND conname = 'platform_api_keys_scopes_check'
       AND contype = 'c'
  ) THEN
    RAISE EXCEPTION '116: CHECK de escopos ausente em platform_api_keys.';
  END IF;

  -- A-19: nenhum escopo de exclusão é aceito pela coluna.
  IF pg_get_constraintdef(
       (SELECT oid FROM pg_constraint
         WHERE conrelid = 'public.platform_api_keys'::regclass
           AND conname = 'platform_api_keys_scopes_check')
     ) ~* 'delete' THEN
    RAISE EXCEPTION '116: o CHECK de escopos admite um escopo de exclusao (A-19).';
  END IF;

  RAISE NOTICE '116: platform_api_keys criada — RLS ligada, 0 policies, so service_role.';
END $$;

COMMIT;
