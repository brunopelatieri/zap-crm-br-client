-- ============================================================
-- 122_anon_write_privileges_lockdown.sql — folga de privilégio de `anon`
-- em tabelas de `public` (achado da conferência da 120, 2026-12-22).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Independe da 118–121. Depois de aplicar:
-- `get_advisors` (security) no `vn` e
-- `scripts/verify-122-anon-write-privileges.sql`.
--
-- Ordem de deploy: tanto faz (nenhum código usa `anon` para escrever; ver
-- abaixo). Só retira privilégio, nunca acrescenta.
--
-- O problema. A 091 fechou o PADRÃO para tabela NOVA ("tabela nova não dá
-- nada a anon"), mas declarou "o que já existe: nada é revogado aqui".
-- Resultado no `vn` em 2026-12-22: das 90 tabelas de `public`,
-- 57 ainda dão a `anon` algum de INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER:
-- 54 com o grant antigo completo do Supabase `anon = arwdDxtm` (SELECT,
-- INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN),
-- `profiles` com `anon = rwxm` depois da 120 (SELECT, UPDATE,
-- REFERENCES, MAINTAIN) e `account_activity_log` e
-- `whatsapp_billing_status` só com TRIGGER.
--
-- Hoje isso NÃO é explorável pelo PostgREST, e por isso é "folga" e não
-- vulnerabilidade aberta:
--   - toda policy de escrita que alcança `anon` (roles `{public}`) exige
--     `auth.uid()` ou `is_account_member(...)` / `can_*`, e a 090 revogou
--     o EXECUTE desses predicados de `anon`: o pedido anônimo cai em 42501
--     ou em zero linhas;
--   - mas TRUNCATE e TRIGGER NÃO passam por RLS (mesma lição do S-7/118 e
--     da 120), e um erro futuro de policy (`USING (true)`, predicado
--     reaberto a `anon`, tabela com RLS desligada) viraria escrita anônima
--     na hora, porque o privilégio de tabela já está lá.
--
-- Por que é seguro revogar (conferido; nada disto é suposição):
--   1. Código. Os únicos clientes que viajam com a chave anon são o
--      browser (`client.ts`), o SSR (`server.ts`) e o middleware; todos
--      carregam o JWT da sessão (papel `authenticated`) quando gravam. Sem
--      sessão, o que sobra é Auth (GoTrue, não é tabela) e a RPC
--      `peek_invitation` (DEFINER, EXECUTE de `anon` preservado: esta
--      migração não toca função). Formulário público (`/f`,
--      `/api/forms/public`), área do contato (`/area`), webhooks, convite
--      (`redeem`), cron e API pública (`/api/v1`) usam `service_role` ou
--      RPC DEFINER, nunca escrita de tabela como `anon`.
--   2. Banco. Policies de escrita para `anon`/`public`: todas dependem de
--      `auth.uid()` ou de predicado sem EXECUTE para `anon` (090). Nenhuma
--      tabela depende de privilégio de `anon` para uma escrita legítima.
--      Funções de `public` que `anon` ainda executa: `peek_invitation`
--      (DEFINER, legítima) e umas poucas INVOKER sujeitas a RLS (sem
--      o privilégio de tabela que esta migração retira, não escrevem).
--   3. Logs do `vn` (edge_logs, 24 h até 2026-12-22): zero POST/PATCH/PUT/
--      DELETE em /rest/v1 com papel `anon`; só `service_role` e
--      `authenticated`.
--
-- O que ESTA migração faz
--   - `anon` perde INSERT, UPDATE, DELETE, TRUNCATE e TRIGGER em toda
--     tabela de `public` (inclui `profiles`, o alvo da conferência da 120,
--     e a sobra `_039_assignment_backfill_snapshot`, que não é de nenhuma
--     migração do app).
--   - `anon` MANTÉM SELECT e REFERENCES: `plans` é o catálogo público
--     (090/091) e a leitura anônima das demais é outra decisão (a RLS já a
--     nega), listada no relatório da sessão, não aqui.
--
-- O que NÃO faz (de propósito)
--   - Não muda policy, trigger nem função. `profiles_update` e
--     `enforce_profile_privilege_columns` (034/069) seguem como estão.
--   - Não mexe em `authenticated` nem `service_role`: o app edita
--     `full_name`/`avatar_url` do próprio perfil pelo browser
--     (`profile-form.tsx`), então `authenticated` segue com SELECT e UPDATE
--     em `profiles`.
--   - Não revoga MAINTAIN (PG17: VACUUM/ANALYZE/REINDEX/CLUSTER/REFRESH/
--     LOCK; não altera dado e o PostgREST não o expõe) nem SELECT.
--   - Não toca sequência (anon já não tem nenhuma) nem view (nenhuma
--     view de `public` dá escrita a `anon`).
--
-- Tabela nova de migração futura: já nasce sem `anon` (091); esta
-- migração só limpa o legado. Re-rodar é inócuo.
--
-- Reverter (só se um fluxo anônimo legítimo aparecer, o que não existe hoje;
-- reabre a folga, então prefira consertar o fluxo para usar service_role):
--   GRANT INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER ON TABLE public.<tabela> TO anon;
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION '122: public.profiles ausente.' USING ERRCODE = '55006';
  END IF;
  -- O app depende deste privilégio de `authenticated`: se já faltar antes
  -- de esta migração rodar, o problema é anterior e não deve ser mascarado.
  IF NOT (has_table_privilege('authenticated', 'public.profiles', 'SELECT')
          AND has_table_privilege('authenticated', 'public.profiles', 'UPDATE')) THEN
    RAISE EXCEPTION '122: authenticated ja nao tem SELECT/UPDATE em profiles antes desta migracao.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 1) Alvo principal: profiles
-- ------------------------------------------------------------
-- Um comando por papel (lição da 097/116: o privilégio padrão é nominal).
-- `authenticated` não aparece: mantém SELECT e UPDATE.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER ON TABLE public.profiles FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER ON TABLE public.profiles FROM anon;

-- ------------------------------------------------------------
-- 2) Mesmo padrão nas demais tabelas de `public`
-- ------------------------------------------------------------
-- Laço no catálogo em vez de lista fixa: cobre toda tabela que ainda
-- carregue o legado (inclusive em fork/banco com tabelas a mais) e só toca
-- quem de fato tem o privilégio. Só tabelas comuns e particionadas
-- (relkind r/p); `format('%I.%I')` protege nome com caixa ou prefixo `_`.
-- Quem não tem o privilégio não gera comando (o REVOKE seria inócuo, mas
-- assim o NOTICE diz exatamente o que mudou).
DO $$
DECLARE
  r       RECORD;
  v_n     INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.oid, n.nspname, c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND (has_table_privilege('anon', c.oid, 'INSERT')
         OR has_table_privilege('anon', c.oid, 'UPDATE')
         OR has_table_privilege('anon', c.oid, 'DELETE')
         OR has_table_privilege('anon', c.oid, 'TRUNCATE')
         OR has_table_privilege('anon', c.oid, 'TRIGGER')
         -- GRANT por coluna não aparece em has_table_privilege; o REVOKE de
         -- tabela também remove os de coluna (mesma condição da asserção 3.1).
         OR has_any_column_privilege('anon', c.oid, 'INSERT')
         OR has_any_column_privilege('anon', c.oid, 'UPDATE'))
     ORDER BY c.relname
  LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER ON TABLE %I.%I FROM anon',
      r.nspname, r.relname);
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE '122: escrita/TRUNCATE/TRIGGER de anon revogados em % tabela(s) de public.', v_n;
END;
$$;

