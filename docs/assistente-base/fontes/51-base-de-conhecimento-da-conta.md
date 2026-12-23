# Fontes: 51-base-de-conhecimento-da-conta

Etiquetas sugeridas: base de conhecimento, documentos, indexação, embeddings, perguntas e respostas

## Evidências

- Limites (10 MB, 500 mil caracteres, 2 MB de página, 10 s, 3 redirecionamentos, 20 etiquetas de 40, 200 pares de 500/3.500, título de 200, 500 páginas, extensões aceitas): `src/lib/ai/ingest/limits.ts`.
- Extração por tipo, CSV linha a linha, PDF sem OCR e com senha, imagens do DOCX ignoradas: `src/lib/ai/ingest/extract-file.ts`.
- Formulário por tipo, título obrigatório/opcional, excluir sem confirmação, polling: `src/components/settings/ai-knowledge.tsx`.
- Quem altera: `requireRole('admin')` em `src/app/api/ai/knowledge/**`; lista para qualquer membro (`route.ts`, GET).
- Só documento ligado e `ready` entra na busca (semântica e por palavras): `supabase/migrations/104_ai_knowledge_hybrid.sql:165-190`.
- 5 trechos, distância 0,55: `src/lib/ai/defaults.ts` (`KNOWLEDGE_TOP_K`, `KNOWLEDGE_MAX_DISTANCE`); consulta com até 3 mensagens: `src/lib/ai/query.ts`.
- Reindexar manda o documento de volta à fila: `src/app/api/ai/knowledge/reindex/route.ts`.
- Não há campo de público na base de conta (só a base do produto tem).

## Pendências do mantenedor

- Limite de documentos por plano (a base manda olhar em "Plano e uso").
- A retomada de documento parado depende do agendador do servidor: se a instalação não tiver cron, só o botão de reindexar resolve.

## Bugs e textos errados na tela

- `Agents.knowledge.indexError.embeddings_failed` diz "a busca por palavras continua funcionando", mas a busca só considera documento `ready`; com falha de embeddings o documento fica `pending` e depois `error`, fora das respostas.
- Excluir documento não pede confirmação.
