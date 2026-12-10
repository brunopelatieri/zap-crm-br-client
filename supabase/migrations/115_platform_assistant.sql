-- ============================================================
-- 115_platform_assistant.sql — SPEC 091 F1 (assistente da plataforma)
--
-- A SPEC cita "106" como número provisório; 106–114 já estavam ocupadas,
-- então esta é a 115 (a 116 está reservada às chaves de API de plataforma).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (confirmar antes).
-- Idempotente. Depois de aplicar: `get_advisors` (security) no `vn` e
-- `scripts/verify-115-platform-assistant.sql`.
--
-- O que cria (SPEC 091 §5.1, A-1, A-3, A-5, A-6, A-11):
--
--   1. Oito tabelas `platform_assistant_*` / `platform_kb_*`, TODAS com RLS
--      ligada e NENHUMA policy, e sem privilégio algum para `anon`,
--      `authenticated` e `PUBLIC` (REVOKE explícito: a 091 ainda dá a
--      `authenticated` grant em tabela nova). Só `service_role` lê e
--      escreve, atrás de `requirePlatformOwner()` (console) ou da rota do
--      widget que resolveu conta e papel pela sessão. É a regra 4 do console
--      ("o console não afrouxa RLS"): nada de policy `is_platform_owner()`.
--        platform_assistant_config    linha única: provedor, modelo, chave
--                                     cifrada (AES-256-GCM, mesma de
--                                     ai_configs), embeddings, prompt,
--                                     ligado, orçamento diário de tokens
--        platform_assistant_prompts   versões do prompt (só cresce)
--        platform_kb_documents        base do PRODUTO: colunas de
--                                     ai_knowledge_documents (103) sem
--                                     account_id, + `audience`
--        platform_kb_chunks           fatias: vector(1536), fts, fts_pt
--        platform_assistant_tools     ferramenta, ligada, configuração
--        platform_assistant_threads   conversa de UM usuário de UMA conta
--        platform_assistant_messages  mensagens da conversa
--        platform_assistant_usage     tokens e custo por chamada
--
--      Exclusão:
--        * conta excluída → threads e messages saem em cascata; usage fica
--          com account_id NULL (o custo do SaaS continua contado);
--        * usuário excluído → as conversas DELE (threads → messages) saem em
--          cascata (LGPD: são dado pessoal só daquele usuário, decisão do
--          controle da SPEC 091); usage fica com user_id NULL. Nenhuma outra
--          tabela referencia threads/messages, então a cascata não alcança
--          dado de conta (histórico: 088). A asserção final confere isso.
--
--   2. RPC `match_platform_kb_hybrid`: a mesma recuperação híbrida da
--      `match_ai_knowledge_hybrid` (104: semântica + léxica pt, fusão RRF
--      1/(60+posição), limiar de distância, filtro por modelo de embedding,
--      só documento ligado e `ready`), SEM conta e COM filtro de público
--      (`audience`). SECURITY INVOKER (diferente da 104, aprovado pelo
--      controle): só `service_role` executa, e invoker sobre tabela sem
--      policy falha fechado mesmo se um GRANT vazar.
--
--   3. RPC `claim_platform_assistant_message`: reserva UMA mensagem do
--      assistente para (conta, usuário) — assistente configurado e ligado
--      (A-18), conta não bloqueada, usuário owner/admin da conta (A-4),
--      recurso no plano em modo estrito (A-5), teto diário de mensagens
--      por usuário (A-6, 40), orçamento diário da plataforma (A-6) e quota
--      mensal `assistant_messages_month` (A-5, ausente = 0) com incremento
--      atômico no padrão de `claim_ai_tool_call` (106).
--      SECURITY DEFINER, só `service_role`.
--
-- O catálogo comercial (quanto cada plano tem) NÃO entra aqui: fica em
-- `supabase/setup/plans-seed*.sql`. Ausente = recurso desligado
-- (`platform_assistant_enabled`) e quota ilimitada.
--
-- Contrato com o TypeScript (src/lib/platform/assistant/, src/lib/plans/,
-- src/lib/ai/platform-store.ts):
--   chave de recurso  platform_assistant_enabled
--   chave de quota    assistant_messages_month
--   contador          assistant_messages:YYYY-MM (America/Sao_Paulo)
--   resultados        ok | not_configured | account_blocked | forbidden |
--                     feature_off | budget_exhausted | quota_exceeded
--   orçamento padrão  1000000 tokens/dia (DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET)
-- ============================================================

