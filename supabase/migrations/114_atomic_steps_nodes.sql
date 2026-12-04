-- ============================================================
-- 114 — Troca atômica de passos de automação e de nós de fluxo, só para
--       service_role (SPEC 090 §10, Q-12, Q-13 e Q-24)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor ANTES do deploy
-- do código que a chama; depois rodar scripts/verify-114-atomic-steps-nodes.sql
-- e `get_advisors` (security). Não depende da 109 nem da 113.
--
-- Por que
--   Q-12. `updateAutomation` e `saveFlow` gravavam o cabeçalho, apagavam os
--   passos (ou nós) e inseriam os novos em chamadas separadas do PostgREST.
--   Uma falha no meio deixava a automação ou o fluxo, até ativo, sem passos,
--   ou com o cabeçalho novo sobre o grafo velho (que a P-11 nunca validou).
--   Q-13. Um `PUT` que leu o fluxo como rascunho (e por isso não validou o
--   grafo) e uma ativação que validou o grafo antigo podiam terminar num
--   fluxo ativo com grafo inválido.
--   Q-24. (a) Trocar os passos recria todos com ids novos (o painel e a v1
--   nunca reenviam o id). A FK `automation_pending_executions.parent_step_id`
--   é `ON DELETE SET NULL` (006): a execução parada num `wait` dentro de
--   um ramo perdia o pai e era retomada na RAIZ, na posição do ramo — o
--   passo errado. Na raiz, a posição gravada passava a apontar para o que
--   estivesse lá na versão nova. (b) A ativação de automação validava os
--   passos fora da trava: uma troca de passos entre a leitura e a gravação
--   deixava ativa uma automação com passos que ninguém validou.
--
-- O que muda
--   * `automation_steps_replace_for_account(p_account, p_automation,
--     p_steps, p_patch, p_expected_active, p_expected_updated_at)`: numa
--     transação, trava a automação NA CONTA, confere o `is_active` (e, se
--     vier, o `updated_at`) que o servidor leu (55000 se mudou), aplica o
--     cabeçalho (`p_patch`) e, se `p_steps` vier, troca todos os passos.
--   * Q-24 (a), esperas: ao trocar os passos, cada execução `pending` da
--     automação é realocada para o MESMO `wait` na versão nova, achado pelo
--     caminho estrutural (posição na raiz, depois ramo e posição dentro de
--     cada condição). Se nesse lugar não houver mais um `wait`, a execução
--     é cancelada (`failed`) e o log da execução recebe o motivo: na
--     dúvida, a retomada não roda passo nenhum, em vez de rodar o errado.
--     A função devolve `{ waits_moved, waits_cancelled }`.
--   * Q-24 (b): `automations.updated_at` deixa de subir só porque a
--     automação EXECUTOU (`increment_automation_execution_count` mexe em
--     `execution_count` e `last_executed_at`). Sem isso, a trava otimista
--     da ativação daria 409 à toa numa automação ativa e movimentada. O
--     gatilho `set_updated_at` da 006 é recriado com um `WHEN` que ignora
--     essas duas colunas; qualquer outra mudança continua subindo.
--   * `flow_nodes_replace_for_account(p_account, p_flow, p_expected_status,
--     p_nodes, p_patch, p_expected_updated_at)`: trava o fluxo NA CONTA
--     (`FOR UPDATE`), confere o status (e, se vier, o `updated_at`) lido
--     pelo servidor, aplica o cabeçalho, troca os nós se `p_nodes` vier e
--     sempre sobe `updated_at` (o gatilho `set_updated_at` da 010). A
--     ativação do servidor é um UPDATE condicionado a esse `updated_at`:
--     quem gravar o grafo entre a leitura e a ativação derruba a ativação
--     (409 no servidor), e quem ativar antes derruba a gravação (55000).
--   * ⚠️ Desvio da proposta do §10 (que só previa os passos/nós): o
--     cabeçalho entra na MESMA transação. Senão uma falha nos nós deixa o
--     cabeçalho novo (ex.: `entry_node_id`) sobre o grafo velho, e o
--     cabeçalho de um `PUT` que leu rascunho escapa da trava da Q-13.
--   * Escopo de canal (075, D-8): `channel_id` preenchido → NULL faz o
--     gatilho BEFORE desligar o recurso. Se ele devia continuar ligado, a
--     própria função o religa logo depois, na mesma transação (antes isso
--     era um segundo UPDATE do servidor, com janela de corrida).
--   * SECURITY DEFINER com `search_path = public, pg_temp`, dono `postgres`,
--     só `service_role` executa (REVOKE de PUBLIC, anon e authenticated): a
--     conta vem do servidor (resolvida pela chave de API ou pela sessão já
--     autorizada), e um usuário logado chamando pela sessão poderia passar a
--     conta que quisesse.
--
-- Erros (o servidor mapeia pelo SQLSTATE)
--   42501  pai inexistente ou de outra conta (mesma resposta)  → 404
--   55000  recurso mudou desde a leitura (status, is_active ou
--          updated_at)                                         → 409
--   22023  parâmetro malformado (o servidor valida antes)       → 500
--   23503  canal inexistente ou de outra conta (corrida: o
--          servidor confere o canal antes)                      → 500
--   23505 / 23514 / 23502  restrições das tabelas               → 500
--   Qualquer erro desfaz a transação inteira: nada muda.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) automation_steps_replace_for_account
--
-- `p_steps`: NULL = não mexe nos passos; array = a lista PLANA final, como
-- o servidor a monta (`steps-tree.ts`): `{ id, parent_step_id, branch,
-- step_type, step_config, position }`. Todo passo traz `id` (uuid, único
-- na lista e nunca de um passo de OUTRA automação), e `parent_step_id`,
-- quando vem, aponta para um passo do MESMO array. `automation_id` do JSON
-- é ignorado.
--
-- `p_patch`: colunas de `automations` a mudar; a PRESENÇA da chave conta
-- (`channel_id: null` = todos os canais). Só `name`, `description`,
-- `trigger_type`, `trigger_config`, `is_active` e `channel_id`; o resto é
-- ignorado. `updated_at` sobe sempre.
--
-- `p_expected_active`: o `is_active` que o servidor leu; diferente agora →
-- 55000. `p_expected_updated_at`: opcional; o servidor manda quando VALIDOU
-- a configuração lida (ativar, ou editar uma ativa): qualquer gravação no
-- meio derruba esta (55000), e a validação nunca fica para trás. Os dois
-- juntos fecham a corrida nos dois sentidos (Q-24 b): quem ativa depois de
-- uma troca de passos vê o `updated_at` novo; quem troca passos de um
-- rascunho depois de uma ativação vê o `is_active` novo.
--
-- Retorno: `{ "waits_moved": n, "waits_cancelled": m }` (sempre 0 quando
-- `p_steps` é NULL).
-- ------------------------------------------------------------

