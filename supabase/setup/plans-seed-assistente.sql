-- ============================================================
-- plans-seed-assistente.sql — assistente da plataforma POR PLANO
-- (SPEC 091 §10, A-5, A-18). 2ª etapa do catálogo comercial.
--
-- NÃO é migração (SPEC 059 D-2): carrega uma decisão comercial de UM
-- deployment. Escrita no banco de produção: só o mantenedor, pelo SQL
-- Editor do `vn` (confira o projeto antes de rodar).
--
-- QUANDO: só DEPOIS do piloto (`assistente-piloto.sql`), da avaliação das
-- 30 perguntas e do roteiro T-01…T-22, com o critério de saída cumprido
-- (docs/roteiro-configuracao-assistente.md, etapa 9). Por isso o arquivo
-- sai TRAVADO: `v_confirmo_etapa_9 := false` faz o script recusar
-- (SEED_ASSISTENTE_BLOQUEADO) sem mudar nada.
--
-- O QUE FAZ: para cada `code` da lista, mescla (jsonb `||`)
--   features ← {"platform_assistant_enabled": true}
--   limits   ← {"assistant_messages_month": <quota>}
-- Valores ratificados (SPEC §10): Essencial 100, Profissional 300,
-- Empresarial 1.000, planos privados 300. Plano da lista que não existe
-- neste banco vira SKIP (aviso, nunca cria plano). Rodar de novo não muda
-- nada (idempotente: só grava o que difere).
--
-- O GRÁTIS (`free`, 20 msgs/mês na SPEC) FICA FORA DESTE SEED, de propósito.
-- No `vn`, `self_service_enabled = true` e `default_plan_code = 'free'`: todo
-- cadastro novo cai no Grátis, então liberar o assistente nele libera
-- CADASTROS ANÔNIMOS (qualquer pessoa cria conta e usa o assistente por
-- conta do seu OpenRouter). Com 20 msgs/mês por conta, ~7 contas esgotam o
-- orçamento diário de 1.000.000 de tokens (teto por conta: 15%) e o
-- assistente cai para todo mundo. Só libere o Grátis com teto e orçamento
-- PRÓPRIOS para ele, e por decisão explícita do mantenedor (acrescente
-- `('free', 20)` à lista aqui E em scripts/verify-seed-assistente.sql).
--
-- VALOR JÁ EXISTENTE: se o plano já tem `platform_assistant_enabled` ou
-- `assistant_messages_month` com valor DIFERENTE do alvo, o script ABORTA
-- (SEED_ASSISTENTE_ABORTADO, nada muda). Para sobrescrever de propósito,
-- ponha `v_sobrescrever := true`: o valor anterior vai no `payload`
-- (`previous`) da auditoria e a reversão o RESTAURA em vez de apagar a chave.
--
-- O QUE NÃO FAZ: não cria plano; não toca em preço, nome, descrição, ordem,
-- visibilidade nem em outra chave de `features`/`limits` (preço divergente
-- entre banco e `plans-seed*.sql` é assunto daqueles arquivos, não deste);
-- não mexe em `limit_overrides` de conta nenhuma (a exceção do piloto
-- continua vencendo o plano); não liga o interruptor "Assistente ligado"
-- do console (sem config ativa, o widget não aparece para ninguém).
--
-- PLANOS PRIVADOS: só `vn_personal` (conta do mantenedor). `unlimited`
-- ("Inicial", inativo) fica fora. `valen_ranch_personal` é de CLIENTE REAL
-- e fica fora por decisão do controle: para incluí-lo, só por decisão
-- explícita do mantenedor, descomente a linha dele na lista do bloco DO.
--
-- VERIFICAÇÃO (dentro do próprio bloco; qualquer falha = erro
-- SEED_ASSISTENTE_FALHOU e o Postgres desfaz tudo):
--   antes:  migrações 096/115 presentes; quotas inteiras >= 0; foto de cada
--           plano-alvo (sem as duas chaves) e dos planos fora da lista;
--   depois: cada alvo com recurso e quota esperados; o resto da linha
--           idêntico à foto; planos fora da lista intactos; uma conta de
--           cada alvo, sem exceção própria, resolvida por
--           `plan_feature_strict` e pela quota efetiva como o claim faz.
-- Ensaio revertido no banco real: `scripts/verify-seed-assistente.sql`.
--
-- REVERTER: `v_acao := 'reverter'` (dispensa `v_confirmo_etapa_9`). Mexe
--   SÓ nas duas chaves dos planos da lista. Se a última aplicação deste
--   script no plano registrou um valor anterior (`previous` na auditoria), a
--   chave volta a ele; senão, é removida. Ausente = desligado e quota 0
--   (falha fechada). Reverter de novo, depois de revertido, não muda nada.
--   Sem rastro de aplicação na auditoria (valores postos à mão), remove as
--   duas chaves, como antes. Remover à mão equivale, por plano, a:
--     UPDATE plans
--        SET features = features - 'platform_assistant_enabled',
--            limits   = limits   - 'assistant_messages_month'
--      WHERE code = '<code>';
--   Desligar TUDO na hora, sem SQL: interruptor "Assistente ligado" em
--   /admin/assistant. Desligar UM plano: /admin/plans, desmarcar o recurso.
--
-- Rastro: cada plano alterado grava uma linha em `platform_audit_log`
-- (action `catalog.upsert`, actor `sql:setup/plans-seed-assistente`; payload
-- com `code`, `acao`, `reason` e `previous` = valores anteriores das duas
-- chaves, só as que existiam).
-- ============================================================

