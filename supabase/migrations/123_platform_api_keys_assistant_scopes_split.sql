-- ============================================================
-- 123_platform_api_keys_assistant_scopes_split.sql — SPEC 091, achado F4B-5
-- da segunda revisão da F4b (`docs/spec-091-revisao-f4b.md`).
--
-- Escrita LOCAL; aplicar no `vn` só pelo mantenedor (SQL Editor),
-- confirmado antes. Idempotente. Depois de aplicar:
-- `scripts/verify-123-platform-api-keys-assistant-scopes-split.sql`.
--
-- O escopo único `platform:assistant:write` abria TUDO no assistente
-- (prompt, modelo, orçamento, liga/desliga, ferramentas, base, teste do
-- provedor). Passa a existir em dois:
--
--   platform:assistant:content  o que o assistente SABE: prompt do sistema,
--                               documentos da base e escaladas;
--   platform:assistant:config   como ele SE COMPORTA e o que GASTA: modelo,
--                               orçamento diário, liga/desliga, ferramentas
--                               e o teste do provedor.
--
-- O escopo antigo SAI do CHECK da coluna `scopes` (some do banco, não fica
-- como apelido): uma chave com `write` continuaria abrindo tudo.
--
-- Chave existente com `write` (o `vn` tinha 0 chaves, ativas ou revogadas,
-- em 2026-12-22): vira `content` + `config`, que é exatamente o que `write`
-- dava, para nenhuma chave perder acesso nem ganhar nada. Quem quiser menos
-- revoga e cria outra no console.
--
-- Ordem de deploy: MIGRAÇÃO ANTES DO CÓDIGO. Com a 123 aplicada e o código
-- antigo, só a criação de chave com os escopos novos falha (o console antigo
-- só oferece `write`, que o CHECK passa a recusar: 500 `create_failed`);
-- as chaves já existentes viram `content` + `config`, que o código antigo
-- não reconhece (ele filtra os escopos que conhece), então perdem a escrita
-- do assistente até o deploy. Código novo com a 123 ausente: o console
-- oferece `content`/`config`, o CHECK antigo os recusa (500 `create_failed`,
-- nada é gravado).
-- ============================================================

BEGIN;

-- 1. Tira o CHECK antigo (o nome vem da 116; sem ele o UPDATE abaixo violaria
--    o CHECK ao gravar os escopos novos).
ALTER TABLE public.platform_api_keys
  DROP CONSTRAINT IF EXISTS platform_api_keys_scopes_check;

-- 2. Chave com o escopo antigo → os dois novos (mesmo poder de antes). A
--    ordem do array é estável e sem duplicata.
UPDATE public.platform_api_keys
SET scopes = (
  SELECT array_agg(s ORDER BY s)
  FROM (
    SELECT DISTINCT unnest(
      array_remove(scopes, 'platform:assistant:write')
      || ARRAY['platform:assistant:content', 'platform:assistant:config']
    ) AS s
  ) u
)
WHERE 'platform:assistant:write' = ANY (scopes);

-- 3. CHECK novo: os cinco escopos, nenhum de exclusão (A-19), sem o `write`.
ALTER TABLE public.platform_api_keys
  ADD CONSTRAINT platform_api_keys_scopes_check
  CHECK (
    cardinality(scopes) > 0
    AND scopes <@ ARRAY[
      'platform:read',
      'platform:accounts:write',
      'platform:assistant:read',
      'platform:assistant:content',
      'platform:assistant:config'
    ]::text[]
  );

COMMIT;