-- A assinatura mudou (Q-24): sem isto, um banco que tivesse aplicado a
-- versão anterior desta migração ficaria com as duas sobrecargas.
DROP FUNCTION IF EXISTS public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB);

CREATE OR REPLACE FUNCTION public.automation_steps_replace_for_account(
  p_account             UUID,
  p_automation          UUID,
  p_steps               JSONB,
  p_patch               JSONB DEFAULT NULL,
  p_expected_active     BOOLEAN DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_auto        public.automations%ROWTYPE;
  v_patch       JSONB := COALESCE(p_patch, '{}'::jsonb);
  v_channel     UUID;
  v_will_active BOOLEAN;
  v_ids         UUID[];
  v_waits       JSONB := '[]'::jsonb;
  v_wait_ids    UUID[] := ARRAY[]::UUID[];
  v_moved_ids   UUID[] := ARRAY[]::UUID[];
  v_cancelled   INT := 0;
BEGIN
  IF p_account IS NULL OR p_automation IS NULL THEN
    RAISE EXCEPTION 'p_account and p_automation are required' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_patch) <> 'object' THEN
    RAISE EXCEPTION 'p_patch must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF p_steps IS NOT NULL AND jsonb_typeof(p_steps) <> 'array' THEN
    RAISE EXCEPTION 'p_steps must be a JSON array or null' USING ERRCODE = '22023';
  END IF;
  IF v_patch ? 'is_active' AND jsonb_typeof(v_patch -> 'is_active') <> 'boolean' THEN
    RAISE EXCEPTION 'is_active must be a boolean' USING ERRCODE = '22023';
  END IF;
  IF v_patch ? 'trigger_config' AND jsonb_typeof(v_patch -> 'trigger_config') <> 'object' THEN
    RAISE EXCEPTION 'trigger_config must be an object' USING ERRCODE = '22023';
  END IF;

  -- Guarda por conta + trava a linha: duas gravações da mesma automação
  -- ficam em fila (sem a trava, dois DELETE+INSERT concorrentes somariam os
  -- passos das duas).
  SELECT a.* INTO v_auto
    FROM public.automations a
   WHERE a.id = p_automation
     AND a.account_id = p_account
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Automation not found or not accessible' USING ERRCODE = '42501';
  END IF;

  -- Q-24 (b): o que o servidor leu (e validou) ainda é o que está gravado.
  IF (p_expected_active IS NOT NULL
      AND v_auto.is_active IS DISTINCT FROM p_expected_active)
     OR (p_expected_updated_at IS NOT NULL
         AND v_auto.updated_at IS DISTINCT FROM p_expected_updated_at) THEN
    RAISE EXCEPTION 'Automation changed since it was read; read it again'
      USING ERRCODE = '55000';
  END IF;

  IF p_steps IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_steps) AS e
       WHERE jsonb_typeof(e) <> 'object'
          OR NULLIF(e ->> 'id', '') IS NULL
    ) THEN
      RAISE EXCEPTION 'every step must be an object with an id' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(array_agg((e ->> 'id')::uuid), ARRAY[]::UUID[]) INTO v_ids
      FROM jsonb_array_elements(p_steps) AS e;

    IF cardinality(v_ids) <> (SELECT count(DISTINCT x) FROM unnest(v_ids) AS x) THEN
      RAISE EXCEPTION 'step ids must be unique' USING ERRCODE = '22023';
    END IF;

    -- Um id de passo de outra automação (de qualquer conta) daria 23505 no
    -- INSERT; aqui vira um 22023 com mensagem clara, antes de gravar nada.
    IF EXISTS (
      SELECT 1 FROM public.automation_steps s
       WHERE s.id = ANY (v_ids)
         AND s.automation_id <> p_automation
    ) THEN
      RAISE EXCEPTION 'step ids must be new or belong to this automation' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_steps) AS e
       WHERE NULLIF(e ->> 'parent_step_id', '') IS NOT NULL
         AND NOT ((e ->> 'parent_step_id')::uuid = ANY (v_ids))
    ) THEN
      RAISE EXCEPTION 'parent_step_id must reference a step of the same list' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_patch ? 'channel_id' THEN
    v_channel := NULLIF(v_patch ->> 'channel_id', '')::uuid;
    IF v_channel IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.channels c
       WHERE c.id = v_channel AND c.account_id = p_account
    ) THEN
      RAISE EXCEPTION 'Channel not found in account' USING ERRCODE = '23503';
    END IF;
  END IF;

  UPDATE public.automations a SET
    name           = CASE WHEN v_patch ? 'name'           THEN v_patch ->> 'name'                  ELSE a.name END,
    description    = CASE WHEN v_patch ? 'description'    THEN v_patch ->> 'description'           ELSE a.description END,
    trigger_type   = CASE WHEN v_patch ? 'trigger_type'   THEN v_patch ->> 'trigger_type'          ELSE a.trigger_type END,
    trigger_config = CASE WHEN v_patch ? 'trigger_config' THEN v_patch -> 'trigger_config'         ELSE a.trigger_config END,
    is_active      = CASE WHEN v_patch ? 'is_active'      THEN (v_patch ->> 'is_active')::boolean  ELSE a.is_active END,
    channel_id     = CASE WHEN v_patch ? 'channel_id'     THEN v_channel                           ELSE a.channel_id END,
    updated_at     = now()
   WHERE a.id = p_automation
     AND a.account_id = p_account;

  -- O gatilho da 075 desliga QUALQUER automação cujo canal vá de
  -- preenchido para NULL, inclusive quando o operador só voltou para
  -- "todos os números" (ampliar o escopo). Se ela devia continuar ligada,
  -- religa aqui (não toca em `channel_id`, o gatilho nem dispara).
  v_will_active := CASE WHEN v_patch ? 'is_active'
                        THEN (v_patch ->> 'is_active')::boolean
                        ELSE v_auto.is_active END;
  IF v_will_active
     AND v_patch ? 'channel_id'
     AND v_channel IS NULL
     AND v_auto.channel_id IS NOT NULL THEN
    UPDATE public.automations a SET is_active = TRUE
     WHERE a.id = p_automation
       AND a.account_id = p_account
       AND NOT a.is_active;
  END IF;

  IF p_steps IS NOT NULL THEN
    -- Q-24 (a), antes de apagar: o `wait` em que cada execução pendente
    -- parou, pelo caminho estrutural na versão ATUAL. Caminho = posição
    -- na raiz (`r:<pos>`), depois `<ramo>:<pos>` em cada condição,
    -- separados por `/`. O `FOR UPDATE` segura o dreno do cron (que
    -- reivindica com `UPDATE … WHERE status = 'pending'`) até o fim desta
    -- transação; ele então relê a linha já realocada ou cancelada.
    PERFORM 1
       FROM public.automation_pending_executions pe
      WHERE pe.automation_id = p_automation
        AND pe.status = 'pending'
        FOR UPDATE;

    WITH RECURSIVE tree AS (
      SELECT s.id, ('r:' || s.position)::text AS path, 1 AS depth
        FROM public.automation_steps s
       WHERE s.automation_id = p_automation
         AND s.parent_step_id IS NULL
      UNION ALL
      SELECT c.id, t.path || '/' || COALESCE(c.branch, 'yes') || ':' || c.position, t.depth + 1
        FROM public.automation_steps c
        JOIN tree t ON c.parent_step_id = t.id
       WHERE c.automation_id = p_automation
         AND t.depth < 64
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', pe.id,
             -- Execução órfã (pai já apagado: `parent_step_id` NULL com
             -- `branch` preenchido, dano de versões anteriores) ou pai que
             -- não está na árvore: sem caminho, é cancelada abaixo.
             'path', CASE
               WHEN pe.parent_step_id IS NULL AND pe.branch IS NULL
                 THEN 'r:' || (pe.next_step_position - 1)
               WHEN pe.parent_step_id IS NOT NULL AND t.id IS NOT NULL
                 THEN t.path || '/' || COALESCE(pe.branch, 'yes') || ':' || (pe.next_step_position - 1)
               ELSE NULL
             END)), '[]'::jsonb),
           COALESCE(array_agg(pe.id), ARRAY[]::UUID[])
      INTO v_waits, v_wait_ids
      FROM public.automation_pending_executions pe
      LEFT JOIN tree t ON t.id = pe.parent_step_id
     WHERE pe.automation_id = p_automation
       AND pe.status = 'pending';

    DELETE FROM public.automation_steps s
     WHERE s.automation_id = p_automation;

    -- Uma instrução só: a FK de `parent_step_id` é conferida no fim dela,
    -- então a ordem dos filhos e dos pais no array não importa.
    INSERT INTO public.automation_steps (
      id, automation_id, parent_step_id, branch, step_type, step_config, position
    )
    SELECT
      (e ->> 'id')::uuid,
      p_automation,
      NULLIF(e ->> 'parent_step_id', '')::uuid,
      NULLIF(e ->> 'branch', ''),
      e ->> 'step_type',
      COALESCE(NULLIF(e -> 'step_config', 'null'::jsonb), '{}'::jsonb),
      COALESCE((e ->> 'position')::integer, (t.ord - 1)::integer)
      FROM jsonb_array_elements(p_steps) WITH ORDINALITY AS t(e, ord);

    IF cardinality(v_wait_ids) > 0 THEN
      -- Realoca para o `wait` que ocupa o MESMO caminho na versão nova.
      WITH RECURSIVE tree AS (
        SELECT s.id, s.parent_step_id, s.branch, s.position, s.step_type,
               ('r:' || s.position)::text AS path, 1 AS depth
          FROM public.automation_steps s
         WHERE s.automation_id = p_automation
           AND s.parent_step_id IS NULL
        UNION ALL
        SELECT c.id, c.parent_step_id, c.branch, c.position, c.step_type,
               t.path || '/' || COALESCE(c.branch, 'yes') || ':' || c.position, t.depth + 1
          FROM public.automation_steps c
          JOIN tree t ON c.parent_step_id = t.id
         WHERE c.automation_id = p_automation
           AND t.depth < 64
      ),
      target AS (
        -- Duas linhas no mesmo caminho (posição repetida num escopo) não
        -- dão destino confiável: a espera é cancelada.
        SELECT (w ->> 'id')::uuid AS pending_id,
               min(t.parent_step_id::text)::uuid AS parent_step_id,
               min(t.branch) AS branch,
               min(t.position) AS position
          FROM jsonb_array_elements(v_waits) AS w
          JOIN tree t ON t.path = (w ->> 'path') AND t.step_type = 'wait'
         GROUP BY 1
        HAVING count(*) = 1
      ),
      moved AS (
        UPDATE public.automation_pending_executions pe
           SET parent_step_id     = tg.parent_step_id,
               branch             = CASE WHEN tg.parent_step_id IS NULL THEN NULL
                                         ELSE COALESCE(tg.branch, 'yes') END,
               next_step_position = tg.position + 1
          FROM target tg
         WHERE pe.id = tg.pending_id
           AND pe.automation_id = p_automation
        RETURNING pe.id
      )
      SELECT COALESCE(array_agg(m.id), ARRAY[]::UUID[]) INTO v_moved_ids FROM moved m;

      -- O resto não tem destino confiável: cancela e registra no log da
      -- execução (que estava `partial`, parada no `wait`).
      WITH cancelled AS (
        UPDATE public.automation_pending_executions pe
           SET status = 'failed'
         WHERE pe.automation_id = p_automation
           AND pe.status = 'pending'
           AND pe.id = ANY (v_wait_ids)
           AND NOT (pe.id = ANY (v_moved_ids))
        RETURNING pe.log_id
      ),
      logged AS (
        UPDATE public.automation_logs l
           SET status = 'failed',
               error_message = 'automation_steps_changed: the wait this run was parked at no longer exists after the steps were edited; the run was cancelled'
          FROM cancelled c
         WHERE l.id = c.log_id
           AND l.automation_id = p_automation
        RETURNING l.id
      )
      SELECT count(*) INTO v_cancelled FROM cancelled;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'waits_moved', cardinality(v_moved_ids),
    'waits_cancelled', v_cancelled
  );