DO $$
DECLARE
  -- ============ DECISÃO DO MANTENEDOR ============
  -- true só com o critério de saída cumprido (roteiro, etapa 9).
  v_confirmo_etapa_9 boolean := false;
  -- 'aplicar' ou 'reverter'
  v_acao             text    := 'aplicar';
  -- false = aborta se o plano já tem uma das duas chaves com valor diferente
  -- do alvo; true = sobrescreve (o valor anterior fica na auditoria).
  v_sobrescrever     boolean := false;
  -- ===============================================

  c_feature constant text   := 'platform_assistant_enabled';
  c_quota   constant text   := 'assistant_messages_month';
  c_actor   constant text   := 'sql:setup/plans-seed-assistente';

  v_alvos         jsonb;
  v_fotos         jsonb := '{}'::jsonb;
  v_prevs         jsonb := '{}'::jsonb;  -- code -> valores a restaurar (null JSON = nada a fazer)
  v_prev          jsonb;
  v_exp_f         boolean;
  v_exp_q         integer;
  v_outros_antes  text;
  v_outros_depois text;
  r               record;
  v_row           plans%ROWTYPE;
  v_foto          jsonb;
  v_features      jsonb;
  v_limits        jsonb;
  v_conta         uuid;
  v_feat          boolean;
  v_lim           integer;
  v_r             text := '';
  v_changed       integer := 0;
  v_same          integer := 0;
  v_skip          integer := 0;
  v_n             integer;
