-- ============================================================
-- 120_profiles_insert_lockdown.sql — M-1 da revisão de segurança da SPEC 091
-- (`docs/spec-091-revisao-seguranca.md`; achado de 2026-12-22).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Independe da 118, 119 e 121. Depois de
-- aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-120-profiles-insert-lockdown.sql`.
--
-- Ordem de deploy: tanto faz (nenhum código grava em `profiles` pelo
-- navegador; conferido por busca em `src/`). Só acrescenta restrição.
--
-- O problema: a policy `profiles_insert` (017, L649) era só
--
--     FOR INSERT WITH CHECK (auth.uid() = user_id)
--
-- e o trigger `enforce_profile_privilege_columns` (034/069) é BEFORE
-- UPDATE: não vê INSERT. Um login SEM linha em `profiles` (o cadastro
-- engole falhas de bootstrap com `EXCEPTION WHEN OTHERS`, 067) podia,
-- pelo `supabase-js` do navegador e com o próprio JWT, inserir
--
--     { user_id: <ele>, account_id: <conta alheia>, account_role: 'owner' }
--
-- e virar dono de uma conta que não é dele: todo `is_account_member(...)`
-- passaria a aceitá-lo. A guarda de UPDATE (034) existe exatamente para
-- impedir isso; o INSERT era o furo equivalente.
--
-- Por que fechar o INSERT por inteiro (e não validar colunas na policy):
-- ninguém insere em `profiles` pela sessão do usuário.
--   - cadastro: `handle_new_user()` (001/017/067), SECURITY DEFINER, dono
--     `postgres` (a RLS não se aplica ao dono da tabela);
--   - aceite de convite e troca de titular: RPCs SECURITY DEFINER da
--     018/019/039/074/081, que só fazem UPDATE em `profiles`;
--   - `service_role` (BYPASSRLS) nas rotas do servidor.
-- Busca por `.from('profiles')` com `insert`/`upsert`/`delete` em `src/`: zero.
-- `profile-form.tsx` só faz UPDATE do próprio `full_name`/`avatar_url`.
--
-- Revisão das demais policies de `profiles`:
--   - `profiles_update` (USING e WITH CHECK `auth.uid() = user_id`) +
--     trigger 034/069: o usuário só toca a própria linha e não muda
--     `account_role`, `account_id` nem `blocked_*`. Sem brecha de
--     privilégio. Restam colunas livres e sem efeito de autorização:
--     `full_name`, `avatar_url`, `email` (já mitigado: o app não confia
--     nele, S-3/118), `beta_features` (flag de recurso beta, o dono já a
--     alterava pelo Studio) e `role` (legado, "unused", 017 L31). Não
--     mexo: mexer quebraria o perfil (`profile-form.tsx`) sem ganho.
--   - DELETE: não existe policy, então a RLS já nega. Fica explícito na
--     ACL abaixo (REVOKE), junto de TRUNCATE/TRIGGER, que NÃO passam pela
--     RLS (mesma lição do S-7/118). O PostgREST não expõe TRUNCATE, mas
--     não há razão para o privilégio existir.
--   - SELECT (`auth.uid() = user_id OR is_account_member(account_id)`): o
--     escopo é a própria conta; sem mudança.
--
-- Reverter (se algo legítimo quebrar; o que quebraria é um fluxo que
-- insere em `profiles` com a sessão do usuário, que não existe):
--   DROP POLICY IF EXISTS profiles_insert ON public.profiles;
--   CREATE POLICY profiles_insert ON public.profiles FOR INSERT
--     WITH CHECK (auth.uid() = user_id);   -- NÃO recomendado: reabre o M-1
--   GRANT INSERT, DELETE ON public.profiles TO authenticated;
-- ============================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION '120: public.profiles ausente.' USING ERRCODE = '55006';
  END IF;
  -- O trigger de UPDATE que esta migração NÃO substitui precisa existir:
  -- sem ele a defesa em profundidade do UPDATE já não está lá.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                  WHERE t.tgrelid = 'public.profiles'::regclass
                    AND t.tgname = 'enforce_profile_privilege_columns'
                    AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION '120: trigger enforce_profile_privilege_columns ausente em profiles — rode a 034/069 primeiro.'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 1) Policy de INSERT: ninguém insere pela sessão
-- ------------------------------------------------------------
-- `TO authenticated`: `anon` nem tem policy (RLS sem policy nega).
-- `WITH CHECK (false)` e não "sem policy": documenta a intenção e mantém o
-- nome `profiles_insert` (o da 017), para quem procurar a policy pelo nome.
DROP POLICY IF EXISTS profiles_insert ON public.profiles;
CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (false);

COMMENT ON POLICY profiles_insert ON public.profiles IS
  'SPEC 091 M-1: ninguem insere em profiles pela sessao. O cadastro (handle_new_user) e as RPCs DEFINER rodam como postgres; as rotas do servidor usam service_role.';

-- ------------------------------------------------------------
-- 2) ACL: sem INSERT/DELETE/TRUNCATE/TRIGGER para PUBLIC, anon, authenticated
-- ------------------------------------------------------------
-- Um comando por papel (lição da 097/116: o privilégio padrão é nominal).
-- SELECT e UPDATE ficam (leitura da conta e o UPDATE do próprio perfil).
-- `service_role` mantém tudo (grant próprio, não depende destes REVOKEs).
REVOKE INSERT, DELETE, TRUNCATE, TRIGGER ON TABLE public.profiles FROM PUBLIC;
REVOKE INSERT, DELETE, TRUNCATE, TRIGGER ON TABLE public.profiles FROM anon;
REVOKE INSERT, DELETE, TRUNCATE, TRIGGER ON TABLE public.profiles FROM authenticated;

-- ------------------------------------------------------------
-- 3) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_n     INTEGER;
  v_check TEXT;
BEGIN
  -- 3.1 Uma única policy de INSERT, e ela nega tudo.
  SELECT count(*) INTO v_n
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd IN ('INSERT', 'ALL');
  IF v_n <> 1 THEN
    RAISE EXCEPTION '120: profiles tem % policy(ies) de INSERT/ALL (esperado 1).', v_n USING ERRCODE = '55006';
  END IF;
  SELECT with_check INTO v_check
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_insert' AND cmd = 'INSERT';
  IF v_check IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION '120: profiles_insert nao e WITH CHECK (false): %.', COALESCE(v_check, '(ausente)') USING ERRCODE = '55006';
  END IF;

  -- 3.2 Nenhuma policy de DELETE (a RLS nega por omissão) e RLS ligada.
  IF EXISTS (SELECT 1 FROM pg_policies
              WHERE schemaname = 'public' AND tablename = 'profiles' AND cmd = 'DELETE') THEN
    RAISE EXCEPTION '120: profiles ganhou uma policy de DELETE.' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname = 'profiles' AND c.relrowsecurity) THEN
    RAISE EXCEPTION '120: profiles sem RLS ligada.' USING ERRCODE = '55006';
  END IF;

  -- 3.3 ACL: anon/authenticated sem INSERT, DELETE, TRUNCATE, TRIGGER; o
  -- que o app usa (SELECT, UPDATE) e o service_role seguem.
  IF has_table_privilege('anon', 'public.profiles', 'INSERT, DELETE, TRUNCATE, TRIGGER')
     OR has_table_privilege('authenticated', 'public.profiles', 'INSERT, DELETE, TRUNCATE, TRIGGER')
     OR has_any_column_privilege('anon', 'public.profiles', 'INSERT')
     OR has_any_column_privilege('authenticated', 'public.profiles', 'INSERT') THEN
    RAISE EXCEPTION '120: anon ou authenticated ainda tem INSERT/DELETE/TRUNCATE/TRIGGER em profiles.' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('authenticated', 'public.profiles', 'SELECT')
          AND has_table_privilege('authenticated', 'public.profiles', 'UPDATE')) THEN
    RAISE EXCEPTION '120: authenticated perdeu SELECT/UPDATE em profiles (o perfil e a equipe quebrariam).' USING ERRCODE = '55006';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.profiles', 'SELECT')
          AND has_table_privilege('service_role', 'public.profiles', 'INSERT')
          AND has_table_privilege('service_role', 'public.profiles', 'UPDATE')
          AND has_table_privilege('service_role', 'public.profiles', 'DELETE')) THEN
    RAISE EXCEPTION '120: service_role sem privilegio em profiles (as rotas do servidor quebrariam).' USING ERRCODE = '55006';
  END IF;

  -- 3.4 O cadastro segue de pé: handle_new_user continua DEFINER, dono
  -- postgres (a RLS não se aplica ao dono da tabela).
  IF NOT EXISTS (SELECT 1 FROM pg_proc
                  WHERE oid = 'public.handle_new_user()'::regprocedure
                    AND prosecdef AND pg_get_userbyid(proowner) = 'postgres') THEN
    RAISE EXCEPTION '120: handle_new_user nao e SECURITY DEFINER de dono postgres — o cadastro quebraria.' USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c
                  WHERE c.oid = 'public.profiles'::regclass AND pg_get_userbyid(c.relowner) = 'postgres'
                    AND NOT c.relforcerowsecurity) THEN
    RAISE EXCEPTION '120: profiles nao e de dono postgres sem FORCE RLS — o INSERT do cadastro seria barrado.' USING ERRCODE = '55006';
  END IF;
END;
$$;