-- Dependências (falham alto antes de criar qualquer coisa).
DO $$
BEGIN
  IF to_regprocedure('public.ai_unaccent(text)') IS NULL THEN
    RAISE EXCEPTION '115: ai_unaccent ausente — rode a 104 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regprocedure('public.plan_feature_strict(uuid,text)') IS NULL THEN
    RAISE EXCEPTION '115: plan_feature_strict ausente — rode a 096 primeiro.' USING ERRCODE = '55006';
  END IF;
  IF to_regtype('public.vector') IS NULL AND to_regtype('vector') IS NULL THEN
    RAISE EXCEPTION '115: extensao vector ausente — rode a 030 primeiro.' USING ERRCODE = '55006';
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 0) updated_at (uma função para as quatro tabelas que têm a coluna)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.platform_assistant_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.platform_assistant_touch_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.platform_assistant_touch_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.platform_assistant_touch_updated_at() FROM anon;
REVOKE ALL ON FUNCTION public.platform_assistant_touch_updated_at() FROM authenticated;

-- ------------------------------------------------------------
-- 1) platform_assistant_config — linha única
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_config (
  id                  BOOLEAN     PRIMARY KEY DEFAULT TRUE CHECK (id),
  provider            TEXT        NOT NULL DEFAULT 'openrouter'
                        CHECK (provider IN ('openai', 'anthropic', 'openrouter')),
  -- Padrões da F0 ratificados em 2026-12-09 (espelho de
  -- src/lib/platform/assistant/limits.ts): Haiku 5.5 via OpenRouter, sem
  -- raciocínio pedido, provedores que não retêm o prompt. Ajustáveis no
  -- console; a linha sem `api_key` continua "não configurado" (A-18).
  model               TEXT        NOT NULL DEFAULT 'anthropic/claude-haiku-5.5' CHECK (char_length(model) <= 200),
  -- Chave do provedor DA PLATAFORMA (A-3), AES-256-GCM. NULL = não
  -- configurado (A-18). Nunca devolvida por rota.
  api_key             TEXT,
  embeddings_provider TEXT        NOT NULL DEFAULT 'openai'
                        CHECK (embeddings_provider IN ('openai', 'openrouter')),
  embeddings_api_key  TEXT,
  system_prompt       TEXT        CHECK (system_prompt IS NULL OR char_length(system_prompt) <= 20000),
  is_active           BOOLEAN     NOT NULL DEFAULT FALSE,
  daily_token_budget  BIGINT      NOT NULL DEFAULT 1000000 CHECK (daily_token_budget > 0),
  provider_options    JSONB       NOT NULL DEFAULT '{"deny_data_collection": true}'::jsonb
                        CHECK (jsonb_typeof(provider_options) = 'object'),
  -- Ator em texto, como platform_audit_log: `console:<email>` | `api:<prefixo>`.
  updated_by          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.platform_assistant_config IS
  'SPEC 091 §5.1: configuracao do assistente da plataforma (linha unica). RLS sem policy: so service_role.';
COMMENT ON COLUMN public.platform_assistant_config.api_key IS
  'SPEC 091 A-3: chave do provedor da PLATAFORMA, AES-256-GCM (ENCRYPTION_KEY). Nunca devolvida; a tela so ve has_key.';
COMMENT ON COLUMN public.platform_assistant_config.embeddings_api_key IS
  'Chave de embeddings da plataforma, AES-256-GCM. Nunca devolvida.';
COMMENT ON COLUMN public.platform_assistant_config.daily_token_budget IS
  'SPEC 091 A-6: teto diario de tokens (America/Sao_Paulo) somado em platform_assistant_usage, conferido ANTES de cada mensagem.';

DROP TRIGGER IF EXISTS platform_assistant_config_updated_at ON public.platform_assistant_config;
CREATE TRIGGER platform_assistant_config_updated_at
  BEFORE UPDATE ON public.platform_assistant_config
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- ------------------------------------------------------------
-- 2) platform_assistant_prompts — versões (só inserção)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_prompts (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  system_prompt TEXT        NOT NULL CHECK (char_length(system_prompt) <= 20000),
  note          TEXT        CHECK (note IS NULL OR char_length(note) <= 500),
  source        TEXT        NOT NULL DEFAULT 'console' CHECK (source IN ('console', 'api')),
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_assistant_prompts_created_at_idx
  ON public.platform_assistant_prompts (created_at DESC);

-- ------------------------------------------------------------
-- 3) platform_kb_documents — base de conhecimento do PRODUTO
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_kb_documents (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by       UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  title            TEXT        NOT NULL,
  content          TEXT        NOT NULL,
  source_type      TEXT        NOT NULL DEFAULT 'text'
                     CHECK (source_type IN ('text', 'file', 'url', 'faq')),
  source_name      TEXT,
  source_url       TEXT,
  mime_type        TEXT,
  status           TEXT        NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'indexing', 'ready', 'error')),
  index_error      TEXT,
  index_attempts   INTEGER     NOT NULL DEFAULT 0,
  index_started_at TIMESTAMPTZ,
  chunk_count      INTEGER     NOT NULL DEFAULT 0,
  char_count       INTEGER     NOT NULL DEFAULT 0,
  content_hash     TEXT,
  is_enabled       BOOLEAN     NOT NULL DEFAULT TRUE,
  tags             TEXT[]      NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 20),
  -- Público (SPEC 091 §5.1): '{all}' = todo plano; senão, lista de
  -- `plans.code` (sem FK: plano apagado só deixa de casar).
  audience         TEXT[]      NOT NULL DEFAULT ARRAY['all']::TEXT[],
  indexed_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_kb_documents_audience_check CHECK (
    audience = ARRAY['all']::TEXT[]
    OR (
      cardinality(audience) BETWEEN 1 AND 50
      AND NOT ('all' = ANY (audience))
      AND array_position(audience, NULL) IS NULL
      AND NOT ('' = ANY (audience))
    )
  )
);