BEGIN
  PERFORM set_config('zapcrm.seed_assistente', '', false);

  -- Lista de planos-alvo (code → mensagens/mês). Mantenha igual à de
  -- scripts/verify-seed-assistente.sql.
  SELECT jsonb_object_agg(code, quota) INTO v_alvos
    FROM (VALUES
      -- ('free', 20) FICA FORA: ver o aviso no cabeçalho (cadastros anônimos)
      ('essential',    100),
      ('professional', 300),
      ('enterprise',   1000),
      ('vn_personal',  300)
      -- , ('valen_ranch_personal', 300)  -- CLIENTE REAL: só por decisão explícita do mantenedor
    ) AS t(code, quota);

  -- ---------- Antes: entrada e estrutura (nada mudou ainda) ----------
  IF v_acao IS NULL OR v_acao NOT IN ('aplicar', 'reverter') THEN
    RAISE EXCEPTION 'SEED_ASSISTENTE_ABORTADO v_acao deve ser aplicar ou reverter (veio %). Nada foi alterado.', v_acao;
  END IF;
  IF v_acao = 'aplicar' AND v_confirmo_etapa_9 IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'SEED_ASSISTENTE_BLOQUEADO o recurso por plano so entra depois do criterio de saida (roteiro de configuracao, etapa 9). Para liberar agora, use assistente-piloto.sql. Nada foi alterado.';
  END IF;
  IF to_regprocedure('public.plan_feature_strict(uuid,text)') IS NULL
     OR to_regprocedure('public.claim_platform_assistant_message(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'SEED_ASSISTENTE_ABORTADO plan_feature_strict (096) ou claim_platform_assistant_message (115) ausente: banco errado? Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(v_alvos) e
              WHERE jsonb_typeof(e.value) <> 'number'
                 OR e.value::text::numeric <> trunc(e.value::text::numeric)
                 OR e.value::text::numeric < 0) THEN
    RAISE EXCEPTION 'SEED_ASSISTENTE_ABORTADO quota fora de inteiro >= 0 na lista: %. Nada foi alterado.', v_alvos;
  END IF;

  -- Fotos: planos fora da lista (linha inteira) e cada alvo sem as duas chaves.
  SELECT COALESCE(md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.code)), '')
    INTO v_outros_antes
    FROM plans p WHERE NOT (v_alvos ? p.code);

  FOR r IN SELECT key AS code, value::text::integer AS quota FROM jsonb_each(v_alvos) ORDER BY key LOOP
    SELECT * INTO v_row FROM plans WHERE code = r.code FOR UPDATE;
    IF FOUND THEN
      v_fotos := v_fotos || jsonb_build_object(r.code,
        (to_jsonb(v_row) - 'features' - 'limits' - 'updated_at')
        || jsonb_build_object('__features', COALESCE(v_row.features, '{}'::jsonb) - c_feature,
                              '__limits',   COALESCE(v_row.limits,   '{}'::jsonb) - c_quota));

      -- Valores que o plano já tem hoje nas duas chaves (só as que existem).
      v_prev := '{}'::jsonb;
      IF COALESCE(v_row.features, '{}'::jsonb) ? c_feature THEN
        v_prev := v_prev || jsonb_build_object('feature', v_row.features -> c_feature);
      END IF;
      IF COALESCE(v_row.limits, '{}'::jsonb) ? c_quota THEN
        v_prev := v_prev || jsonb_build_object('quota', v_row.limits -> c_quota);
      END IF;

      IF v_acao = 'aplicar' THEN
        IF NOT v_sobrescrever
           AND ((v_prev ? 'feature' AND (v_prev -> 'feature') IS DISTINCT FROM 'true'::jsonb)
             OR (v_prev ? 'quota'   AND (v_prev -> 'quota')   IS DISTINCT FROM to_jsonb(r.quota))) THEN
          RAISE EXCEPTION 'SEED_ASSISTENTE_ABORTADO plano %: ja tem %=% e %=%, diferente do alvo (true e %). Nada foi alterado. Para sobrescrever de proposito, ponha v_sobrescrever := true (o valor anterior vai para a auditoria e a reversao o restaura); para manter, ajuste a lista do seed.',
            r.code, c_feature, COALESCE(v_prev ->> 'feature', 'ausente'),
            c_quota, COALESCE(v_prev ->> 'quota', 'ausente'), r.quota;
        END IF;
        v_prevs := v_prevs || jsonb_build_object(r.code, v_prev);
      ELSE
        -- Reverter: a última linha deste script no plano diz o que restaurar.
        -- Aplicação -> o `previous` dela; reversão já feita -> JSON null (nada
        -- a fazer); nenhuma linha (valores postos à mão) -> {} (remove as chaves).
        SELECT CASE WHEN a.payload ->> 'acao' = 'aplicar'
                    THEN COALESCE(a.payload -> 'previous', '{}'::jsonb)
                    ELSE 'null'::jsonb END
          INTO v_prev
          FROM platform_audit_log a
         WHERE a.actor = c_actor AND a.action = 'catalog.upsert'
           AND a.payload ->> 'code' = r.code AND a.payload ? 'acao'
         ORDER BY a.created_at DESC, a.id DESC LIMIT 1;
        v_prevs := v_prevs || jsonb_build_object(r.code, COALESCE(v_prev, '{}'::jsonb));
      END IF;
    END IF;
  END LOOP;

  -- ---------- Escrita ----------
  FOR r IN SELECT key AS code, value::text::integer AS quota FROM jsonb_each(v_alvos) ORDER BY key LOOP
    SELECT * INTO v_row FROM plans WHERE code = r.code;
    IF NOT FOUND THEN
      v_skip := v_skip + 1;
      v_r := v_r || format('SKIP   %s: plano nao existe neste banco (nada criado)', r.code) || E'\n';
      CONTINUE;
    END IF;

    IF v_acao = 'aplicar' THEN
      v_features := COALESCE(v_row.features, '{}'::jsonb) || jsonb_build_object(c_feature, true);
      v_limits   := COALESCE(v_row.limits,   '{}'::jsonb) || jsonb_build_object(c_quota, r.quota);
    ELSIF jsonb_typeof(v_prevs -> r.code) = 'null' THEN
      -- Já revertido por este script: não mexe (não apaga o valor restaurado).
      v_features := v_row.features;
      v_limits   := v_row.limits;
    ELSE
      -- Restaura o valor anterior das chaves que existiam; remove as outras.
      v_features := (COALESCE(v_row.features, '{}'::jsonb) - c_feature)
                    || CASE WHEN v_prevs -> r.code ? 'feature'
                            THEN jsonb_build_object(c_feature, v_prevs -> r.code -> 'feature')
                            ELSE '{}'::jsonb END;
      v_limits   := (COALESCE(v_row.limits, '{}'::jsonb) - c_quota)
                    || CASE WHEN v_prevs -> r.code ? 'quota'
                            THEN jsonb_build_object(c_quota, v_prevs -> r.code -> 'quota')
                            ELSE '{}'::jsonb END;
    END IF;

    IF v_features IS DISTINCT FROM v_row.features OR v_limits IS DISTINCT FROM v_row.limits THEN
      UPDATE plans SET features = v_features, limits = v_limits WHERE id = v_row.id;
      INSERT INTO platform_audit_log (actor, action, payload)
      VALUES (c_actor, 'catalog.upsert', jsonb_build_object(
        'code', r.code,
        'acao', v_acao,
        'reason', CASE WHEN v_acao = 'aplicar'
                       THEN format('SPEC 091: assistente no plano (%s mensagens/mes)', r.quota)
                       ELSE 'SPEC 091: assistente removido do plano' END,
        -- aplicar: o que o plano tinha antes (para a reversao restaurar);
        -- reverter: o que foi restaurado ({} = chaves removidas).
        'previous', v_prevs -> r.code));
      v_changed := v_changed + 1;
    ELSE
      v_same := v_same + 1;
    END IF;
  END LOOP;

  -- ---------- Depois: falha alto se algo além das duas chaves mudou ----------
  SELECT COALESCE(md5(string_agg(to_jsonb(p)::text, '|' ORDER BY p.code)), '')
    INTO v_outros_depois
    FROM plans p WHERE NOT (v_alvos ? p.code);
  IF v_outros_depois <> v_outros_antes THEN
    RAISE EXCEPTION 'SEED_ASSISTENTE_FALHOU um plano FORA da lista mudou. Tudo desfeito.';
  END IF;

  FOR r IN SELECT key AS code, value::text::integer AS quota FROM jsonb_each(v_alvos) ORDER BY key LOOP
    SELECT * INTO v_row FROM plans WHERE code = r.code;
    CONTINUE WHEN NOT FOUND;

    v_foto := (to_jsonb(v_row) - 'features' - 'limits' - 'updated_at')
              || jsonb_build_object('__features', COALESCE(v_row.features, '{}'::jsonb) - c_feature,
                                    '__limits',   COALESCE(v_row.limits,   '{}'::jsonb) - c_quota);
    IF v_foto IS DISTINCT FROM v_fotos -> r.code THEN
      RAISE EXCEPTION 'SEED_ASSISTENTE_FALHOU plano %: algo alem das duas chaves mudou (antes %, depois %). Tudo desfeito.',
        r.code, v_fotos -> r.code, v_foto;
    END IF;

    IF v_acao = 'aplicar' THEN
      IF (v_row.features -> c_feature) IS DISTINCT FROM 'true'::jsonb
         OR (v_row.limits -> c_quota) IS DISTINCT FROM to_jsonb(r.quota) THEN
        RAISE EXCEPTION 'SEED_ASSISTENTE_FALHOU plano %: recurso=% quota=% (esperado true e %). Tudo desfeito.',
          r.code, v_row.features -> c_feature, v_row.limits -> c_quota, r.quota;
      END IF;
    ELSIF jsonb_typeof(v_prevs -> r.code) <> 'null'
          AND ((v_row.features -> c_feature) IS DISTINCT FROM (v_prevs -> r.code -> 'feature')
            OR (v_row.limits -> c_quota) IS DISTINCT FROM (v_prevs -> r.code -> 'quota')) THEN
      RAISE EXCEPTION 'SEED_ASSISTENTE_FALHOU plano %: as chaves do assistente nao voltaram ao valor anterior (esperado %, recurso=% quota=%). Tudo desfeito.',
        r.code, v_prevs -> r.code, v_row.features -> c_feature, v_row.limits -> c_quota;
    END IF;

    -- Uma conta real do plano, sem exceção própria do assistente, resolvida
    -- como o claim resolve.
    SELECT ap.account_id INTO v_conta
      FROM account_plans ap
     WHERE ap.plan_id = v_row.id
       AND NOT (COALESCE(ap.limit_overrides, '{}'::jsonb) ?| ARRAY[c_feature, c_quota])
     ORDER BY ap.account_id LIMIT 1;
    IF v_conta IS NOT NULL THEN
      v_feat := public.plan_feature_strict(v_conta, c_feature);
      SELECT COALESCE(NULLIF((p.limits || ap.limit_overrides) ->> c_quota, '')::integer, 0)
        INTO v_lim
        FROM account_plans ap JOIN plans p ON p.id = ap.plan_id
       WHERE ap.account_id = v_conta;
      IF v_acao = 'aplicar' THEN
        v_exp_f := true;
        v_exp_q := r.quota;
      ELSE
        -- Reverter: o que o plano passa a dizer (valor restaurado ou ausente).
        v_exp_f := COALESCE(v_row.features ->> c_feature, 'false') = 'true';
        v_exp_q := COALESCE(NULLIF(v_row.limits ->> c_quota, '')::integer, 0);
      END IF;
      IF v_feat IS DISTINCT FROM v_exp_f OR v_lim <> v_exp_q THEN
        RAISE EXCEPTION 'SEED_ASSISTENTE_FALHOU plano %: conta % resolve recurso=% quota=% (esperado % e %). Tudo desfeito.',
          r.code, v_conta, v_feat, v_lim, v_exp_f, v_exp_q;
      END IF;
    END IF;

    SELECT count(*) INTO v_n FROM account_plans WHERE plan_id = v_row.id;
    v_r := v_r || format('ok     %s: recurso=%s, quota=%s/mes, contas no plano=%s%s',
      r.code,
      COALESCE(v_row.features -> c_feature, 'null'::jsonb),
      COALESCE(v_row.limits -> c_quota, 'null'::jsonb),
      v_n,
      CASE WHEN v_row.is_active THEN '' ELSE ' (plano INATIVO)' END) || E'\n';
  END LOOP;

  SELECT count(*) INTO v_n
    FROM account_plans ap
   WHERE COALESCE(ap.limit_overrides, '{}'::jsonb) ?| ARRAY[c_feature, c_quota];
  IF v_n > 0 THEN
    v_r := v_r || format('aviso  %s conta(s) com excecao propria do assistente (piloto?): a excecao vence o plano; reverta com assistente-piloto.sql se quiser que sigam o plano', v_n) || E'\n';
  END IF;

  v_r := v_r || format('SEED_ASSISTENTE_OK acao=%s, alterados=%s, ja estavam=%s, SKIP=%s', v_acao, v_changed, v_same, v_skip);
  RAISE NOTICE E'%', v_r;
  PERFORM set_config('zapcrm.seed_assistente', v_r, false);
END;
$$;

-- Resultado (o SQL Editor mostra a última consulta, não os NOTICEs).
SELECT linha AS resultado
  FROM unnest(string_to_array(current_setting('zapcrm.seed_assistente', true), E'\n')) AS linha;