END;
$$;

ALTER FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) FROM anon;
REVOKE ALL ON FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) TO service_role;
COMMENT ON FUNCTION public.automation_steps_replace_for_account(UUID, UUID, JSONB, JSONB, BOOLEAN, TIMESTAMPTZ) IS
  'SPEC 090 Q-12/Q-24: cabecalho e passos da automacao numa transacao, so service_role. Guarda por p_account (42501 para outra conta); is_active/updated_at lidos conferidos (55000 se mudou); p_steps NULL = nao mexe nos passos; esperas pendentes realocadas para o mesmo wait ou canceladas.';

-- ------------------------------------------------------------
-- 1b) `automations.updated_at` não sobe com a execução (Q-24 b)
--
-- `increment_automation_execution_count` (007) roda a cada execução e só
-- mexe em `execution_count` e `last_executed_at`. Com o gatilho da 006
-- sem condição, isso subia `updated_at` e a trava otimista acima daria
-- 409 à toa ao editar uma automação ativa e movimentada. Qualquer outra
-- coluna que mude continua subindo `updated_at`, e a RPC acima grava
-- `updated_at = now()` explicitamente.
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS set_updated_at ON public.automations;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.automations
  FOR EACH ROW
  WHEN ((to_jsonb(OLD) - ARRAY['execution_count', 'last_executed_at', 'updated_at'])
        IS DISTINCT FROM
        (to_jsonb(NEW) - ARRAY['execution_count', 'last_executed_at', 'updated_at']))
  EXECUTE FUNCTION public.update_updated_at_column();

