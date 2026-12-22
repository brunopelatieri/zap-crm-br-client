-- verify-seed-assistente.sql — ensaio REVERTIDO do seed do assistente por
-- plano e do piloto por conta (SPEC 091 §10). NÃO é migração e NÃO aplica
-- nada: roda tudo dentro de um bloco que sempre termina em RAISE EXCEPTION,
-- e o Postgres desfaz planos, exceções, config, contadores e auditoria.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Pode rodar
-- antes ou depois de `supabase/setup/assistente-piloto.sql`; antes de
-- `supabase/setup/plans-seed-assistente.sql` é o uso esperado. O relatório
-- vem na mensagem do erro, que começa com `S_SEED_ASSISTENTE_TESTE_REVERTIDO`;
-- cada linha começa com `ok`, `FALHA` ou `info` (info não conta), e a última
-- diz quantas falharam. Depois de rodar, confira que nada ficou:
--   select code, features ? 'platform_assistant_enabled' as recurso,
--          limits ? 'assistant_messages_month' as quota
--     from plans order by sort_order;
--   select count(*) from platform_audit_log where actor like 'zz-seed-%';  -- 0
--
-- A lista de planos-alvo abaixo tem de ser IGUAL à de
-- `supabase/setup/plans-seed-assistente.sql`. O Grátis (`free`) fica FORA de
-- propósito (liberá-lo libera cadastros anônimos; ver o aviso no seed): o
-- ensaio confere que ele não está na lista e que o claim nele dá `feature_off`.
--
-- Usa uma conta-sonda real (owner/admin, não bloqueada, com account_plans)
-- e a move de plano DENTRO do teste para cobrir planos sem conta
-- (essential/professional no `vn`). Nenhum usuário sintético.
--
-- Cobre:
--   1. estrutura: plan_feature_strict e claim presentes, EXECUTE só
--      service_role;
--   2. o seed (mesclagem) em cada alvo presente: recurso true, quota
--      ratificada, resto da linha idêntico; alvo ausente = SKIP sem criar;
--      planos fora da lista intactos; segunda passada não muda nada;
--   3. por plano, a conta-sonda: plan_feature_strict e quota efetiva
--      (como o claim calcula); planos fora da lista resolvem o que eles
--      mesmos já diziam (no `vn` hoje: desligado, quota 0);
--   4. contas reais: cada uma resolve o que plano + exceção mandam;
--   5. a exceção da conta vence o plano (false, quota menor, piloto num
--      plano sem o recurso) e preserva as outras chaves;
--   6. ponta a ponta: claim_platform_assistant_message como service_role
--      (config de teste) devolve ok com o teto do plano, feature_off fora da
--      lista e quota_exceeded com quota 0;
--   7. reversão: as duas chaves saem, resto idêntico, tudo volta a
--      desligado/0 (falha fechada).

DO $$
DECLARE
  c_feature constant text   := 'platform_assistant_enabled';
  c_quota   constant text   := 'assistant_messages_month';
  c_keys    constant text[] := ARRAY['platform_assistant_enabled', 'assistant_messages_month'];

  v_alvos   jsonb;
  v_fotos   jsonb := '{}'::jsonb;
  v_hash_a  text;
  v_hash_b  text;
  v_snap_a  text;
  v_snap_b  text;
  r         record;
  v_row     plans%ROWTYPE;
  v_foto    jsonb;
  v_u       uuid;     -- owner/admin da conta-sonda
  v_a       uuid;     -- conta-sonda
  v_plan_a  uuid;     -- plano original da sonda
  v_over_a  jsonb;    -- exceção original da sonda
  v_pid     uuid;
  v_feat    boolean;
  v_lim     integer;
  v_exp_f   boolean;
  v_exp_l   integer;
  v_out     text;
  v_used    integer;
  v_lret    integer;
  v_n       integer;
  v_fn      text;
  v_r       text := '';
  v_fail    integer;