COMMENT ON TABLE public.platform_kb_documents IS
  'SPEC 091 A-7: base de conhecimento do produto (guias, FAQ, politica comercial). Sem dado de cliente. RLS sem policy: so service_role.';
COMMENT ON COLUMN public.platform_kb_documents.audience IS
  'SPEC 091 §5.1: {all} = todo plano; senao lista de plans.code. match_platform_kb_hybrid filtra pelo plano de quem pergunta.';

CREATE INDEX IF NOT EXISTS platform_kb_documents_indexing_idx
  ON public.platform_kb_documents (created_at)
  WHERE status IN ('pending', 'indexing');
CREATE INDEX IF NOT EXISTS platform_kb_documents_hash_idx
  ON public.platform_kb_documents (content_hash)
  WHERE content_hash IS NOT NULL;

DROP TRIGGER IF EXISTS platform_kb_documents_updated_at ON public.platform_kb_documents;
CREATE TRIGGER platform_kb_documents_updated_at
  BEFORE UPDATE ON public.platform_kb_documents
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- ------------------------------------------------------------
-- 4) platform_kb_chunks
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_kb_chunks (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id     UUID        NOT NULL REFERENCES public.platform_kb_documents(id) ON DELETE CASCADE,
  chunk_index     INTEGER     NOT NULL DEFAULT 0,
  content         TEXT        NOT NULL,
  heading         TEXT,
  fts             TSVECTOR    GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  fts_pt          TSVECTOR    GENERATED ALWAYS AS (to_tsvector('portuguese', public.ai_unaccent(content))) STORED,
  embedding       vector(1536),
  embedding_model TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_kb_chunks_document_id_idx
  ON public.platform_kb_chunks (document_id);
CREATE INDEX IF NOT EXISTS platform_kb_chunks_fts_idx
  ON public.platform_kb_chunks USING gin (fts);
CREATE INDEX IF NOT EXISTS platform_kb_chunks_fts_pt_idx
  ON public.platform_kb_chunks USING gin (fts_pt);
CREATE INDEX IF NOT EXISTS platform_kb_chunks_embedding_idx
  ON public.platform_kb_chunks USING hnsw (embedding vector_cosine_ops);

-- ------------------------------------------------------------
-- 5) platform_assistant_tools
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_tools (
  tool       TEXT        PRIMARY KEY CHECK (tool ~ '^[a-z][a-z0-9_]{1,63}$'),
  enabled    BOOLEAN     NOT NULL DEFAULT FALSE,
  config     JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS platform_assistant_tools_updated_at ON public.platform_assistant_tools;
CREATE TRIGGER platform_assistant_tools_updated_at
  BEFORE UPDATE ON public.platform_assistant_tools
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- ------------------------------------------------------------
-- 6) platform_assistant_threads
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_threads (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id         UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open', 'escalated', 'closed')),
  escalated_at    TIMESTAMPTZ,
  last_message_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Alvo da FK composta de messages: a mensagem é sempre da conta da conversa.
  CONSTRAINT platform_assistant_threads_id_account_key UNIQUE (id, account_id)
);