-- ------------------------------------------------------------
-- 2) flow_nodes_replace_for_account
--
-- `p_expected_status`: o status que o servidor leu (e com o qual decidiu
-- validar ou não o grafo). Diferente agora → 55000, nada muda.
-- `p_expected_updated_at`: opcional; quando vem, também tem de bater (a
-- v1 manda ao gravar um fluxo ATIVO, que validou o grafo inteiro: um
-- `PUT` concorrente no meio derrubaria essa validação).
-- `p_nodes`: NULL = não mexe nos nós; array = o grafo final
-- `{ node_key, node_type, config, position_x, position_y }`. A ordem do
-- array vira a de `created_at` (por linha, `clock_timestamp()`), que é a
-- ordem em que o servidor lê os nós.
-- `p_patch`: só `name`, `description`, `trigger_type`, `trigger_config`,
-- `entry_node_id`, `fallback_policy` e `channel_id`; presença da chave
-- conta. `status` NUNCA vem por aqui (ativar é outro caminho).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.flow_nodes_replace_for_account(
  p_account             UUID,
  p_flow                UUID,
  p_expected_status     TEXT,
  p_nodes               JSONB,
  p_patch               JSONB DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_flow    public.flows%ROWTYPE;
  v_patch   JSONB := COALESCE(p_patch, '{}'::jsonb);
  v_channel UUID;
BEGIN
  IF p_account IS NULL OR p_flow IS NULL THEN
    RAISE EXCEPTION 'p_account and p_flow are required' USING ERRCODE = '22023';
  END IF;
  IF p_expected_status IS NULL
     OR p_expected_status NOT IN ('draft', 'active', 'archived') THEN
    RAISE EXCEPTION 'p_expected_status must be draft, active or archived' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_patch) <> 'object' THEN
    RAISE EXCEPTION 'p_patch must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF p_nodes IS NOT NULL AND jsonb_typeof(p_nodes) <> 'array' THEN
    RAISE EXCEPTION 'p_nodes must be a JSON array or null' USING ERRCODE = '22023';
  END IF;
  IF p_nodes IS NOT NULL AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_nodes) AS e
     WHERE jsonb_typeof(e) <> 'object'
  ) THEN
    RAISE EXCEPTION 'every node must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF v_patch ? 'trigger_config' AND jsonb_typeof(v_patch -> 'trigger_config') <> 'object' THEN
    RAISE EXCEPTION 'trigger_config must be an object' USING ERRCODE = '22023';
  END IF;
  IF v_patch ? 'fallback_policy' AND jsonb_typeof(v_patch -> 'fallback_policy') <> 'object' THEN
    RAISE EXCEPTION 'fallback_policy must be an object' USING ERRCODE = '22023';
  END IF;

  -- Guarda por conta + trava a linha (Q-13): a ativação, um UPDATE na
  -- mesma linha, espera esta transação e, ao reler, vê o `updated_at` novo.
  SELECT f.* INTO v_flow
    FROM public.flows f
   WHERE f.id = p_flow
     AND f.account_id = p_account
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flow not found or not accessible' USING ERRCODE = '42501';
  END IF;

  IF v_flow.status IS DISTINCT FROM p_expected_status
     OR (p_expected_updated_at IS NOT NULL
         AND v_flow.updated_at IS DISTINCT FROM p_expected_updated_at) THEN
    RAISE EXCEPTION 'Flow changed since it was read; read it again'
      USING ERRCODE = '55000';
  END IF;

  IF v_patch ? 'channel_id' THEN
    v_channel := NULLIF(v_patch ->> 'channel_id', '')::uuid;
    IF v_channel IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.channels c
       WHERE c.id = v_channel AND c.account_id = p_account
    ) THEN
      RAISE EXCEPTION 'Channel not found in account' USING ERRCODE = '23503';
    END IF;
  END IF;

  -- Sempre um UPDATE, mesmo sem cabeçalho: é ele que sobe `updated_at` e
  -- derruba uma ativação que leu o grafo de antes.
  UPDATE public.flows f SET
    name            = CASE WHEN v_patch ? 'name'            THEN v_patch ->> 'name'            ELSE f.name END,
    description     = CASE WHEN v_patch ? 'description'     THEN v_patch ->> 'description'     ELSE f.description END,
    trigger_type    = CASE WHEN v_patch ? 'trigger_type'    THEN v_patch ->> 'trigger_type'    ELSE f.trigger_type END,
    trigger_config  = CASE WHEN v_patch ? 'trigger_config'  THEN v_patch -> 'trigger_config'   ELSE f.trigger_config END,
    entry_node_id   = CASE WHEN v_patch ? 'entry_node_id'   THEN v_patch ->> 'entry_node_id'   ELSE f.entry_node_id END,
    fallback_policy = CASE WHEN v_patch ? 'fallback_policy' THEN v_patch -> 'fallback_policy'  ELSE f.fallback_policy END,
    channel_id      = CASE WHEN v_patch ? 'channel_id'      THEN v_channel                     ELSE f.channel_id END,
    updated_at      = now()
   WHERE f.id = p_flow
     AND f.account_id = p_account;

  -- Gatilho da 075: canal preenchido → NULL rebaixa para `draft`. Um PUT
  -- não muda status: o fluxo que estava ativo volta a ativo aqui.
  IF v_flow.status = 'active'
     AND v_patch ? 'channel_id'
     AND v_channel IS NULL
     AND v_flow.channel_id IS NOT NULL THEN
    UPDATE public.flows f SET status = 'active'
     WHERE f.id = p_flow
       AND f.account_id = p_account
       AND f.status = 'draft';
  END IF;

  IF p_nodes IS NOT NULL THEN
    DELETE FROM public.flow_nodes n
     WHERE n.flow_id = p_flow;

    INSERT INTO public.flow_nodes (
      flow_id, node_key, node_type, config, position_x, position_y, created_at
    )
    SELECT
      p_flow,
      e ->> 'node_key',
      e ->> 'node_type',
      COALESCE(NULLIF(e -> 'config', 'null'::jsonb), '{}'::jsonb),
      COALESCE(round((e ->> 'position_x')::numeric), 0)::integer,
      COALESCE(round((e ->> 'position_y')::numeric), 0)::integer,
      clock_timestamp()
      FROM jsonb_array_elements(p_nodes) WITH ORDINALITY AS t(e, ord)
     ORDER BY t.ord;
  END IF;
