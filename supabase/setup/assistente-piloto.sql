-- ============================================================
-- assistente-piloto.sql — liga o assistente da plataforma em 1 ou 2 contas
-- conhecidas, pela EXCEÇÃO da conta (SPEC 091 §10, A-18).
--
-- NÃO é migração (mesma regra de `plans-seed*.sql`): escolhe contas de UM
-- deployment. Escrita no banco de produção: só o mantenedor, pelo SQL
-- Editor do `vn` (confira o projeto antes de rodar).
--
-- ORDEM (docs/seed-assistente-planos.md):
--   1. ESTE arquivo: piloto em 1–2 contas do mantenedor, sem cliente real.
--   2. Avaliação das 30 perguntas + roteiro T-01…T-22
--      (docs/roteiro-configuracao-assistente.md, etapas 8 e 9).
--   3. Só então `plans-seed-assistente.sql` (recurso por plano).
--
-- O QUE FAZ: em `account_plans.limit_overrides` de cada conta listada, mescla
--   {"platform_assistant_enabled": true, "assistant_messages_month": 100}
-- (jsonb `||`: as outras exceções da conta ficam como estão). A exceção da
-- conta vence o plano (`plan_feature_strict`, 096; quota em
-- `claim_platform_assistant_message`, 115/118), então a conta ganha o recurso
-- mesmo num plano sem ele, e o teto mensal fica em 100 mesmo se o plano
-- disser outro número.
--
-- O QUE NÃO FAZ: não liga o interruptor "Assistente ligado" (console,
-- `/admin/assistant`). Sem config ativa (provedor, modelo, chave), o widget
-- continua sumido para todo mundo. Não toca em plano, preço, outra conta
-- nem outra chave da exceção.
--
-- COMO USAR
--   1. Ache o id da conta (consulta somente leitura logo abaixo).
--   2. No bloco DO, preencha `v_accounts` (1 ou 2 ids) e deixe
--      `v_acao := 'ligar'`. Vazio = o script recusa e nada muda.
--   3. Rode o arquivo inteiro. Qualquer problema vira erro
--      (PILOTO_ABORTADO / PILOTO_FALHOU) e o Postgres desfaz tudo; sem erro,
--      o resultado final lista conta a conta o que ficou valendo.
--   Rodar de novo com os mesmos ids não muda nada (idempotente).
--
-- REVERTER: mesmos ids em `v_accounts` e `v_acao := 'reverter'`. Remove só as
--   duas chaves da exceção (nada mais). A conta volta ao que o PLANO diz:
--   plano sem o recurso = desligado e quota 0 (falha fechada). Desligar
--   TUDO na hora, sem SQL: interruptor "Assistente ligado" no console.
--
-- ACHAR A CONTA (somente leitura; troque o e-mail):
--
--   SELECT pr.account_id, a.name AS conta, p.code AS plano,
--          pr.account_role, a.blocked_at, ap.limit_overrides
--     FROM auth.users u
--     JOIN profiles pr      ON pr.user_id = u.id
--     JOIN accounts a       ON a.id = pr.account_id
--     LEFT JOIN account_plans ap ON ap.account_id = a.id
--     LEFT JOIN plans p     ON p.id = ap.plan_id
--    WHERE lower(u.email) = lower('seu-email@exemplo.com');
--
--   Quem vai testar precisa ser `owner` ou `admin` dessa conta (o widget
--   recusa os outros papéis) e a conta não pode estar bloqueada.
--
-- Rastro: cada conta alterada grava uma linha em `platform_audit_log`
-- (action `plan.change`, actor `sql:setup/assistente-piloto`).
-- ============================================================

DO $$
DECLARE
  -- ============ PREENCHA ============
  -- 1 ou 2 contas. Ex.: ARRAY['00000000-0000-0000-0000-000000000000']::uuid[]
  v_accounts uuid[] := ARRAY[]::uuid[];
  -- 'ligar' ou 'reverter'
  v_acao     text   := 'ligar';
  -- ==================================

  c_feature  constant text    := 'platform_assistant_enabled';
  c_quota    constant text    := 'assistant_messages_month';
  c_keys     constant text[]  := ARRAY['platform_assistant_enabled', 'assistant_messages_month'];
  c_limit    constant integer := 100;  -- mensagens/mês do piloto
  c_max      constant integer := 2;    -- piloto é pequeno; mais que isso = seed por plano
  c_actor    constant text    := 'sql:setup/assistente-piloto';

  v_id       uuid;
  v_plan     text;
  v_blocked  timestamptz;
  v_before   jsonb;
  v_target   jsonb;
  v_after    jsonb;
  v_feat     boolean;
  v_lim      integer;
  v_r        text := '';
  v_changed  integer := 0;
