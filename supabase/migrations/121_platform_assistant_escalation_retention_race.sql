-- ============================================================
-- 121_platform_assistant_escalation_retention_race.sql — SPEC 091, achados
-- CR-1 e CR-3 da revisão de código (`docs/spec-091-code-review.md`).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Depende da 117 e da 118. Depois de
-- aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-121-platform-assistant-escalation-retention-race.sql`.
--
-- NÃO reaplique a 118 depois desta: ela recria `purge_platform_assistant`
-- com o defeito do CR-1 (a 121 reescreve a função por cima).
--
-- Ordem de deploy: MIGRAÇÃO ANTES DO CÓDIGO. A 121 só acrescenta uma
-- função e reescreve a purga (mesma assinatura, mesmo retorno). O código
-- novo do "Resolver" (`escalations-service.ts`) chama a RPC nova; com o
-- código antigo e a 121 aplicada, nada quebra (ele segue com as duas
-- instruções). Código novo com a 121 ausente: o "Resolver" responde 500
-- (falha fechada, nada é gravado).
--
-- O que muda:
--
--   1. CR-1 `purge_platform_assistant(integer, integer, integer)`. A 118
--      apagava primeiro os fios sem mensagem há 90 dias. Como
--      `platform_assistant_escalations.thread_id` é ON DELETE SET NULL, a
--      escalada daquele fio ficava com `thread_id IS NULL` e, na MESMA
--      chamada, a regra "sem fio" (criada há mais de 90 dias, aberta ou
--      não) a apagava: a escalada ABERTA vivia 90 dias, não os 180
--      prometidos (`Platform.assistant.escalations.hint`, `platform-api.md`,
--      `ASSISTANT_OPEN_ESCALATION_MAX_DAYS`). A mesma causa antecipava a
--      escalada RESOLVIDA: resolvida no dia 85, o fio saía no 90 e ela
--      saía junto, e não em resolvida + 90.
--      Correção:
--        a) a CTE dos fios NÃO escolhe fio com escalada ABERTA (NOT EXISTS,
--           pelo índice parcial `platform_assistant_escalations_open_thread_key`).
--           A escalada aberta segue só a regra dos `v_open_days` (180); ao
--           sair, o fio, se ainda ocioso, sai na rodada seguinte;
--        b) a regra "sem fio" passa a valer só para escalada ABERTA (o
--           usuário apagou a conversa: criada há mais de N dias). A
--           resolvida segue só a regra dela (resolvida há N dias), com ou
--           sem fio.
--        c) a CTE dos fios usa FOR UPDATE OF t SKIP LOCKED: um fio que
--           `escalate_platform_assistant_thread`/`record_…`/"Resolver"
--           travam neste instante é pulado, e o NOT EXISTS não perde a
--           corrida contra uma escalada que entra entre a escolha e o
--           DELETE (ela espera o commit da purga e vê `thread_not_found`).
--      O retorno continua `(threads, escalations, usage)`. Teto por
--      chamada e "mais antiga primeiro", como antes.
--
--   2. CR-3 `resolve_platform_assistant_escalation(uuid)` (nova). O
--      "Resolver" fazia duas instruções separadas (grava `resolved_at`, e
--      depois fecha o fio `escalated`). Entre elas o usuário podia pedir
--      suporte de novo: `escalate_platform_assistant_thread` criava a
--      escalada nova e punha o fio em `escalated`, e a segunda instrução
--      fechava esse fio, deixando a escalada aberta num fio `closed` que o
--      widget esconde. A RPC faz tudo numa transação, travando o FIO
--      primeiro (a mesma ordem de lock da escalada e da purga: fio, depois
--      escalada, sem deadlock): ou a escalada nova espera o commit do
--      "Resolver" (e então reabre o fio), ou o "Resolver" vê a nova e não
--      fecha. O fio só é fechado se não restar outra escalada aberta.
--      Idempotente: já resolvida devolve `changed = false`.
--
-- As DUAS funções: SECURITY DEFINER, `search_path = public, pg_temp`,
-- dono `postgres`, REVOKE nominal de PUBLIC/anon/authenticated e EXECUTE só
-- para `service_role` (mais a guarda `auth.role()` no corpo).
--
-- Nenhuma tabela, coluna ou índice novo. Nenhum seed.
-- ============================================================

-- Dependências (falham alto antes de mudar qualquer coisa).
DO $$
BEGIN
  IF to_regprocedure('public.purge_platform_assistant(integer,integer,integer)') IS NULL
     OR to_regclass('public.platform_assistant_escalations') IS NULL
     OR to_regclass('public.platform_assistant_threads') IS NULL THEN
    RAISE EXCEPTION '121: purge_platform_assistant/escalations/threads ausentes — rode a 117 e a 118 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.escalate_platform_assistant_thread(uuid,uuid,uuid,text,text,text)') IS NULL THEN
    RAISE EXCEPTION '121: escalate_platform_assistant_thread ausente — rode a 117 primeiro.' USING ERRCODE = '55006';
  END IF;
  -- "Uma escalada aberta por fio" é o que o NOT EXISTS da purga e o
  -- "fechar só se não restar outra aberta" assumem.
  IF NOT EXISTS (SELECT 1 FROM pg_indexes
                  WHERE schemaname = 'public'
                    AND indexname = 'platform_assistant_escalations_open_thread_key') THEN
    RAISE EXCEPTION '121: indice unico platform_assistant_escalations_open_thread_key ausente — rode a 117 primeiro.' USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 1) CR-1 — purge_platform_assistant respeita os 180 dias da escalada aberta
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_platform_assistant(
  p_content_days integer DEFAULT 90,
  p_usage_months integer DEFAULT 13,
  p_limit        integer DEFAULT 1000
)
RETURNS TABLE (threads integer, escalations integer, usage integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_days      integer := LEAST(GREATEST(COALESCE(p_content_days, 90), 30), 3650);
  v_months    integer := LEAST(GREATEST(COALESCE(p_usage_months, 13), 1), 120);
  v_limit     integer := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000);
  -- Espelho de ASSISTANT_OPEN_ESCALATION_MAX_DAYS (limits.ts). Nunca menor
  -- que o prazo de conteúdo.
  v_open_days integer := GREATEST(180, LEAST(GREATEST(COALESCE(p_content_days, 90), 30), 3650));
  v_t         integer;
  v_e         integer;
  v_u         integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'purge_platform_assistant: forbidden' USING ERRCODE = '42501';
  END IF;

  -- Fios: sem mensagem há N dias E sem escalada aberta (CR-1). Fio com
  -- escalada aberta só sai depois que a regra dos `v_open_days` apaga a
  -- escalada (passo seguinte, ou a rodada seguinte do cron).
  -- FOR UPDATE ... SKIP LOCKED: pula o fio que um turno, uma escalada ou o
  -- "Resolver" estão usando agora (eles travam o fio) e reconfere o filtro
  -- se o fio foi atualizado entre a escolha e o lock.
  WITH victims AS (
    SELECT t.id
      FROM platform_assistant_threads t
     WHERE COALESCE(t.last_message_at, t.created_at) < now() - make_interval(days => v_days)
       AND NOT EXISTS (SELECT 1
                         FROM platform_assistant_escalations o
                        WHERE o.thread_id = t.id
                          AND o.resolved_at IS NULL)
     ORDER BY COALESCE(t.last_message_at, t.created_at)
     LIMIT v_limit
     FOR UPDATE OF t SKIP LOCKED
  ), gone AS (
    DELETE FROM platform_assistant_threads t USING victims v
     WHERE t.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_t FROM gone;

  -- Escaladas: (1) resolvida há N dias, com ou sem fio; (2) ABERTA criada
  -- há `v_open_days`; (3) ABERTA sem fio (o usuário apagou a conversa),
  -- criada há N dias. A resolvida NÃO entra na (3): ela segue a (1), senão
  -- um fio que saiu pela retenção a levaria junto antes de resolvida + N.
  WITH victims AS (
    SELECT e.id
      FROM platform_assistant_escalations e
     WHERE (e.resolved_at IS NOT NULL
            AND e.resolved_at < now() - make_interval(days => v_days))
        OR (e.resolved_at IS NULL
            AND e.created_at < now() - make_interval(days => v_open_days))
        OR (e.resolved_at IS NULL
            AND e.thread_id IS NULL
            AND e.created_at < now() - make_interval(days => v_days))
     ORDER BY COALESCE(e.resolved_at, e.created_at)
     LIMIT v_limit
  ), gone AS (
    DELETE FROM platform_assistant_escalations e USING victims v
     WHERE e.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_e FROM gone;

  WITH victims AS (
    SELECT u.id
      FROM platform_assistant_usage u
     WHERE u.created_at < now() - make_interval(months => v_months)
     ORDER BY u.created_at
     LIMIT v_limit
  ), gone AS (
    DELETE FROM platform_assistant_usage u USING victims v
     WHERE u.id = v.id
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_u FROM gone;

  RETURN QUERY SELECT v_t, v_e, v_u;
END;
$$;

ALTER FUNCTION public.purge_platform_assistant(integer, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM anon;
REVOKE ALL ON FUNCTION public.purge_platform_assistant(integer, integer, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.purge_platform_assistant(integer, integer, integer) TO service_role;

COMMENT ON FUNCTION public.purge_platform_assistant(integer, integer, integer) IS
  'SPEC 091 A-11/F0 3.1/S-1/CR-1: retencao do assistente (90 dias de conversa e de escalada resolvida; escalada aberta ha 180 dias ou aberta sem fio ha 90 dias; fio com escalada aberta nao sai antes dela; 13 meses de uso), com teto por chamada. So service_role (fase 10 do cron).';

-- ------------------------------------------------------------
-- 2) CR-3 — resolve_platform_assistant_escalation (atômica)
-- ------------------------------------------------------------
-- outcome:
--   ok         `changed` = true: esta chamada resolveu; false: já estava
--              resolvida (idempotente). `thread_closed` = true só se esta
--              chamada fechou o fio (estava `escalated` e não há outra
--              escalada aberta nele).
--   not_found  escalada inexistente (ou apagada pela purga no meio).
-- `esc_account_id`/`esc_thread_id` voltam preenchidos em `ok` (a auditoria
-- do app usa só ids). Nomes com prefixo para não colidir com as colunas
-- nas queries do corpo.
CREATE OR REPLACE FUNCTION public.resolve_platform_assistant_escalation(
  p_escalation_id uuid
)
RETURNS TABLE (
  outcome        text,
  changed        boolean,
  thread_closed  boolean,
  esc_account_id uuid,
  esc_thread_id  uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_thread  uuid;
  v_account uuid;
  v_rows    integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'resolve_platform_assistant_escalation: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_escalation_id IS NULL THEN
    RAISE EXCEPTION 'resolve_platform_assistant_escalation: escalation is required' USING ERRCODE = '22023';
  END IF;

  -- Leitura sem lock só para saber QUAL fio travar.
  SELECT e.thread_id INTO v_thread
    FROM platform_assistant_escalations e
   WHERE e.id = p_escalation_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'not_found'::text, false, false, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- 1º o FIO, como escalate_platform_assistant_thread (117) e a purga: a
  -- mesma ordem de lock em todo mundo, sem deadlock. Fio já apagado (ou
  -- escalada sem fio): nada a travar.
  IF v_thread IS NOT NULL THEN
    PERFORM 1 FROM platform_assistant_threads t WHERE t.id = v_thread FOR UPDATE;
  END IF;

  -- 2º a escalada, já com o fio travado: ninguém abre outra neste fio até
  -- o commit. RETURNING lê o `thread_id` ATUAL (a purga pode tê-lo zerado
  -- entre a leitura de cima e o lock, se o fio já tinha saído).
  UPDATE platform_assistant_escalations e
     SET resolved_at = now()
   WHERE e.id = p_escalation_id
     AND e.resolved_at IS NULL
  RETURNING e.account_id, e.thread_id INTO v_account, v_thread;

  IF NOT FOUND THEN
    -- Já resolvida (outro clique, outra chave) ou apagada no meio.
    SELECT e.account_id, e.thread_id INTO v_account, v_thread
      FROM platform_assistant_escalations e
     WHERE e.id = p_escalation_id;
    IF NOT FOUND THEN
      RETURN QUERY SELECT 'not_found'::text, false, false, NULL::uuid, NULL::uuid;
      RETURN;
    END IF;
    RETURN QUERY SELECT 'ok'::text, false, false, v_account, v_thread;
    RETURN;
  END IF;

  -- Fecha o fio só se ele ainda está `escalated` E não restou escalada
  -- aberta nele (hoje o índice único garante no máximo uma; o NOT EXISTS
  -- mantém a regra mesmo que isso mude).
  v_rows := 0;
  IF v_thread IS NOT NULL THEN
    UPDATE platform_assistant_threads t
       SET status = 'closed'
     WHERE t.id = v_thread
       AND t.status = 'escalated'
       AND NOT EXISTS (SELECT 1
                         FROM platform_assistant_escalations o
                        WHERE o.thread_id = t.id
                          AND o.resolved_at IS NULL);
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  END IF;

  RETURN QUERY SELECT 'ok'::text, true, v_rows > 0, v_account, v_thread;
END;
$$;

ALTER FUNCTION public.resolve_platform_assistant_escalation(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_platform_assistant_escalation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_platform_assistant_escalation(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.resolve_platform_assistant_escalation(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_platform_assistant_escalation(uuid) TO service_role;

COMMENT ON FUNCTION public.resolve_platform_assistant_escalation(uuid) IS
  'SPEC 091 A-10/CR-3: marca a escalada como resolvida e fecha o fio (se escalated e sem outra escalada aberta) numa transacao, travando o fio antes (mesma ordem de escalate_platform_assistant_thread e da purga). Idempotente. So service_role.';

-- ------------------------------------------------------------
-- 3) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_fn  TEXT;
  v_src TEXT;
BEGIN
  -- 3.1 As duas funções: só service_role, DEFINER com search_path fixo,
  -- dono postgres.
  FOREACH v_fn IN ARRAY ARRAY[
    'public.purge_platform_assistant(integer,integer,integer)',
    'public.resolve_platform_assistant_escalation(uuid)'
  ] LOOP
    IF has_function_privilege('anon', v_fn, 'EXECUTE')
       OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
       OR has_function_privilege('public', v_fn, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION '121: privilegios de % errados.', v_fn USING ERRCODE = '55006';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc
                    WHERE oid = v_fn::regprocedure AND prosecdef
                      AND pg_get_userbyid(proowner) = 'postgres'
                      AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%')) THEN
      RAISE EXCEPTION '121: % sem SECURITY DEFINER, dono postgres ou search_path fixo.', v_fn USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- 3.2 Os corpos novos estão no lugar.
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = 'public.purge_platform_assistant(integer,integer,integer)'::regprocedure;
  IF v_src NOT LIKE '%GREATEST(180,%'
     OR v_src NOT LIKE '%AND NOT EXISTS (SELECT 1%'
     OR v_src NOT LIKE '%FOR UPDATE OF t SKIP LOCKED%'
     OR v_src NOT LIKE '%e.resolved_at IS NULL%AND e.thread_id IS NULL%' THEN
    RAISE EXCEPTION '121: purge_platform_assistant sem a correcao do CR-1.' USING ERRCODE = '55006';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc
   WHERE oid = 'public.resolve_platform_assistant_escalation(uuid)'::regprocedure;
  IF v_src NOT LIKE '%FOR UPDATE%' OR v_src NOT LIKE '%t.status = ''escalated''%' THEN
    RAISE EXCEPTION '121: resolve_platform_assistant_escalation sem o lock do fio ou sem a condicao de status (CR-3).' USING ERRCODE = '55006';
  END IF;

  -- 3.3 O retorno da purga e o da RPC nova.
  IF (SELECT pg_get_function_result(oid) FROM pg_proc
       WHERE oid = 'public.purge_platform_assistant(integer,integer,integer)'::regprocedure)
     <> 'TABLE(threads integer, escalations integer, usage integer)' THEN
    RAISE EXCEPTION '121: o retorno de purge_platform_assistant mudou (o cron le threads/escalations/usage).' USING ERRCODE = '55006';
  END IF;
END;
$$;