COMMENT ON TABLE public.platform_assistant_threads IS
  'SPEC 091 A-11: conversa de um usuario (owner/admin) de uma conta com o assistente. Cascata com a conta e com o usuario; retencao de 90 dias.';

CREATE INDEX IF NOT EXISTS platform_assistant_threads_account_user_idx
  ON public.platform_assistant_threads (account_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_assistant_threads_user_idx
  ON public.platform_assistant_threads (user_id);
CREATE INDEX IF NOT EXISTS platform_assistant_threads_created_at_idx
  ON public.platform_assistant_threads (created_at);
CREATE INDEX IF NOT EXISTS platform_assistant_threads_escalated_idx
  ON public.platform_assistant_threads (escalated_at DESC)
  WHERE status = 'escalated';

DROP TRIGGER IF EXISTS platform_assistant_threads_updated_at ON public.platform_assistant_threads;
CREATE TRIGGER platform_assistant_threads_updated_at
  BEFORE UPDATE ON public.platform_assistant_threads
  FOR EACH ROW EXECUTE FUNCTION public.platform_assistant_touch_updated_at();

-- ------------------------------------------------------------
-- 7) platform_assistant_messages
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_messages (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  UUID        NOT NULL,
  account_id UUID        NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  role       TEXT        NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content    TEXT        NOT NULL CHECK (char_length(content) <= 32000),
  -- Fontes usadas (título do guia, id do documento) e ferramentas chamadas.
  sources    JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array'),
  tool_calls JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(tool_calls) = 'array'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_assistant_messages_thread_fk
    FOREIGN KEY (thread_id, account_id)
    REFERENCES public.platform_assistant_threads (id, account_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS platform_assistant_messages_thread_idx
  ON public.platform_assistant_messages (thread_id, created_at);
CREATE INDEX IF NOT EXISTS platform_assistant_messages_account_idx
  ON public.platform_assistant_messages (account_id);

-- ------------------------------------------------------------
-- 8) platform_assistant_usage
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_assistant_usage (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID          REFERENCES public.accounts(id) ON DELETE SET NULL,
  user_id           UUID          REFERENCES auth.users(id) ON DELETE SET NULL,
  thread_id         UUID          REFERENCES public.platform_assistant_threads(id) ON DELETE SET NULL,
  provider          TEXT          NOT NULL CHECK (provider IN ('openai', 'anthropic', 'openrouter')),
  model             TEXT          NOT NULL,
  prompt_tokens     INTEGER       NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER       NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens      INTEGER       NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  cost_usd          NUMERIC(12,6),
  steps             INTEGER       NOT NULL DEFAULT 1 CHECK (steps >= 0),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_assistant_usage_created_at_idx
  ON public.platform_assistant_usage (created_at);
CREATE INDEX IF NOT EXISTS platform_assistant_usage_account_idx
  ON public.platform_assistant_usage (account_id, created_at);
CREATE INDEX IF NOT EXISTS platform_assistant_usage_thread_idx
  ON public.platform_assistant_usage (thread_id);
-- (user_id, created_at): teto diário por usuário do claim, e o SET NULL de
-- user_id ao excluir o usuário.
CREATE INDEX IF NOT EXISTS platform_assistant_usage_user_idx
  ON public.platform_assistant_usage (user_id, created_at);

-- ------------------------------------------------------------
-- 9) RLS ligada, ZERO policy, nenhum privilégio fora do service_role
-- ------------------------------------------------------------
DO $$
DECLARE
  v_tbl TEXT;
  v_pol RECORD;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'platform_assistant_config', 'platform_assistant_prompts',
    'platform_kb_documents', 'platform_kb_chunks', 'platform_assistant_tools',
    'platform_assistant_threads', 'platform_assistant_messages',
    'platform_assistant_usage'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    -- Reaplicar a migração derruba qualquer policy criada à mão no meio.
    FOR v_pol IN SELECT policyname FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = v_tbl LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', v_pol.policyname, v_tbl);
    END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', v_tbl);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- 10) match_platform_kb_hybrid — recuperação híbrida da base do produto
-- ------------------------------------------------------------
-- Mesmos parâmetros da 104, sem `p_account_id` e com `p_plan_code`:
--   p_plan_code  `plans.code` da conta que pergunta. Documento `{all}`
--                sempre entra; documento restrito só quando o plano está
--                na lista. NULL = só `{all}` (teste do console).
-- SECURITY INVOKER: quem chama é service_role (BYPASSRLS). Chamada por
-- qualquer outro papel não tem EXECUTE; e, se tivesse, não leria nada (as
-- tabelas não têm policy nem grant).
CREATE OR REPLACE FUNCTION public.match_platform_kb_hybrid(
  p_query           text,
  p_query_embedding text,
  p_embedding_model text,
  p_match_count     integer,
  p_max_distance    real,
  p_plan_code       text
)
RETURNS TABLE (
  chunk_id     uuid,
  document_id  uuid,
  title        text,
  heading      text,
  content      text,
  distance     real,
  lexical_rank real,
  score        double precision,
  source       text
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count    integer := LEAST(GREATEST(COALESCE(p_match_count, 5), 1), 20);
  v_pool     integer;
  v_query    text    := left(btrim(COALESCE(p_query, '')), 2000);
  v_max      real    := COALESCE(p_max_distance, 2);
  v_model    text    := regexp_replace(btrim(COALESCE(p_embedding_model, '')), '^openai/', '');
  v_plan     text    := NULLIF(btrim(COALESCE(p_plan_code, '')), '');
  v_vec      vector(1536);
  v_q_pt     tsquery := ''::tsquery;
  v_q_simple tsquery := ''::tsquery;
  v_prev_scan text;
BEGIN
  v_pool := LEAST(v_count * 4, 80);

  IF p_query_embedding IS NOT NULL AND btrim(p_query_embedding) <> '' AND v_model <> '' THEN
    v_vec := p_query_embedding::vector(1536);
    -- O HNSW devolve os vizinhos antes do filtro (ligado, pronto, modelo,
    -- público); a varredura iterativa continua até achar o suficiente.
    BEGIN
      v_prev_scan := current_setting('hnsw.iterative_scan', true);
      PERFORM set_config('hnsw.iterative_scan', 'strict_order', true);
    EXCEPTION WHEN OTHERS THEN
      v_prev_scan := NULL;
    END;
  END IF;

  IF v_query <> '' THEN
    v_q_pt     := websearch_to_tsquery('portuguese'::regconfig, public.ai_unaccent(v_query));
    v_q_simple := websearch_to_tsquery('simple'::regconfig, v_query);
  END IF;

  RETURN QUERY
  WITH docs AS (
    SELECT d.id, d.title
      FROM platform_kb_documents d
     WHERE d.is_enabled
       AND d.status = 'ready'
       AND ('all' = ANY (d.audience)
            OR (v_plan IS NOT NULL AND v_plan = ANY (d.audience)))
  ),
  sem AS (
    SELECT c.id AS cid,
           (c.embedding <=> v_vec)::real AS dist,
           row_number() OVER (ORDER BY c.embedding <=> v_vec, c.id) AS pos
      FROM platform_kb_chunks c
      JOIN docs d ON d.id = c.document_id
     WHERE v_vec IS NOT NULL
       AND c.embedding IS NOT NULL
       AND regexp_replace(COALESCE(c.embedding_model, ''), '^openai/', '') = v_model
     ORDER BY c.embedding <=> v_vec, c.id
     LIMIT v_pool
  ),
  lex AS (
    SELECT c.id AS cid,
           GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple))::real AS lrank,
           row_number() OVER (
             ORDER BY GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple)) DESC, c.id
           ) AS pos
      FROM platform_kb_chunks c
      JOIN docs d ON d.id = c.document_id
     WHERE v_query <> ''
       AND (c.fts_pt @@ v_q_pt OR c.fts @@ v_q_simple)
     ORDER BY GREATEST(ts_rank(c.fts_pt, v_q_pt), ts_rank(c.fts, v_q_simple)) DESC, c.id
     LIMIT v_pool
  ),
  fused AS (
    SELECT COALESCE(s.cid, l.cid) AS cid,
           s.dist,
           l.lrank,
           (s.dist IS NOT NULL AND s.dist <= v_max) AS sem_ok,
           (l.cid IS NOT NULL) AS lex_ok,
           (CASE WHEN s.dist IS NOT NULL AND s.dist <= v_max
                 THEN 1.0 / (60 + s.pos) ELSE 0 END
            + CASE WHEN l.cid IS NOT NULL
                   THEN 1.0 / (60 + l.pos) ELSE 0 END)::double precision AS score
      FROM sem s
      FULL OUTER JOIN lex l ON l.cid = s.cid
  )
  SELECT c.id,
         c.document_id,
         d.title,
         c.heading,
         c.content,
         f.dist,
         f.lrank,
         f.score,
         CASE WHEN f.sem_ok AND f.lex_ok THEN 'both'
              WHEN f.sem_ok THEN 'semantic'
              ELSE 'lexical' END
    FROM fused f
    JOIN platform_kb_chunks c ON c.id = f.cid
    JOIN docs d ON d.id = c.document_id
   WHERE (f.sem_ok OR f.lex_ok)
   ORDER BY f.score DESC, f.dist ASC NULLS LAST, c.id
   LIMIT v_count;

  IF v_prev_scan IS NOT NULL THEN
    BEGIN
      PERFORM set_config('hnsw.iterative_scan', NULLIF(v_prev_scan, ''), true);
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
END;
$$;