END;
$$;

ALTER FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) FROM anon;
REVOKE ALL ON FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) TO service_role;
COMMENT ON FUNCTION public.flow_nodes_replace_for_account(UUID, UUID, TEXT, JSONB, JSONB, TIMESTAMPTZ) IS
  'SPEC 090 Q-12/Q-13: cabecalho e nos do fluxo numa transacao, so service_role. Trava o fluxo, confere status (e updated_at) lidos (55000 se mudou), sobe updated_at. 42501 para outra conta; p_nodes NULL = nao mexe nos nos.';

-- ------------------------------------------------------------
-- 3) Asserções — falham alto
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn TEXT;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.automation_steps_replace_for_account(uuid,uuid,jsonb,jsonb,boolean,timestamptz)',
    'public.flow_nodes_replace_for_account(uuid,uuid,text,jsonb,jsonb,timestamptz)'
  ] LOOP
    IF has_function_privilege('public', v_fn, 'EXECUTE')
       OR has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '114: % executavel por PUBLIC/anon/authenticated.', v_fn
        USING ERRCODE = '55006';
    END IF;
    IF NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '114: % sem EXECUTE para service_role.', v_fn
        USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc
       WHERE oid = v_fn::regprocedure
         AND prosecdef
         AND EXISTS (SELECT 1 FROM unnest(proconfig) c
                      WHERE c = 'search_path=public, pg_temp')
    ) THEN
      RAISE EXCEPTION '114: % sem SECURITY DEFINER ou sem search_path fixo.', v_fn
        USING ERRCODE = '55006';
    END IF;
  END LOOP;

  IF to_regprocedure('public.automation_steps_replace_for_account(uuid,uuid,jsonb,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION '114: sobrou a assinatura antiga de automation_steps_replace_for_account.'
      USING ERRCODE = '55006';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
     WHERE tg.tgrelid = 'public.automations'::regclass
       AND tg.tgname = 'set_updated_at'
       AND NOT tg.tgisinternal
       AND tg.tgqual IS NOT NULL
  ) THEN
    RAISE EXCEPTION '114: gatilho set_updated_at de automations sem a condicao WHEN (Q-24).'
      USING ERRCODE = '55006';
  END IF;
END;
$$;

COMMIT;