-- ------------------------------------------------------------
-- 3) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_bad TEXT;
BEGIN
  -- 3.1 Nenhuma tabela de public dá escrita/TRUNCATE/TRIGGER a anon, nem no
  -- nível de tabela nem no de coluna (um GRANT por coluna sobreviveria ao
  -- REVOKE de tabela).
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
    INTO v_bad
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p')
     AND (has_table_privilege('anon', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
       OR has_any_column_privilege('anon', c.oid, 'INSERT')
       OR has_any_column_privilege('anon', c.oid, 'UPDATE'));
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '122: anon ainda tem escrita/TRUNCATE/TRIGGER em: %.', v_bad USING ERRCODE = '55006';
  END IF;

  -- 3.2 O que o app usa segue de pé: o perfil edita-se pelo browser
  -- (authenticated: SELECT + UPDATE), o servidor usa service_role (tudo), e
  -- o catálogo de planos segue legível sem login.
  IF NOT (has_table_privilege('authenticated', 'public.profiles', 'SELECT')
          AND has_table_privilege('authenticated', 'public.profiles', 'UPDATE')) THEN
    RAISE EXCEPTION '122: authenticated perdeu SELECT/UPDATE em profiles (o perfil quebraria).' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.profiles', 'SELECT')
          AND has_table_privilege('service_role', 'public.profiles', 'INSERT')
          AND has_table_privilege('service_role', 'public.profiles', 'UPDATE')
          AND has_table_privilege('service_role', 'public.profiles', 'DELETE')) THEN
    RAISE EXCEPTION '122: service_role sem privilegio em profiles (as rotas do servidor quebrariam).' USING ERRCODE = '55006';
  END IF;
  IF to_regclass('public.plans') IS NOT NULL
     AND NOT has_table_privilege('anon', 'public.plans', 'SELECT') THEN
    RAISE EXCEPTION '122: anon perdeu SELECT em plans (o catalogo publico quebraria).' USING ERRCODE = '55006';
  END IF;

  -- 3.3 O convite anônimo (peek_invitation) segue executável: esta migração
  -- não toca função, mas é o único caminho anônimo de verdade.
  IF to_regprocedure('public.peek_invitation(text)') IS NOT NULL
     AND NOT has_function_privilege('anon', 'public.peek_invitation(text)', 'EXECUTE') THEN
    RAISE EXCEPTION '122: anon perdeu EXECUTE em peek_invitation (a pagina de convite quebraria).' USING ERRCODE = '55006';
  END IF;

  -- 3.4 O cadastro segue de pé: handle_new_user continua DEFINER, dono
  -- postgres (grava como o dono da tabela, sem depender de anon nem de
  -- authenticated).
  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE oid = 'public.handle_new_user()'::regprocedure
                    AND prosecdef AND pg_get_userbyid(proowner) = 'postgres') THEN
    RAISE EXCEPTION '122: handle_new_user nao e SECURITY DEFINER de dono postgres — o cadastro quebraria.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;