ALTER FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) FROM anon;
REVOKE ALL ON FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) TO service_role;

COMMENT ON FUNCTION public.match_platform_kb_hybrid(text, text, text, integer, real, text) IS
  'SPEC 091 §5.1: recuperacao hibrida da base do produto (mesma da 104, sem conta, com filtro de audience). INVOKER, so service_role.';

-- ------------------------------------------------------------
-- 11) claim_platform_assistant_message — portão + quota mensal atômica
-- ------------------------------------------------------------
-- Ordem das checagens (a primeira que falha decide; nenhuma consome quota):
--   not_configured    sem linha de config, sem chave ou desligado (A-18)
--   account_blocked   conta bloqueada (o widget não aparece; SPEC 062)
--   forbidden         usuário não é owner/admin DESTA conta, ou bloqueado (A-4)
--   feature_off       plano sem `platform_assistant_enabled` (estrito, A-5)
--   user_daily_limit  o usuário já usou `p_user_daily_limit` mensagens hoje
--                     (America/Sao_Paulo), contadas em platform_assistant_usage
--                     (A-6; o app passa ASSISTANT_MESSAGES_PER_DAY = 40)
--   budget_exhausted  tokens de hoje (America/Sao_Paulo) >= orçamento (A-6).
--                     Conferido ANTES da chamada ao provedor: o turno que
--                     começa abaixo do teto pode terminar acima dele (limite
--                     documentado; o excesso é de um turno por mensagem em voo)
--   quota_exceeded    `assistant_messages_month` do plano esgotada (A-5)
--   ok                vaga reservada: o contador do mês já foi incrementado
--
-- A quota mensal é lida em modo ESTRITO (plano || exceção da conta, sem o
-- interruptor `quotas_enforced`): o custo é do SaaS e o recurso já é
-- fail-closed. Ausente = 0 (falha fechada, F0 ratificada em 2026-12-09):
-- o plano que vende o assistente tem de declarar a quota.
-- O limite de 10 mensagens/min por usuário NÃO mora aqui: é o rate limit em
-- memória da rota (src/lib/platform/assistant/quota.ts).
-- Assinatura de rascunho (2 argumentos) não existe no vn; o DROP só limpa
-- um banco local onde ela tenha sido aplicada, para a re-execução ser limpa.
DROP FUNCTION IF EXISTS public.claim_platform_assistant_message(uuid, uuid);

