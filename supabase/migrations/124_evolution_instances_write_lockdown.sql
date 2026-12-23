-- ============================================================
-- 124_evolution_instances_write_lockdown.sql — `evolution_instances`
-- passa a ser escrita só pelo servidor (revisão de segurança de 2026-12-22).
--
-- Escrita LOCAL; aplicar no `vn` só com confirmação do mantenedor.
-- Idempotente. Depois de aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-124-evolution-instances-write-lockdown.sql`.
--
-- Ordem de deploy: tanto faz. Nenhum código grava nesta tabela com a
-- sessão do usuário (ver abaixo); a migração só retira privilégio.
--
-- O problema. A 056 deu a `evolution_instances` o mesmo par de regras de
-- `channels`: membro lê, admin+ escreve. Só que esta tabela não é
-- configuração do usuário: o servidor CONFIA no que está nela e age com a
-- chave GLOBAL da Evolution e com `service_role`. Com INSERT/UPDATE direto
-- pelo PostgREST, um admin de qualquer conta podia:
--   - gravar em `remote_instance_id` o id remoto de OUTRA conta e então
--     excluir a "própria" instância: o app chamaria
--     `DELETE /instance/delete/<id alheio>` com a chave global (a exclusão
--     de conta faz o mesmo);
--   - apontar `channel_id` para um canal de outra conta (a FK só exige que
--     o canal exista), que o servidor depois atualiza com `service_role`;
--   - gravar `limit_overrides`, `harvested_count`, `check_enabled` e
--     `harvest_enabled`, contornando os limites anti-banimento e as
--     validações das rotas.
-- Exploração não testada; o grant e a policy foram conferidos no `vn` por
-- leitura. `remote_instance_name` e `account_id` caem no mesmo fechamento.
--
-- Quem grava hoje (todos com `supabaseAdmin()`, depois de validar a conta):
-- `src/lib/evolution/instances.ts`, o webhook da Evolution, a rota de
-- enriquecimento, o cron de captação e `channel-limits-actions.ts`.
-- Nenhum caminho de browser ou de cliente de sessão grava.
--
-- O que ESTA migração faz
--   - `authenticated`, `anon` e `PUBLIC` perdem INSERT, UPDATE, DELETE,
--     TRUNCATE e TRIGGER (o REVOKE de tabela também derruba grants por
--     coluna).
--   - Remove as policies de INSERT, UPDATE e DELETE: mesmo que um grant
--     volte, a RLS sem policy de escrita nega.
--
-- O que NÃO faz (de propósito)
--   - SELECT segue igual (`evolution_instances_select`, membro da conta).
--   - `service_role` segue com tudo.
--   - O cascade de `channels` e `accounts` segue funcionando: a ação de FK
--     roda como dona da tabela, sem depender destes privilégios.
--
-- Reverter (reabre a falha; prefira uma rota de servidor):
--   GRANT INSERT, UPDATE, DELETE ON TABLE public.evolution_instances
--     TO authenticated;
--   e recriar as três policies da 056.
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.evolution_instances') IS NULL THEN
    RAISE EXCEPTION '124: public.evolution_instances ausente — rode a 056 primeiro.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

-- Um comando por papel (o privilégio padrão do Supabase é nominal).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER
  ON TABLE public.evolution_instances FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER
  ON TABLE public.evolution_instances FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER
  ON TABLE public.evolution_instances FROM authenticated;

DROP POLICY IF EXISTS evolution_instances_insert ON public.evolution_instances;
DROP POLICY IF EXISTS evolution_instances_update ON public.evolution_instances;
DROP POLICY IF EXISTS evolution_instances_delete ON public.evolution_instances;

COMMENT ON TABLE public.evolution_instances IS
  'Configuração de uma instância WhatsApp via QRCode (Evolution Go), 1:1 com channels.type=whatsapp_qr. Escrita só por service_role (124): o servidor usa estas colunas com a chave global da Evolution. Segredos ficam em evolution_instance_secrets.';

-- ------------------------------------------------------------
-- Asserções — falham alto de propósito
-- ------------------------------------------------------------
DO $$
DECLARE
  v_role TEXT;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(v_role, 'public.evolution_instances',
                           'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
       OR has_any_column_privilege(v_role, 'public.evolution_instances',
                                   'INSERT, UPDATE') THEN
      RAISE EXCEPTION '124: % ainda escreve em evolution_instances.', v_role;
    END IF;
  END LOOP;

  IF NOT has_table_privilege('authenticated', 'public.evolution_instances', 'SELECT') THEN
    RAISE EXCEPTION '124: authenticated perdeu SELECT em evolution_instances.';
  END IF;

  IF NOT (has_table_privilege('service_role', 'public.evolution_instances', 'SELECT')
          AND has_table_privilege('service_role', 'public.evolution_instances', 'INSERT')
          AND has_table_privilege('service_role', 'public.evolution_instances', 'UPDATE')
          AND has_table_privilege('service_role', 'public.evolution_instances', 'DELETE')) THEN
    RAISE EXCEPTION '124: service_role perdeu privilegio em evolution_instances.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public' AND tablename = 'evolution_instances'
       AND cmd <> 'SELECT'
  ) THEN
    RAISE EXCEPTION '124: evolution_instances ainda tem policy de escrita.';
  END IF;
END;
$$;
