-- verify-124-evolution-instances-write-lockdown.sql — conferência da 124
-- (`evolution_instances` escrita só pelo servidor). NÃO é migração.
--
-- Para o SQL Editor (ou MCP) do projeto confirmado: o `vn`. Rode DEPOIS de
-- aplicar a 124 (rodar ANTES mostra as FALHAs que ela corrige). Uma
-- consulta só. Os testes rodam DENTRO de um bloco que sempre termina em
-- RAISE EXCEPTION: o Postgres desfaz tudo (usuários sintéticos, contas,
-- canais, instâncias e escritas). O relatório vem na mensagem do erro, que
-- começa com `M124_TESTE_REVERTIDO`; cada linha começa com `ok` ou `FALHA`
-- e a última diz quantas falharam. Depois, confira que
--   select count(*) from auth.users where email like 'zz-verify-124-%'
-- dá 0.
--
-- Usuários SINTÉTICOS: A (dono da conta SA, o "atacante") e B (dono da
-- conta SB, a "vítima"). Nenhuma conta real é tocada e nada chama a VPS.
--
-- ROTEIRO COMPLETO
--
-- 1. Antes de aplicar, só leitura. Em banco que já tem instâncias (fork ou
--    futuro), procure linha adulterada; as três contagens devem dar 0:
--
--      SELECT
--        count(*) FILTER (WHERE i.remote_instance_id !~*
--          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') AS id_nao_uuid,
--        count(*) FILTER (WHERE c.account_id <> i.account_id) AS canal_de_outra_conta,
--        count(i.remote_instance_id) - count(DISTINCT i.remote_instance_id) AS id_repetido
--      FROM public.evolution_instances i
--      JOIN public.channels c ON c.id = i.channel_id;
--
--    No `vn`, em 2026-12-22, a tabela estava vazia.
-- 2. Aplique a 124 (só com confirmação do mantenedor) e rode
--    `get_advisors` (security).
-- 3. Rode este arquivo. Esperado: `FALHAS: 0`; depois, 0 usuários
--    `zz-verify-124-%`.
-- 4. Com o código novo no ar e uma conta de teste na aba "WhatsApp
--    QRCode", confirme que o app segue gravando pelo servidor: criar
--    instância, ver o QR, parear, ligar a checagem de número, renomear,
--    desconectar e reconectar, excluir. Depois de excluir, a instância
--    some da VPS e o canal fica `disabled`.

DO $$
DECLARE
  v_a      UUID := gen_random_uuid();
  v_b      UUID := gen_random_uuid();
  v_sa     UUID;
  v_sb     UUID;
  v_ch_a   UUID;
  v_ch_a2  UUID;
  v_ch_b   UUID;
  v_inst_a UUID;
  v_inst_b UUID;
  v_rem_a  TEXT := gen_random_uuid()::text;
  v_rem_b  TEXT := gen_random_uuid()::text;
  v_n      INTEGER;
  v_msg    TEXT;
  v_r      TEXT := '';
  v_fail   INT;
  v_role   TEXT;
  v_case   RECORD;
BEGIN
  -- ---------- 1) catálogo ----------
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    v_r := v_r || CASE WHEN NOT has_table_privilege(v_role, 'public.evolution_instances',
                              'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
                        AND NOT has_any_column_privilege(v_role, 'public.evolution_instances',
                              'INSERT, UPDATE')
                   THEN 'ok   ' ELSE 'FALHA' END
          || ' 1a. ' || v_role || ' sem INSERT/UPDATE/DELETE/TRUNCATE/TRIGGER (tabela e coluna)' || E'\n';
  END LOOP;
  v_r := v_r || CASE WHEN has_table_privilege('authenticated', 'public.evolution_instances', 'SELECT')
                      AND has_table_privilege('service_role', 'public.evolution_instances', 'INSERT')
                      AND has_table_privilege('service_role', 'public.evolution_instances', 'UPDATE')
                      AND has_table_privilege('service_role', 'public.evolution_instances', 'DELETE')
                 THEN 'ok   ' ELSE 'FALHA' END
        || ' 1b. authenticated mantem SELECT; service_role mantem a escrita' || E'\n';
  SELECT count(*) INTO v_n FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'evolution_instances' AND cmd <> 'SELECT';
  v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
        || format(' 1c. policies de escrita: %s (esperado 0)', v_n) || E'\n';

  -- ---------- Dados ----------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                          email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  SELECT u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'zz-verify-124-' || u || '@example.invalid', '', now(), now(), now(),
         '{}'::jsonb, '{}'::jsonb
    FROM unnest(ARRAY[v_a, v_b]) AS u;
  SELECT id INTO v_sa FROM accounts WHERE owner_user_id = v_a;
  SELECT id INTO v_sb FROM accounts WHERE owner_user_id = v_b;
  IF v_sa IS NULL OR v_sb IS NULL THEN
    RAISE EXCEPTION 'M124_TESTE_ABORTADO o trigger de cadastro nao criou as contas';
  END IF;

  -- A cria dois canais QR: folga na quota (072) para o teste não depender
  -- do plano padrão.
  UPDATE account_plans
     SET limit_overrides = COALESCE(limit_overrides, '{}'::jsonb)
                           || '{"channels_whatsapp_qr": 5}'::jsonb
   WHERE account_id IN (v_sa, v_sb);

  INSERT INTO channels (account_id, user_id, type, name)
  VALUES (v_sa, v_a, 'whatsapp_qr', 'zz-124 A') RETURNING id INTO v_ch_a;
  INSERT INTO channels (account_id, user_id, type, name)
  VALUES (v_sa, v_a, 'whatsapp_qr', 'zz-124 A livre') RETURNING id INTO v_ch_a2;
  INSERT INTO channels (account_id, user_id, type, name)
  VALUES (v_sb, v_b, 'whatsapp_qr', 'zz-124 B') RETURNING id INTO v_ch_b;

  -- ---------- 2) service_role (o caminho do app) segue criando ----------
  BEGIN
    SET LOCAL ROLE service_role;
    INSERT INTO evolution_instances (channel_id, account_id, remote_instance_id, remote_instance_name)
    VALUES (v_ch_a, v_sa, v_rem_a, 'zz-124-a-' || v_a) RETURNING id INTO v_inst_a;
    INSERT INTO evolution_instances (channel_id, account_id, remote_instance_id, remote_instance_name)
    VALUES (v_ch_b, v_sb, v_rem_b, 'zz-124-b-' || v_b) RETURNING id INTO v_inst_b;
    UPDATE evolution_instances SET harvested_count = 1 WHERE id = v_inst_a;
    RESET ROLE;
    v_r := v_r || 'ok    2a. service_role insere e atualiza instancia' || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RAISE EXCEPTION 'M124_TESTE_ABORTADO service_role nao escreveu: %', v_msg;
  END;

  -- ---------- 3) admin da conta A (dono) NAO escreve direto ----------
  PERFORM set_config('request.jwt.claims',
                     json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_a::text, true);

  FOR v_case IN
    SELECT * FROM (VALUES
      ('3a. UPDATE remote_instance_id com o id de B',
       format('UPDATE public.evolution_instances SET remote_instance_id = %L WHERE id = %L', v_rem_b, v_inst_a)),
      ('3b. UPDATE channel_id para o canal de B',
       format('UPDATE public.evolution_instances SET channel_id = %L WHERE id = %L', v_ch_b, v_inst_a)),
      ('3c. UPDATE remote_instance_name',
       format('UPDATE public.evolution_instances SET remote_instance_name = %L WHERE id = %L', 'zz-124-x', v_inst_a)),
      ('3d. UPDATE account_id para a conta B',
       format('UPDATE public.evolution_instances SET account_id = %L WHERE id = %L', v_sb, v_inst_a)),
      ('3e. UPDATE limit_overrides',
       format('UPDATE public.evolution_instances SET limit_overrides = %L::jsonb WHERE id = %L', '{"evolution_cold_send_per_day": 99999}', v_inst_a)),
      ('3f. INSERT de instancia na propria conta com o id de B',
       format('INSERT INTO public.evolution_instances (channel_id, account_id, remote_instance_id, remote_instance_name) VALUES (%L, %L, %L, %L)', v_ch_a2, v_sa, v_rem_b, 'zz-124-forjada')),
      ('3g. DELETE da propria instancia (deixaria a da VPS orfa)',
       format('DELETE FROM public.evolution_instances WHERE id = %L', v_inst_a))
    ) AS t(label, stmt)
  LOOP
    BEGIN
      SET LOCAL ROLE authenticated;
      EXECUTE v_case.stmt;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      RESET ROLE;
      v_r := v_r || format('FALHA %s: executou sem erro (%s linha[s])', v_case.label, v_n) || E'\n';
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || CASE WHEN v_msg LIKE 'permission denied for table evolution_instances%' THEN 'ok   ' ELSE 'FALHA' END
            || ' ' || v_case.label || ': ' || v_msg || E'\n';
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      RESET ROLE;
      v_r := v_r || 'FALHA ' || v_case.label || ': caiu em outro erro: ' || v_msg || E'\n';
    END;
  END LOOP;

  -- ---------- 4) leitura segue escopada por conta ----------
  BEGIN
    SET LOCAL ROLE authenticated;
    SELECT count(*) INTO v_n FROM public.evolution_instances WHERE id IN (v_inst_a, v_inst_b);
    RESET ROLE;
    v_r := v_r || CASE WHEN v_n = 1 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 4a. A le so a propria instancia: %s (esperado 1)', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 4a. A nao le a propria instancia: ' || v_msg || E'\n';
  END;

  -- ---------- 5) o cascade de canal segue apagando a instância ----------
  -- Pelo servidor: desde a 126, a sessão não apaga `channels`.
  BEGIN
    SET LOCAL ROLE service_role;
    DELETE FROM public.channels WHERE id = v_ch_a;
    RESET ROLE;
    SELECT count(*) INTO v_n FROM evolution_instances WHERE id = v_inst_a;
    v_r := v_r || CASE WHEN v_n = 0 THEN 'ok   ' ELSE 'FALHA' END
          || format(' 5a. service_role apaga o canal e a instancia cascateia: sobraram %s', v_n) || E'\n';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
    RESET ROLE;
    v_r := v_r || 'FALHA 5a. o cascade de channels falhou: ' || v_msg || E'\n';
  END;

  v_fail := (length(v_r) - length(replace(v_r, 'FALHA', ''))) / length('FALHA');
  RAISE EXCEPTION E'M124_TESTE_REVERTIDO\n%\nFALHAS: %', v_r, v_fail;
END;
$$;