CREATE OR REPLACE FUNCTION public.claim_platform_assistant_message(
  p_account_id       uuid,
  p_user_id          uuid,
  p_user_daily_limit integer DEFAULT 40
)
RETURNS TABLE (outcome text, used integer, "limit" integer, plan_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cfg_ok   boolean;
  v_budget   bigint;
  v_spent    bigint;
  v_plan     text;
  v_limit    integer;
  v_metric   text;
  v_used     integer;
  v_day      timestamptz;
  v_daily    integer := COALESCE(p_user_daily_limit, 40);
  v_today    integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_account_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: account and user are required' USING ERRCODE = '22023';
  END IF;
  IF v_daily < 0 THEN
    RAISE EXCEPTION 'claim_platform_assistant_message: daily limit must be >= 0' USING ERRCODE = '22023';
  END IF;

  SELECT (c.is_active AND c.api_key IS NOT NULL AND btrim(c.model) <> ''),
         c.daily_token_budget
    INTO v_cfg_ok, v_budget
    FROM platform_assistant_config c
   WHERE c.id;
  IF NOT COALESCE(v_cfg_ok, false) THEN
    RETURN QUERY SELECT 'not_configured'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM accounts a WHERE a.id = p_account_id AND a.blocked_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM accounts a WHERE a.id = p_account_id) THEN
    RETURN QUERY SELECT 'account_blocked'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM profiles p
     WHERE p.user_id = p_user_id
       AND p.account_id = p_account_id
       AND p.account_role IN ('owner', 'admin')
       AND p.blocked_at IS NULL
  ) THEN
    RETURN QUERY SELECT 'forbidden'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  IF NOT public.plan_feature_strict(p_account_id, 'platform_assistant_enabled') THEN
    RETURN QUERY SELECT 'feature_off'::text, 0, NULL::integer, NULL::text;
    RETURN;
  END IF;

  SELECT p.code,
         NULLIF((p.limits || ap.limit_overrides) ->> 'assistant_messages_month', '')::integer
    INTO v_plan, v_limit
    FROM account_plans ap
    JOIN plans p ON p.id = ap.plan_id
   WHERE ap.account_id = p_account_id;
  -- Ausente (ou null explícito) = 0: falha fechada.
  v_limit := COALESCE(v_limit, 0);

  -- Início do dia em São Paulo, como instante.
  v_day := date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo';

  -- Teto diário por usuário (A-6): turnos já gravados hoje. Mensagens em
  -- voo ao mesmo tempo passam juntas (o excesso é limitado pelos 10/min do
  -- app); turno que falhou no provedor não grava uso e não conta.
  SELECT count(*)::integer INTO v_today
    FROM platform_assistant_usage u
   WHERE u.user_id = p_user_id
     AND u.created_at >= v_day;
  IF v_today >= v_daily THEN
    RETURN QUERY SELECT 'user_daily_limit'::text, v_today, v_daily, v_plan;
    RETURN;
  END IF;

  SELECT COALESCE(sum(u.total_tokens), 0) INTO v_spent
    FROM platform_assistant_usage u
   WHERE u.created_at >= v_day;
  IF v_spent >= v_budget THEN
    RETURN QUERY SELECT 'budget_exhausted'::text, 0, v_limit, v_plan;
    RETURN;
  END IF;

  v_metric := 'assistant_messages:'
    || to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');

  -- A linha do contador é o lock (padrão de claim_ai_tool_call, 106):
  -- incremento condicional, só passa se ainda há vaga.
  INSERT INTO account_usage_counters (account_id, metric, value, updated_at)
  VALUES (p_account_id, v_metric, 0, now())
  ON CONFLICT (account_id, metric) DO NOTHING;

  UPDATE account_usage_counters
     SET value = value + 1, updated_at = now()
   WHERE account_id = p_account_id
     AND metric = v_metric
     AND value < v_limit
  RETURNING value INTO v_used;

  IF NOT FOUND THEN
    SELECT value INTO v_used
      FROM account_usage_counters
     WHERE account_id = p_account_id AND metric = v_metric;
    RETURN QUERY SELECT 'quota_exceeded'::text, COALESCE(v_used, 0), v_limit, v_plan;
    RETURN;
  END IF;

  RETURN QUERY SELECT 'ok'::text, v_used, v_limit, v_plan;
