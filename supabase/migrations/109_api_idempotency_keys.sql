-- ============================================================
-- 109 — Idempotency-Key da API pública (SPEC 090 F1, M-11, §4.8)
-- ============================================================
-- Idempotente. Aplicar no SQL Editor do `vn` pelo mantenedor; depois rodar
-- scripts/verify-109-api-idempotency-keys.sql e `get_advisors` (security).
-- Não depende da 110–112 (aplicadas antes dela por causa da reserva).
--
-- O que é
--   Cabeçalho opcional `Idempotency-Key` em todo POST de /api/v1 que cria
--   recurso e em lançar/agendar disparo. Escopo = a chave de API; validade
--   de 24 h. Mesma chave + mesmo pedido → a resposta gravada, sem executar
--   de novo; pedido diferente → 422 `idempotency_key_reused`; a primeira
--   ainda rodando → 409 `idempotency_key_in_progress`. A regra fica em
--   `src/lib/api/v1/idempotency.ts`; aqui só o estado e as três operações
--   atômicas.
--
-- Desenho
--   * `request_hash` = SHA-256 (hex) de método + caminho + corpo canônico,
--     calculado no app. Comparar o hash, e não guardar o corpo, evita
--     guardar dado pessoal do pedido.
--   * `claim_token`: cada reivindicação gera um token novo; `complete` e
--     `release` só valem com o token. Se a reivindicação vencer
--     (`locked_until`, processo que morreu no meio) e outra chamada a
--     assumir, a primeira, se ainda terminar, não sobrescreve nada.
--   * Sem pg_cron no `vn`: `api_idempotency_claim` apaga até 500 vencidas
--     a cada chamada (índice em `expires_at`). Linha vencida que sobrar é
--     tratada como inexistente.
--   * Tabela sem policy, sem privilégio para `anon`/`authenticated`: só o
--     servidor, pelas funções (SECURITY DEFINER, só `service_role`).
--   * `api_key_id` com ON DELETE CASCADE: some com a chave (e a chave some
--     com a conta, 026).
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1) Tabela
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_idempotency_keys (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key_id       uuid        NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  idempotency_key  text        NOT NULL
                   CHECK (char_length(idempotency_key) BETWEEN 1 AND 255),
  request_hash     text        NOT NULL
                   CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  status           text        NOT NULL
                   CHECK (status IN ('in_progress', 'completed')),
  claim_token      uuid        NOT NULL,
  locked_until     timestamptz,
  response_status  integer
                   CHECK (response_status IS NULL OR response_status BETWEEN 100 AND 599),
  response_body    jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  expires_at       timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  CONSTRAINT api_idempotency_keys_unique UNIQUE (api_key_id, idempotency_key),
  CONSTRAINT api_idempotency_keys_completed_has_response
    CHECK (status <> 'completed' OR response_status IS NOT NULL)
);

COMMENT ON TABLE public.api_idempotency_keys IS
  'SPEC 090 M-11: Idempotency-Key da API pública, por chave de API, 24 h. Só service_role, pelas funções api_idempotency_*.';

-- Limpeza na gravação: varre por validade.
CREATE INDEX IF NOT EXISTS api_idempotency_keys_expires_at_idx
  ON public.api_idempotency_keys (expires_at);

ALTER TABLE public.api_idempotency_keys ENABLE ROW LEVEL SECURITY;
-- Sem policy de propósito: nenhum JWT de usuário lê ou escreve aqui.
REVOKE ALL ON TABLE public.api_idempotency_keys FROM PUBLIC;
REVOKE ALL ON TABLE public.api_idempotency_keys FROM anon;
REVOKE ALL ON TABLE public.api_idempotency_keys FROM authenticated;