BEGIN
  PERFORM set_config('zapcrm.assistente_piloto', '', false);

  -- ---------- Antes: entrada e estrutura (nada mudou ainda) ----------
  IF v_acao IS NULL OR v_acao NOT IN ('ligar', 'reverter') THEN
    RAISE EXCEPTION 'PILOTO_ABORTADO v_acao deve ser ligar ou reverter (veio %). Nada foi alterado.', v_acao;
  END IF;
  IF COALESCE(cardinality(v_accounts), 0) = 0 THEN
    RAISE EXCEPTION 'PILOTO_ABORTADO v_accounts esta vazio: preencha com 1 ou 2 ids (consulta no cabecalho). Nada foi alterado.';
  END IF;
  IF v_acao = 'ligar' AND cardinality(v_accounts) > c_max THEN
    RAISE EXCEPTION 'PILOTO_ABORTADO % contas: o piloto e de no maximo % (para mais, use plans-seed-assistente.sql depois da etapa 9). Nada foi alterado.',
      cardinality(v_accounts), c_max;
  END IF;
  IF cardinality(v_accounts) <> (SELECT count(DISTINCT x) FROM unnest(v_accounts) AS x) THEN
    RAISE EXCEPTION 'PILOTO_ABORTADO id repetido em v_accounts. Nada foi alterado.';
  END IF;
  IF to_regprocedure('public.plan_feature_strict(uuid,text)') IS NULL
     OR to_regprocedure('public.claim_platform_assistant_message(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'PILOTO_ABORTADO plan_feature_strict (096) ou claim_platform_assistant_message (115) ausente: banco errado? Nada foi alterado.';
  END IF;

  FOREACH v_id IN ARRAY v_accounts LOOP
    SELECT p.code, a.blocked_at INTO v_plan, v_blocked
      FROM accounts a
      JOIN account_plans ap ON ap.account_id = a.id
      JOIN plans p ON p.id = ap.plan_id
     WHERE a.id = v_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PILOTO_ABORTADO conta % nao existe ou nao tem account_plans. Nada foi alterado.', v_id;
    END IF;
    IF v_blocked IS NOT NULL THEN
      v_r := v_r || format('aviso  conta %s esta BLOQUEADA: o assistente recusa ate desbloquear', v_id) || E'\n';
    END IF;
  END LOOP;

  -- ---------- Escrita e verificação, conta a conta ----------
  FOREACH v_id IN ARRAY v_accounts LOOP
    SELECT COALESCE(ap.limit_overrides, '{}'::jsonb), p.code
      INTO v_before, v_plan
      FROM account_plans ap
      JOIN plans p ON p.id = ap.plan_id
     WHERE ap.account_id = v_id
       FOR UPDATE OF ap;

    IF v_acao = 'ligar' THEN
      v_target := v_before || jsonb_build_object(c_feature, true, c_quota, c_limit);
    ELSE
      v_target := v_before - c_keys;
    END IF;

    IF v_target IS DISTINCT FROM v_before THEN
      UPDATE account_plans SET limit_overrides = v_target WHERE account_id = v_id;
      INSERT INTO platform_audit_log (actor, action, account_id, payload)
      VALUES (c_actor, 'plan.change', v_id, jsonb_build_object(
        'planCode', NULL,
        'status', NULL,
        'limitOverridesChanged', true,
        'reason', CASE WHEN v_acao = 'ligar'
                       THEN format('SPEC 091 piloto do assistente: ligar (%s mensagens/mes)', c_limit)
                       ELSE 'SPEC 091 piloto do assistente: reverter' END));
      v_changed := v_changed + 1;
    END IF;

    -- Depois: só as duas chaves mudaram, e o efeito é o esperado.
    SELECT COALESCE(limit_overrides, '{}'::jsonb) INTO v_after FROM account_plans WHERE account_id = v_id;
    IF (v_after - c_keys) IS DISTINCT FROM (v_before - c_keys) THEN
      RAISE EXCEPTION 'PILOTO_FALHOU conta %: outra chave da excecao mudou (antes %, depois %). Tudo desfeito.',
        v_id, v_before - c_keys, v_after - c_keys;
    END IF;

    v_feat := public.plan_feature_strict(v_id, c_feature);
    SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0)
      INTO v_lim
      FROM account_plans ap JOIN plans p ON p.id = ap.plan_id
     WHERE ap.account_id = v_id;

    IF v_acao = 'ligar' THEN
      IF NOT v_feat OR v_lim <> c_limit THEN
        RAISE EXCEPTION 'PILOTO_FALHOU conta %: depois de ligar, recurso=% e quota=% (esperado true e %). Tudo desfeito.',
          v_id, v_feat, v_lim, c_limit;
      END IF;
    ELSIF v_after ?| c_keys THEN
      RAISE EXCEPTION 'PILOTO_FALHOU conta %: as chaves do assistente continuam na excecao (%). Tudo desfeito.', v_id, v_after;
    END IF;

    v_r := v_r || format('ok     conta %s (plano %s): %s; agora recurso=%s, quota=%s/mes%s',
      v_id, v_plan,
      CASE WHEN v_target IS DISTINCT FROM v_before THEN 'alterada' ELSE 'ja estava assim' END,
      v_feat, v_lim,
      CASE WHEN v_acao = 'reverter' AND v_feat THEN ' (o PLANO inclui o assistente)' ELSE '' END) || E'\n';
  END LOOP;

  v_r := v_r || format('PILOTO_OK acao=%s, contas=%s, alteradas=%s (o interruptor do console decide se o widget aparece)',
    v_acao, cardinality(v_accounts), v_changed);
  RAISE NOTICE E'%', v_r;
  PERFORM set_config('zapcrm.assistente_piloto', v_r, false);
END;
$$;

-- Resultado (o SQL Editor mostra a última consulta, não os NOTICEs).
SELECT linha AS resultado
  FROM unnest(string_to_array(current_setting('zapcrm.assistente_piloto', true), E'\n')) AS linha;