END;
$$;

ALTER FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) TO service_role;

COMMENT ON FUNCTION public.claim_platform_assistant_message(uuid, uuid, integer) IS
  'SPEC 091 A-4/A-5/A-6/A-18: reserva uma mensagem do assistente (config ligada, conta livre, owner/admin, recurso estrito, teto diario por usuario, orcamento diario, quota mensal atomica com ausente = 0). So service_role.';

-- ------------------------------------------------------------
-- 12) Asserções — falham alto (tudo reverte)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_tbl   TEXT;
  v_fn    TEXT;
  v_n     INTEGER;
  v_bad   TEXT;
BEGIN
  -- 12.1 Oito tabelas: RLS ligada, zero policy, nada para anon/authenticated/PUBLIC.
  FOREACH v_tbl IN ARRAY ARRAY[
    'platform_assistant_config', 'platform_assistant_prompts',
    'platform_kb_documents', 'platform_kb_chunks', 'platform_assistant_tools',
    'platform_assistant_threads', 'platform_assistant_messages',
    'platform_assistant_usage'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname = v_tbl AND c.relrowsecurity) THEN
      RAISE EXCEPTION '115: % sem RLS ligada.', v_tbl USING ERRCODE = '55006';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tbl;
    IF v_n > 0 THEN
      RAISE EXCEPTION '115: % tem % policy(ies) — deveria ser so service_role.', v_tbl, v_n USING ERRCODE = '55006';
    END IF;
    IF has_any_column_privilege('anon', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('anon', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER')
       OR has_any_column_privilege('authenticated', 'public.' || v_tbl, 'SELECT, INSERT, UPDATE, REFERENCES')
       OR has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE, TRUNCATE, TRIGGER') THEN
      RAISE EXCEPTION '115: anon ou authenticated tem privilegio em %.', v_tbl USING ERRCODE = '55006';
    END IF;
    IF NOT (has_table_privilege('service_role', 'public.' || v_tbl, 'SELECT')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'INSERT')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'UPDATE')
            AND has_table_privilege('service_role', 'public.' || v_tbl, 'DELETE')) THEN
      RAISE EXCEPTION '115: service_role sem privilegio em % (o servidor quebraria).', v_tbl USING ERRCODE = '55006';
    END IF;
  END LOOP;

  -- 12.2 Funções: só service_role (e o trigger, ninguém).
  v_fn := 'public.match_platform_kb_hybrid(text,text,text,integer,real,text)';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '115: privilegios de % errados.', v_fn USING ERRCODE = '55006';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef) THEN
    RAISE EXCEPTION '115: % deveria ser SECURITY INVOKER.', v_fn USING ERRCODE = '55006';
  END IF;

  v_fn := 'public.claim_platform_assistant_message(uuid,uuid,integer)';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE')
     OR NOT has_function_privilege('service_role', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '115: privilegios de % errados.', v_fn USING ERRCODE = '55006';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = v_fn::regprocedure AND prosecdef
                   AND EXISTS (SELECT 1 FROM unnest(proconfig) c WHERE c LIKE 'search_path=%')) THEN
    RAISE EXCEPTION '115: % sem SECURITY DEFINER ou sem search_path fixo.', v_fn USING ERRCODE = '55006';
  END IF;

  v_fn := 'public.platform_assistant_touch_updated_at()';
  IF has_function_privilege('anon', v_fn, 'EXECUTE')
     OR has_function_privilege('authenticated', v_fn, 'EXECUTE')
     OR has_function_privilege('public', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION '115: % executavel fora do dono.', v_fn USING ERRCODE = '55006';
  END IF;

  -- 12.3 Regras de exclusão (FK): exatamente as previstas.
  SELECT string_agg(format('%s.%s=%s', c.conrelid::regclass, a.attname, c.confdeltype), ', ')
    INTO v_bad
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.contype = 'f'
     AND c.conrelid IN ('public.platform_assistant_threads'::regclass,
                        'public.platform_assistant_messages'::regclass,
                        'public.platform_assistant_usage'::regclass,
                        'public.platform_kb_documents'::regclass,
                        'public.platform_kb_chunks'::regclass)
     AND NOT (
          (c.conrelid = 'public.platform_assistant_threads'::regclass  AND a.attname IN ('account_id', 'user_id') AND c.confdeltype = 'c')
       OR (c.conrelid = 'public.platform_assistant_messages'::regclass AND a.attname IN ('account_id', 'thread_id') AND c.confdeltype = 'c')
       OR (c.conrelid = 'public.platform_assistant_usage'::regclass    AND a.attname IN ('account_id', 'user_id', 'thread_id') AND c.confdeltype = 'n')
       OR (c.conrelid = 'public.platform_kb_documents'::regclass       AND a.attname = 'created_by' AND c.confdeltype = 'n')
       OR (c.conrelid = 'public.platform_kb_chunks'::regclass          AND a.attname = 'document_id' AND c.confdeltype = 'c')
     );
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '115: FK com regra de exclusao inesperada: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 12.4 A cascata do usuário/conta termina aqui: nenhuma tabela FORA das
  -- do assistente referencia threads ou messages (senão apagar um usuário
  -- poderia levar dado de conta junto — incidente da 088).
  SELECT string_agg(c.conrelid::regclass::text, ', ')
    INTO v_bad
    FROM pg_constraint c
   WHERE c.contype = 'f'
     AND c.confrelid IN ('public.platform_assistant_threads'::regclass,
                         'public.platform_assistant_messages'::regclass)
     AND c.conrelid NOT IN ('public.platform_assistant_messages'::regclass,
                            'public.platform_assistant_usage'::regclass);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION '115: tabela fora do assistente referencia threads/messages: %', v_bad USING ERRCODE = '55006';
  END IF;

  -- 12.5 fts_pt gerada (mesma do 104).
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'platform_kb_chunks'
                    AND column_name = 'fts_pt' AND is_generated = 'ALWAYS') THEN
    RAISE EXCEPTION '115: platform_kb_chunks.fts_pt ausente ou nao gerada.' USING ERRCODE = '55006';
  END IF;
END;
$$;