BEGIN
  SELECT jsonb_object_agg(code, quota) INTO v_alvos
    FROM (VALUES
      -- ('free', 20) FICA FORA: ver o aviso no cabeçalho do seed (cadastros anônimos)
      ('essential',    100),
      ('professional', 300),
      ('enterprise',   1000),
      ('vn_personal',  300)
      -- , ('valen_ranch_personal', 300)  -- CLIENTE REAL: só por decisão explícita do mantenedor
    ) AS t(code, quota);

  -- ---------- Dados ----------
  SELECT p.user_id, p.account_id INTO v_u, v_a
    FROM profiles p
    JOIN accounts a ON a.id = p.account_id
   WHERE p.blocked_at IS NULL
     AND a.blocked_at IS NULL
     AND p.account_role IN ('owner', 'admin')
     AND EXISTS (SELECT 1 FROM account_plans ap WHERE ap.account_id = a.id)
   ORDER BY p.user_id LIMIT 1;
  IF v_u IS NULL THEN
    RAISE EXCEPTION 'S_SEED_ASSISTENTE_TESTE_ABORTADO precisa de um owner/admin numa conta nao bloqueada e com account_plans';
  END IF;
  SELECT plan_id, COALESCE(limit_overrides, '{}'::jsonb) INTO v_plan_a, v_over_a
    FROM account_plans WHERE account_id = v_a;

  -- ---------- 1) estrutura ----------
  FOREACH v_fn IN ARRAY ARRAY[
    'public.plan_feature_strict(uuid,text)',
    'public.claim_platform_assistant_message(uuid,uuid,integer)'
  ] LOOP
    IF to_regprocedure(v_fn) IS NULL THEN
      RAISE EXCEPTION 'S_SEED_ASSISTENTE_TESTE_ABORTADO % ausente: banco errado?', v_fn;
    END IF;
    v_r := v_r || CASE WHEN NOT has_function_privilege('anon', v_fn, 'EXECUTE')
                        AND NOT has_function_privilege('authenticated', v_fn, 'EXECUTE')
                        AND has_function_privilege('service_role', v_fn, 'EXECUTE')
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 1a. %s: EXECUTE so service_role', v_fn) || E'\n';
  END LOOP;

  FOR r IN SELECT p.code,
                  p.features -> c_feature AS f,
                  p.limits -> c_quota AS q,
                  (SELECT count(*) FROM account_plans ap WHERE ap.plan_id = p.id) AS contas
             FROM plans p ORDER BY p.sort_order, p.code LOOP
    v_r := v_r || format('info  1b. antes: %s recurso=%s quota=%s contas=%s%s',
      r.code, COALESCE(r.f, 'null'::jsonb), COALESCE(r.q, 'null'::jsonb), r.contas,
      CASE WHEN v_alvos ? r.code THEN ' (alvo)' ELSE '' END) || E'\n';
  END LOOP;

  -- ---------- 2) o seed: mesclagem por code ----------
  -- O Grátis não é alvo: se alguém o puser na lista, o ensaio acusa.
  v_r := v_r || CASE WHEN NOT (v_alvos ? 'free') THEN 'ok   ' ELSE 'FALHA' END
        || ' 2-. plano free (Gratis) fora da lista do seed' || E'\n';

  -- Alvos que já têm uma das chaves com valor DIFERENTE do alvo: o seed
  -- abortaria (SEED_ASSISTENTE_ABORTADO) sem `v_sobrescrever := true`.
  FOR r IN SELECT p.code,
                  p.features -> c_feature AS f,
                  p.limits -> c_quota AS q,
                  (v_alvos ->> p.code)::integer AS alvo
             FROM plans p WHERE v_alvos ? p.code ORDER BY p.code LOOP
    IF (r.f IS NOT NULL AND r.f IS DISTINCT FROM 'true'::jsonb)
       OR (r.q IS NOT NULL AND r.q IS DISTINCT FROM to_jsonb(r.alvo)) THEN
      v_r := v_r || format('info  2-. %s ja tem recurso=%s quota=%s (alvo true e %s): o seed abortaria sem v_sobrescrever',
        r.code, COALESCE(r.f, 'null'::jsonb), COALESCE(r.q, 'null'::jsonb), r.alvo) || E'\n';
    END IF;
  END LOOP;

  SELECT COALESCE(md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.code)), '')
    INTO v_hash_a FROM plans p WHERE NOT (v_alvos ? p.code);
  FOR r IN SELECT key AS code FROM jsonb_each(v_alvos) LOOP
    SELECT * INTO v_row FROM plans WHERE code = r.code;
    IF FOUND THEN
      v_fotos := v_fotos || jsonb_build_object(r.code,
        (to_jsonb(v_row) - 'features' - 'limits' - 'updated_at')
        || jsonb_build_object('__f', v_row.features - c_feature, '__l', v_row.limits - c_quota));
    END IF;
  END LOOP;

  FOR r IN SELECT key AS code, value::text::integer AS quota FROM jsonb_each(v_alvos) ORDER BY key LOOP
    UPDATE plans
       SET features = features || jsonb_build_object(c_feature, true),
           limits   = limits   || jsonb_build_object(c_quota, r.quota)
     WHERE code = r.code;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n = 0 THEN
      v_r := v_r || CASE WHEN NOT EXISTS (SELECT 1 FROM plans WHERE code = r.code) THEN 'ok   ' ELSE 'FALHA' END
            || format(' 2a. %s ausente: SKIP, nenhum plano criado', r.code) || E'\n';
      CONTINUE;
    END IF;
    SELECT * INTO v_row FROM plans WHERE code = r.code;
    v_foto := (to_jsonb(v_row) - 'features' - 'limits' - 'updated_at')
              || jsonb_build_object('__f', v_row.features - c_feature, '__l', v_row.limits - c_quota);
    v_r := v_r || CASE WHEN v_row.features -> c_feature = 'true'::jsonb
                        AND v_row.limits -> c_quota = to_jsonb(r.quota)
                        AND v_foto = v_fotos -> r.code
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 2b. %s: recurso=%s quota=%s, resto da linha identico (esperado true e %s)',
               r.code, v_row.features -> c_feature, v_row.limits -> c_quota, r.quota) || E'\n';
  END LOOP;

  SELECT COALESCE(md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.code)), '')
    INTO v_hash_b FROM plans p WHERE NOT (v_alvos ? p.code);
  v_r := v_r || CASE WHEN v_hash_a = v_hash_b THEN 'ok   ' ELSE 'FALHA' END
        || ' 2c. planos fora da lista intactos (linha inteira)' || E'\n';

  -- Segunda passada: idempotente (mesmo jsonb, nada difere).
  SELECT md5(string_agg(code || features::text || limits::text, '|' ORDER BY code)) INTO v_snap_a FROM plans;
  FOR r IN SELECT key AS code, value::text::integer AS quota FROM jsonb_each(v_alvos) LOOP
    UPDATE plans
       SET features = features || jsonb_build_object(c_feature, true),
           limits   = limits   || jsonb_build_object(c_quota, r.quota)
     WHERE code = r.code;
  END LOOP;
  SELECT md5(string_agg(code || features::text || limits::text, '|' ORDER BY code)) INTO v_snap_b FROM plans;
  v_r := v_r || CASE WHEN v_snap_a = v_snap_b THEN 'ok   ' ELSE 'FALHA' END
        || ' 2d. segunda passada do seed nao muda features/limits' || E'\n';

  -- ---------- 3) por plano, com a conta-sonda ----------
  -- Fora da lista, o esperado é o que o próprio plano já diz (o seed não o
  -- toca): no `vn` hoje, desligado e 0; um plano de teste do roteiro
  -- (ex.: `teste-assistente`) pode ter o recurso de propósito.
  FOR r IN SELECT p.id, p.code,
                  (v_alvos ->> p.code)::integer AS quota,
                  COALESCE((p.features ->> c_feature)::boolean, false) AS f_plano,
                  COALESCE(NULLIF(p.limits ->> c_quota, '')::integer, 0) AS l_plano
             FROM plans p ORDER BY p.sort_order, p.code LOOP
    UPDATE account_plans
       SET plan_id = r.id, limit_overrides = v_over_a - c_keys
     WHERE account_id = v_a;
    v_feat := public.plan_feature_strict(v_a, c_feature);
    SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0) INTO v_lim
      FROM account_plans ap JOIN plans p ON p.id = ap.plan_id WHERE ap.account_id = v_a;
    IF r.quota IS NOT NULL THEN
      v_r := v_r || CASE WHEN v_feat AND v_lim = r.quota THEN 'ok   ' ELSE 'FALHA' END
            || format(' 3a. sonda no plano %s: plan_feature_strict=%s, quota efetiva=%s (esperado true e %s)',
                 r.code, v_feat, v_lim, r.quota) || E'\n';
    ELSE
      v_r := v_r || CASE WHEN v_feat = r.f_plano AND v_lim = r.l_plano THEN 'ok   ' ELSE 'FALHA' END
            || format(' 3b. sonda no plano %s (fora da lista, intacto): plan_feature_strict=%s, quota efetiva=%s (esperado %s e %s)',
                 r.code, v_feat, v_lim, r.f_plano, r.l_plano) || E'\n';
    END IF;
  END LOOP;
  UPDATE account_plans SET plan_id = v_plan_a, limit_overrides = v_over_a WHERE account_id = v_a;

  -- ---------- 4) contas reais ----------
  v_n := 0;
  FOR r IN SELECT ap.account_id, p.code, COALESCE(ap.limit_overrides, '{}'::jsonb) AS o, p.features, p.limits
             FROM account_plans ap JOIN plans p ON p.id = ap.plan_id LOOP
    v_exp_f := COALESCE(((r.features || r.o) ->> c_feature)::boolean, false);
    v_exp_l := COALESCE(NULLIF((r.limits || r.o) ->> c_quota, '')::integer, 0);
    v_feat  := public.plan_feature_strict(r.account_id, c_feature);
    IF v_feat IS DISTINCT FROM v_exp_f
       OR (v_alvos ? r.code AND NOT (r.o ? c_feature) AND NOT v_feat) THEN
      v_n := v_n + 1;
      v_r := v_r || format('FALHA 4a. conta %s (plano %s): plan_feature_strict=%s, esperado %s', r.account_id, r.code, v_feat, v_exp_f) || E'\n';
    END IF;
    v_r := v_r || format('info  4b. conta %s plano %s: recurso=%s quota=%s%s',
      left(r.account_id::text, 8), r.code, v_feat, v_exp_l,
      CASE WHEN r.o ?| c_keys THEN ' (excecao propria)' ELSE '' END) || E'\n';
  END LOOP;
  IF v_n = 0 THEN
    v_r := v_r || 'ok    4a. toda conta real resolve o que plano + excecao mandam' || E'\n';
  END IF;

  -- ---------- 5) a exceção da conta vence o plano ----------
  SELECT id INTO v_pid FROM plans WHERE v_alvos ? code ORDER BY sort_order LIMIT 1;
  UPDATE account_plans
     SET plan_id = v_pid,
         limit_overrides = (v_over_a - c_keys) || jsonb_build_object(c_feature, false, 'zz_seed_outra', 1)
   WHERE account_id = v_a;
  v_feat := public.plan_feature_strict(v_a, c_feature);
  v_r := v_r || CASE WHEN NOT v_feat THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5a. excecao false num plano com o recurso: %s (esperado false)', v_feat) || E'\n';

  UPDATE account_plans
     SET limit_overrides = (limit_overrides - c_feature) || jsonb_build_object(c_quota, 7)
   WHERE account_id = v_a;
  SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0) INTO v_lim
    FROM account_plans ap JOIN plans p ON p.id = ap.plan_id WHERE ap.account_id = v_a;
  v_r := v_r || CASE WHEN v_lim = 7 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 5b. excecao de quota 7 num plano com outra quota: %s (esperado 7)', v_lim) || E'\n';

  -- Piloto (mesma mescla de assistente-piloto.sql) num plano FORA da lista.
  SELECT id INTO v_pid FROM plans
   WHERE NOT (v_alvos ? code)
     AND NOT COALESCE((features ->> c_feature)::boolean, false)
     AND NOT (limits ? c_quota)
   ORDER BY sort_order LIMIT 1;
  IF v_pid IS NULL THEN
    v_r := v_r || 'ok    5c. PULADO: nao ha plano fora da lista e sem o recurso' || E'\n';
  ELSE
    UPDATE account_plans
       SET plan_id = v_pid,
           limit_overrides = (v_over_a - c_keys) || jsonb_build_object('zz_seed_outra', 1)
                             || jsonb_build_object(c_feature, true, c_quota, 100)
     WHERE account_id = v_a;
    v_feat := public.plan_feature_strict(v_a, c_feature);
    SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0) INTO v_lim
      FROM account_plans ap JOIN plans p ON p.id = ap.plan_id WHERE ap.account_id = v_a;
    v_r := v_r || CASE WHEN v_feat AND v_lim = 100 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5c. piloto num plano sem o recurso: recurso=%s quota=%s (esperado true e 100)', v_feat, v_lim) || E'\n';

    -- Reversão do piloto: sai só o par do assistente.
    UPDATE account_plans SET limit_overrides = limit_overrides - c_keys WHERE account_id = v_a;
    v_feat := public.plan_feature_strict(v_a, c_feature);
    SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0) INTO v_lim
      FROM account_plans ap JOIN plans p ON p.id = ap.plan_id WHERE ap.account_id = v_a;
    v_r := v_r || CASE WHEN NOT v_feat AND v_lim = 0
                        AND (SELECT limit_overrides FROM account_plans WHERE account_id = v_a)
                            = (v_over_a - c_keys) || jsonb_build_object('zz_seed_outra', 1)
                   THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5d. piloto revertido: recurso=%s quota=%s, outras chaves da excecao preservadas (esperado false e 0)', v_feat, v_lim) || E'\n';
  END IF;

  -- ---------- 6) ponta a ponta: o claim como o widget chama ----------
  INSERT INTO platform_assistant_config (id, provider, model, api_key, is_active, daily_token_budget)
  VALUES (TRUE, 'openrouter', 'zz-model', 'zz-cifrada', TRUE, 1000000000000)
  ON CONFLICT (id) DO UPDATE SET api_key = 'zz-cifrada', is_active = TRUE, model = 'zz-model',
                                 daily_token_budget = 1000000000000;

  FOR r IN SELECT p.id, p.code, (v_alvos ->> p.code)::integer AS quota,
                  COALESCE((p.features ->> c_feature)::boolean, false) AS f_plano
             FROM plans p ORDER BY p.sort_order, p.code LOOP
    UPDATE account_plans SET plan_id = r.id, limit_overrides = v_over_a - c_keys WHERE account_id = v_a;
    DELETE FROM account_usage_counters WHERE account_id = v_a AND metric LIKE 'assistant_messages:%';
    SET LOCAL ROLE service_role;
    SELECT outcome, used, "limit" INTO v_out, v_used, v_lret FROM claim_platform_assistant_message(v_a, v_u, 1000000);
    RESET ROLE;
    IF r.quota IS NOT NULL AND r.quota > 0 THEN
      v_r := v_r || CASE WHEN v_out = 'ok' AND v_lret = r.quota THEN 'ok   ' ELSE 'FALHA' END
            || format(' 6a. claim no plano %s: %s, limit %s (esperado ok e %s)', r.code, v_out, v_lret, r.quota) || E'\n';
    ELSIF r.quota IS NULL AND NOT r.f_plano THEN
      v_r := v_r || CASE WHEN v_out = 'feature_off' THEN 'ok   ' ELSE 'FALHA' END
            || format(' 6b. claim no plano %s (fora da lista): %s (esperado feature_off)', r.code, v_out) || E'\n';
    ELSIF r.quota IS NULL THEN
      v_r := v_r || format('info  6b. claim no plano %s (fora da lista, com o recurso no proprio plano): %s, limit %s', r.code, v_out, v_lret) || E'\n';
    END IF;
  END LOOP;

  SELECT id INTO v_pid FROM plans WHERE v_alvos ? code ORDER BY sort_order LIMIT 1;
  UPDATE account_plans
     SET plan_id = v_pid, limit_overrides = (v_over_a - c_keys) || jsonb_build_object(c_quota, 0)
   WHERE account_id = v_a;
  SET LOCAL ROLE service_role;
  SELECT outcome INTO v_out FROM claim_platform_assistant_message(v_a, v_u, 1000000);
  RESET ROLE;
  v_r := v_r || CASE WHEN v_out = 'quota_exceeded' THEN 'ok   ' ELSE 'FALHA' END
        || format(' 6c. claim com quota 0 (excecao): %s (esperado quota_exceeded)', v_out) || E'\n';
  UPDATE account_plans SET plan_id = v_plan_a, limit_overrides = v_over_a WHERE account_id = v_a;

  -- ---------- 7) reversão do seed ----------
  FOR r IN SELECT key AS code FROM jsonb_each(v_alvos) LOOP
    UPDATE plans SET features = features - c_feature, limits = limits - c_quota WHERE code = r.code;
  END LOOP;
  v_n := 0;
  FOR r IN SELECT key AS code FROM jsonb_each(v_alvos) LOOP
    SELECT * INTO v_row FROM plans WHERE code = r.code;
    CONTINUE WHEN NOT FOUND;
    v_foto := (to_jsonb(v_row) - 'features' - 'limits' - 'updated_at')
              || jsonb_build_object('__f', v_row.features - c_feature, '__l', v_row.limits - c_quota);
    IF v_row.features ? c_feature OR v_row.limits ? c_quota OR v_foto IS DISTINCT FROM v_fotos -> r.code THEN
      v_n := v_n + 1;
    END IF;
    UPDATE account_plans SET plan_id = v_row.id, limit_overrides = v_over_a - c_keys WHERE account_id = v_a;
    v_feat := public.plan_feature_strict(v_a, c_feature);
    SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0) INTO v_lim
      FROM account_plans ap JOIN plans p ON p.id = ap.plan_id WHERE ap.account_id = v_a;
    IF v_feat OR v_lim <> 0 THEN
      v_n := v_n + 1;
    END IF;
  END LOOP;
  UPDATE account_plans SET plan_id = v_plan_a, limit_overrides = v_over_a WHERE account_id = v_a;
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 7a. reversao: chaves fora, resto identico, sonda desligada e quota 0 em todo alvo (%s problema(s))', v_n) || E'\n';

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / 5;
  RAISE EXCEPTION E'S_SEED_ASSISTENTE_TESTE_REVERTIDO\n%\nFalhas: %', v_r, v_fail;
END;
$$;