-- ------------------------------------------------------------
-- 2) api_idempotency_claim
-- ------------------------------------------------------------
-- outcome:
--   'claimed'     reivindicada agora (linha nova, vencida reaproveitada ou
--                 reivindicação anterior expirada); claim_token preenchido
--   'replay'      já concluída com o mesmo pedido: response_status/body
--   'mismatch'    a mesma chave foi usada com outro pedido
--   'in_progress' a mesma chave, o mesmo pedido, ainda rodando
CREATE OR REPLACE FUNCTION public.api_idempotency_claim(
  p_api_key_id     uuid,
  p_key            text,
  p_request_hash   text,
  p_lease_seconds  integer DEFAULT 300
)
RETURNS TABLE (
  outcome          text,
  claim_token      uuid,
  response_status  integer,
  response_body    jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row     public.api_idempotency_keys%ROWTYPE;
  v_token   uuid := gen_random_uuid();
  v_lease   interval;
  v_attempt integer := 0;
BEGIN
  IF p_api_key_id IS NULL
     OR p_key IS NULL OR char_length(p_key) NOT BETWEEN 1 AND 255
     OR p_request_hash IS NULL OR p_request_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;
  v_lease := make_interval(secs => LEAST(GREATEST(COALESCE(p_lease_seconds, 300), 1), 3600));

  -- Limpeza na gravação (sem pg_cron no `vn`), com teto por chamada.
  DELETE FROM public.api_idempotency_keys k
   WHERE k.id IN (
     SELECT e.id FROM public.api_idempotency_keys e
      WHERE e.expires_at <= now()
      ORDER BY e.expires_at
      LIMIT 500
      FOR UPDATE SKIP LOCKED
   );

  -- Duas voltas: a linha que barrou o INSERT pode sumir (release de outra
  -- transação) antes do SELECT; aí tenta inserir de novo.
  LOOP
    v_attempt := v_attempt + 1;

    INSERT INTO public.api_idempotency_keys AS k
      (api_key_id, idempotency_key, request_hash, status, claim_token, locked_until)
    VALUES
      (p_api_key_id, p_key, p_request_hash, 'in_progress', v_token, now() + v_lease)
    ON CONFLICT ON CONSTRAINT api_idempotency_keys_unique DO NOTHING;

    IF FOUND THEN
      RETURN QUERY SELECT 'claimed'::text, v_token, NULL::integer, NULL::jsonb;
      RETURN;
    END IF;

    SELECT * INTO v_row
      FROM public.api_idempotency_keys k
     WHERE k.api_key_id = p_api_key_id
       AND k.idempotency_key = p_key
     FOR UPDATE;

    EXIT WHEN FOUND;
    IF v_attempt >= 2 THEN
      -- Corrida improvável (inserida e apagada duas vezes entre as voltas):
      -- trata como em andamento; o cliente repete.
      RETURN QUERY SELECT 'in_progress'::text, NULL::uuid, NULL::integer, NULL::jsonb;
      RETURN;
    END IF;
  END LOOP;

  -- Vencida e ainda não varrida: recomeça do zero, com o pedido novo.
  IF v_row.expires_at <= now() THEN
    UPDATE public.api_idempotency_keys k
       SET request_hash    = p_request_hash,
           status          = 'in_progress',
           claim_token     = v_token,
           locked_until    = now() + v_lease,
           response_status = NULL,
           response_body   = NULL,
           created_at      = now(),
           completed_at    = NULL,
           expires_at      = now() + interval '24 hours'
     WHERE k.id = v_row.id;
    RETURN QUERY SELECT 'claimed'::text, v_token, NULL::integer, NULL::jsonb;
    RETURN;
  END IF;

  IF v_row.request_hash <> p_request_hash THEN
    RETURN QUERY SELECT 'mismatch'::text, NULL::uuid, NULL::integer, NULL::jsonb;
    RETURN;
  END IF;

  IF v_row.status = 'completed' THEN
    RETURN QUERY SELECT 'replay'::text, NULL::uuid, v_row.response_status, v_row.response_body;
    RETURN;
  END IF;

  -- Em andamento com a reivindicação vencida: o processo que a tinha
  -- morreu (ou passou muito do prazo). Assume com token novo; o antigo
  -- deixa de valer para complete/release.
  IF v_row.locked_until IS NULL OR v_row.locked_until <= now() THEN
    UPDATE public.api_idempotency_keys k
       SET claim_token  = v_token,
           locked_until = now() + v_lease
     WHERE k.id = v_row.id;
    RETURN QUERY SELECT 'claimed'::text, v_token, NULL::integer, NULL::jsonb;
    RETURN;
  END IF;

  RETURN QUERY SELECT 'in_progress'::text, NULL::uuid, NULL::integer, NULL::jsonb;
END;
$$;

ALTER FUNCTION public.api_idempotency_claim(uuid, text, text, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.api_idempotency_claim(uuid, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_idempotency_claim(uuid, text, text, integer) FROM anon;
REVOKE ALL ON FUNCTION public.api_idempotency_claim(uuid, text, text, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.api_idempotency_claim(uuid, text, text, integer) TO service_role;

-- ------------------------------------------------------------
-- 3) api_idempotency_complete — grava a resposta (só com o token vigente)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_idempotency_complete(
  p_api_key_id       uuid,
  p_key              text,
  p_claim_token      uuid,
  p_response_status  integer,
  p_response_body    jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_response_status IS NULL OR p_response_status NOT BETWEEN 100 AND 599 THEN
    RAISE EXCEPTION 'IDEMPOTENCY_INVALID_INPUT' USING ERRCODE = '22023';
  END IF;

  UPDATE public.api_idempotency_keys k
     SET status          = 'completed',
         response_status = p_response_status,
         response_body   = p_response_body,
         completed_at    = now(),
         locked_until    = NULL
   WHERE k.api_key_id = p_api_key_id
     AND k.idempotency_key = p_key
     AND k.claim_token = p_claim_token
     AND k.status = 'in_progress';
  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.api_idempotency_complete(uuid, text, uuid, integer, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.api_idempotency_complete(uuid, text, uuid, integer, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_idempotency_complete(uuid, text, uuid, integer, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.api_idempotency_complete(uuid, text, uuid, integer, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.api_idempotency_complete(uuid, text, uuid, integer, jsonb) TO service_role;

-- ------------------------------------------------------------
-- 4) api_idempotency_release — desiste (nada foi gravado: 4xx da rota)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_idempotency_release(
  p_api_key_id   uuid,
  p_key          text,
  p_claim_token  uuid
)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH gone AS (
    DELETE FROM public.api_idempotency_keys k
     WHERE k.api_key_id = p_api_key_id
       AND k.idempotency_key = p_key
       AND k.claim_token = p_claim_token
       AND k.status = 'in_progress'
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM gone);
$$;

ALTER FUNCTION public.api_idempotency_release(uuid, text, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.api_idempotency_release(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.api_idempotency_release(uuid, text, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.api_idempotency_release(uuid, text, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.api_idempotency_release(uuid, text, uuid) TO service_role;

COMMIT;
