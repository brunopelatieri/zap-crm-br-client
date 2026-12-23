# SPEC 092 — Ajustes de robustez e segurança dos agentes de IA

| Campo       | Valor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status      | **F1 a F5 concluídas no código e na documentação (2026-12-22)**, commits `b1e63cc` (F1), `ba06a96` (F2), `692797a` (F3), `05139cf` (F4) e o da F5 (documentação, provas às cegas). Proposta de 2026-11-30, reconferida no código do commit `93b047d` (§3) e **revisada em 2026-11-30 após verificação independente**. Decisões P-1 a P-6 como assumidas (§11). **Pendente do mantenedor**: teste manual do §5.15, `verify-106` (e `verify-110`) no `vn`, 48 h de log depois do deploy da F1 e da F2. **Divergências registradas na F5** (sem mudança em `src/`): a varredura do sentinela substituiu a expressão do rascunho (§5.1, quadrática); resíduo novo da guarda de links com arroba ASCII (§5.2); `??` no lugar de ` |     | `em três códigos de log do auto-reply (§6). **Os dois últimos foram corrigidos depois, num commit próprio** (2026-12-22): a guarda retém`scheme://usuário@host`(§5.2) e o código de log passou a`error.code |     | 'unknown'`nos três pontos do auto-reply e nos dois iguais de`config.ts`e`plan-gate.ts` (§6); a P-6 segue como estava (§11.1) |
| Data        | 2026-11-30 (proposta); 2026-12-22 (F5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Escopo      | `src/lib/ai/**` (auto-reply, prompt, guarda de links, indexação, configuração, provedores, ferramentas HTTP), `src/app/api/ai/**` (rotas que carregam a configuração e a de edição de documento), `src/lib/channels/ingest.ts` (repassa o canal), as duas rotas de webhook (`maxDuration`), `src/components/agents/ai-tuning-eval.tsx`, `scripts/verify-106-ai-tool-calls.sql` e a documentação derivada de `docs/references/agentes-ia/agentes-ia-*`                                                                                                                                                                                                                                                                        |
| Depende de  | [SPEC 089](./spec-089-agentes-de-ia-openrouter-rag-ferramentas.md) F1 a F8 no código (commit `93b047d`). Funciona com a migração 110 aplicada ou não (nenhuma decisão daqui depende dela)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| SPECs irmãs | [SPEC 090](./spec-090-api-publica-e-mcp-gestao-de-recursos.md) e [SPEC 091](./spec-091-assistente-da-plataforma-e-mcp-do-proprietario.md): nada delas entra aqui. A migração `109` continua reservada à SPEC 090                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Migração    | **Nenhuma** (D-19). A `113` continua livre. Não confundir esta SPEC 092 com a migração `092` (`app_id` por canal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| i18n        | Uma chave nova nos dois dicionários: `Agents.knowledge.errors.index_busy` (D-10). Nenhuma outra string visível muda                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

---

## 1. Contexto

A revisão da documentação de referência dos agentes de IA ([`agentes-ia-referencia.md`](./references/agentes-ia/agentes-ia-referencia.md), apêndice F) listou 20 defeitos no código em produção. Esta SPEC reconfere cada um no código atual, descarta o que não se sustenta e especifica a correção do resto, fase por fase, para que a implementação não precise decidir arquitetura.

A gravidade é baixa a média. Os dois itens de segurança de conteúdo (sentinela de handoff reconstruído e formatos de link que a guarda não enxerga) e a corrida da indexação (documento "pronto" com texto antigo) são os que mais importam; o resto é robustez, coerência de erro e comentário.

## 2. Objetivo

1. Fechar os defeitos confirmados do apêndice F sem mudar o comportamento do agente para o cliente final, a não ser onde o defeito **é** o comportamento (link que devia ser retido, IA silenciada no canal errado, documento com texto antigo).
2. Manter o princípio da casa: na dúvida, responder de menos e entregar a um humano.
3. Deixar a documentação de referência derivada (anexos literais, apêndice F, guia) igual ao código corrigido.

### Não-objetivos

- **Nada de comportamento novo do agente** (ferramenta, modo, prompt novo, recurso de tela) e **nada de feature**.
- **Nada da SPEC 090 nem da SPEC 091**; nenhuma rota pública, escopo ou MCP.
- **Nenhuma migração** e nenhuma mudança de assinatura de RPC (D-19). As migrações 110, 111 e 112, escritas e não aplicadas, seguem com o mantenedor, como estão.
- **Pendências P-8 a P-16 da SPEC 089** (direito de exclusão em exemplos, `POST` marcado `read`, tetos de exemplos no banco, extração em `worker_threads` etc.) ficam onde estão.
- **Refatorar o motor de automações** (`src/lib/automations/engine.ts`) ou o de flows.
- **E-mail como link** na guarda de saída, inclusive o com caminho ou query sem esquema (`a@evil.example/?e=123`; resíduo aceito, §6, P-6) e **retomada de indexação parada há mais de 10 min com a execução antiga ainda viva** (resíduo aceito, D-10).

---

## 3. Estado de partida medido em 2026-11-30

Código do commit `93b047d` (working tree só com documentação alterada em `docs/references/`). "Executado" = reproduzido com o módulo real num script de rascunho, fora de `src/`, com `npx tsx`.

<!-- prettier-ignore -->
| # | Defeito (apêndice F) | Situação | Evidência |
| --- | --- | --- | --- |
| 1 | Guarda de links não enxerga `ftp://`, `//host`, domínio depois de `-`, `/` ou `.`, TLD seguido de `-`, TLD em punycode | **CONFIRMADO** (executado) | `src/lib/ai/output-guard.ts:38-44`: a 3ª alternativa tem lookbehind `(?<![@\p{L}\p{N}.\-\/])` (`:41`), TLD `\p{L}{2,24}` e lookahead com `-`. `extractLinks` devolve `[]` para `ftp://evil.example/x?e=1`, `//evil.example/x`, `-evil.example/x`, `/evil.example/x`, `.evil.example/x`, `evil.com-/x`, `evil.xn--p1ai/x`. **Achados a mais nesta verificação**: também passam `Veja...evil.com/x?e=1` (reticências), `https:/evil.com/x`, `smb://evil.com/x` e o ponto de largura total ou ideográfico (`evil．example/x`, `evil。example/x`) |
| 2 | Corrida entre editar documento e indexação em curso | **CONFIRMADO** (executado) | Indexador e `ingestDocument` reais contra banco em memória: A reivindica (`indexer.ts:73-99`, tentativas 0→1); o `PATCH` volta o documento a `pending` com tentativas 0 e texto novo (`src/app/api/ai/knowledge/[id]/route.ts:167-176`), sem excluir documento em `indexing` (a rota de reindexar exclui: `knowledge/reindex/route.ts:82-88`); B reivindica (0→1), troca as fatias e grava `ready`; A termina depois e troca as fatias sem guarda (`knowledge.ts:60-68`, `:98-115`). Resultado: documento `ready` com o texto **novo** e fatias do texto **antigo**. O `finish` de A não casa (`indexer.ts:112-117`), mas a troca de fatias já aconteceu, e `runClaimed` conta `ready` mesmo sem linha alterada (`:175-184`) |
| 3 | Sentinela `[[[HANDOFF]]]` vira `[[HANDOFF]]` | **CONFIRMADO** (executado) | `src/lib/ai/tools/wrap.ts:52` e `src/lib/ai/defaults.ts:225`, passada única. `neutralizeUntrusted('[[[HANDOFF]]]')` = `[[HANDOFF]]`; também `[[[ hand-off ]]]`, `[[​[HANDOFF]]]` e `[[[[HANDOFF]]]]`; `wrapToolResult` idem; `buildExamplesBlock` idem. **E a função não é idempotente**, apesar do comentário (`defaults.ts:209`): aplicada duas vezes a `[[[[HANDOFF]]]]` dá resultados diferentes. `wrap.ts` não aplica NFKC nem aceita `hand-off`. `parseGeneration` (`generate.ts:130-137`) casa o sentinela exato: `[[[HANDOFF]]]` na saída do modelo vira handoff com texto `[]` |
| 4 | Envio que falha depois da vaga só vai ao log | **CONFIRMADO** (leitura) | `auto-reply.ts:339-352`. O envio pode lançar **depois** de a Meta aceitar (`src/lib/channels/send.ts:806`, "sent to Meta but DB insert failed"), então repetir pode duplicar. **Achado a mais**: o `catch` (`auto-reply.ts:351`) loga o erro inteiro, e há erro de envio que carrega o telefone do contato na mensagem (`send.ts:442`) |
| 5 | Lista reservada do banco (11 nomes) ≠ catálogo do código (10) | **CONFIRMADO** (leitura) | `supabase/migrations/110_ai_agent_hardening.sql:415-422` tem `send_form_link`; `src/lib/ai/tools/types.ts:172-183` não. `validateName` (`tools/custom-tools.ts:151-172`) aceita `send_form_link`; o `CHECK` recusa com `23514`, e `mapDbError` (`:108-138`) devolve `500 database_error`. A 110 não está aplicada no `vn` (status.md): hoje o nome passa e grava |
| 6 | Chave de embeddings ilegível tratada de dois jeitos | **CONFIRMADO** (leitura; impacto restrito) | `config.ts:94-105`: no chat, chave ilegível vira `null` e `resolveEmbeddingsTarget` (`embeddings.ts:50-66`) cai na chave do chat se o provedor é `openrouter`, enquanto o log diz que a busca semântica está desligada. `config.ts:166-174`: no indexador, `{ target: null, corrupt: true }`. Só acontece com a chave de embeddings ilegível e a do chat legível |
| 7 | Portão de automações ignora o erro da consulta | **CONFIRMADO** (leitura) | `auto-reply.ts:79-86`: `error` não é lido; consulta que falha deixa a IA responder |
| 8 | Handoff não confere o resultado dos `UPDATE` | **CONFIRMADO** (leitura) | `auto-reply.ts:191` e `:195-199` |
| 9 | Consultas de serviço sem filtro de conta | **CONFIRMADO** (leitura) | `auto-reply.ts:88-92` (leitura da conversa), `:191` e `:195-199` (`UPDATE` do handoff) filtram só por `id`; `context.ts:24-30` filtra só por `conversation_id` (`messages` não tem `account_id`; a RLS usa `conversations`, migração `017_account_sharing.sql:544`). O `conversationId` vem do próprio servidor (`ingest.ts:616-621`): é defesa em profundidade, não vazamento explorável hoje. `claim_ai_reply_slot` não confere conta (`110:42-61`), mas só `service_role` a executa (`110:64-67`) |
| 10 | Prazo do laço (60 s) = `maxDuration` da rota (60 s) | **PARCIAL** | `agent-loop.ts:63` e `src/app/api/whatsapp/webhook/route.ts:53`; a rota da Evolution (`src/app/api/channels/evolution/webhook/[secret]/route.ts`) **não declara** `maxDuration`. Mas produção roda Next standalone (`Dockerfile:48`, `:114`, `node server.js`), e o `maxDuration` só vale onde a plataforma o aplica (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/maxDuration.md:6`). O risco existe para quem hospeda em plataforma que corta (forks na Vercel), não no `vn` de hoje |
| 11 | Corte de 200 chamadas só no caminho feliz | **CONFIRMADO** (leitura) | `sources.ts:42` corta; `auto-reply.ts:253-254` e `src/app/api/ai/draft/route.ts:147-148` gravam o número cru; `CHECK` em `105_ai_tools_config.sql:61-62`. Passar de 200 é possível: o rastro inclui as chamadas recusadas (`too_many_calls`, `agent-loop.ts:488-505`, `:520-524`), então um modelo que pede 250 chamadas num passo gera 250 linhas de rastro; o `insert` falha e o uso (tokens, custo) se perde |
| 12 | Portão de automações por conta, não por canal | **CONFIRMADO** (leitura) | `auto-reply.ts:79-85` não filtra canal; o motor de automações só roda as sem canal e as do canal da mensagem (`src/lib/automations/engine.ts:142-165`, SPEC 065 D-4), e `ingest.ts:588` repassa o canal. Automação restrita ao número A silencia a IA no número B |
| 13 | Busca de exemplos sempre com service role | **REFUTADO** como defeito | Desenho deliberado e documentado (`tuning/examples.ts:604-608`; [`ia-agentes.md`](./context/ia-agentes.md) linha 125): o rascunho de um agente precisa dos exemplos, e a guarda de admin da RPC protege contra chamada direta pelo PostgREST. Sobra um comentário defasado (`examples.ts:585-586`, "RPC which checks membership"), tratado na D-18 |
| 14 | Tela de avaliação estoura o próprio limite de taxa | **CONFIRMADO** (leitura; não executado no navegador) | `ai-tuning-eval.tsx:78` (3 s), `:185-206`: a cada tique, até 2 `GET /api/ai/eval/runs/[id]` e 1 `GET /api/ai/eval/runs`, os três no balde `ai-eval-runs` (`eval/runs/[id]/route.ts:20`, `eval/runs/route.ts:21`) de 30/min (`rate-limit.ts:151`): 40 a 60 por minuto. No 429, `fetchDetail` devolve `null` (`:162-166`) e o painel some |
| 15 | Erro na contagem inicial da busca devolve vazio sem marcar falha | **CONFIRMADO** (leitura) | `knowledge.ts:217-226`: erro e exceção devolvem `empty` (`searchFailed: false`) |
| 16 | Adaptadores engolem falha de leitura do corpo | **CONFIRMADO** (leitura) | `providers/openai.ts:65`, `providers/anthropic.ts:192`, `providers/openrouter.ts:103-105`: `res.json().catch(() => null)`; prazo estourado durante a leitura vira `empty_response`, não `timeout` |
| 17 | Rotas rotulam qualquer falha de configuração como chave ilegível | **CONFIRMADO** (leitura) | `draft/route.ts:79-87`, `playground/route.ts:77-84`, `eval/runs/route.ts:69-76`, `tools/test/route.ts:39-46` trocam qualquer exceção de `loadAiConfig` por `key_decrypt_failed`; `config.ts:78` lança o erro de banco cru |
| 18 | `configOwnerUserId` não tem efeito | **CONFIRMADO** (leitura) | `auto-reply.ts:23-25`, `:344`; `src/lib/flows/meta-send.ts:60-84` não lê `userId`, apesar do comentário em `:35-37` |
| 19 | Comentários que contradizem o código | **CONFIRMADO** (leitura) | `plan-gate.ts:10-16` (diz que não está ligado; está); `src/lib/whatsapp/encryption.ts:7` ("three colons" para um formato de dois); `usage.ts:23` ("one row per LLM call"; é uma por resposta, `:16-17`); `compose.ts:103-104` ("nothing is queried"; `:109` consulta sempre). Mais `defaults.ts:209` ("idempotent", falso: item 3) e `examples.ts:585-586` (item 13) |
| 20 | `verify-106` defasado pela 110 | **CONFIRMADO** (leitura; não executado) | `scripts/verify-106-ai-tool-calls.sql:51-57` escolhe a conversa mais recente sem olhar pausa nem atribuição; com a 110, `claim_ai_tool_call` em modo `auto_reply` devolve `conversation_paused` (`110:148-160`) e a conferência da linha 136 acusa falha falsa |

---

## 4. Decisões

Uma decisão por defeito (ou grupo). Opções descartadas e o motivo ficam na própria linha; o comportamento exato está no §5.

| #    | Item       | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Opções descartadas e motivo                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1  | 3          | **Um só neutralizador de texto não confiável**, num módulo folha novo `src/lib/ai/untrusted.ts`, com uma **varredura em volta da palavra** (não uma expressão única: a forma `(?:\[\s*)+hand\s*-?\s*off(?:\s*\])+` do rascunho é quadrática, 100 mil `[` levam ~30 s) que consome todos os `[` antes e todos os `]` depois, qualquer número deles: → `[HANDOFF]`. `defaults.ts` e `tools/wrap.ts` passam a usá-lo (o resultado de ferramenta ganha a mesma neutralização do prompt). **Ele devolve o texto ORIGINAL quando não há o que neutralizar**: NFKC e a remoção de `\p{Cf}` só servem para detectar, e o texto normalizado só é devolvido quando há sentinela, tag de embrulho ou cabeçalho forjado (dado legítimo como `100m²`, `½`, `™` e emoji composto passa intacto) | Repetir a troca até estabilizar: corrige, mas mantém duas implementações divergentes (a de `wrap.ts` já é mais estreita). Importar `defaults.ts` em `wrap.ts`: ciclo (`defaults.ts:4` importa `wrap.ts`). Aplicar NFKC sempre ao resultado de ferramenta (versão anterior desta SPEC): troca `m²` por `m2`, `½` por `1⁄2`, `™` por `TM` e quebra emoji composto (medido), em dado do cliente e do negócio que o modelo deve ler como está |
| D-2  | 1          | **A guarda passa a achar o domínio em qualquer contexto**: o lookbehind do domínio solto deixa de barrar `.`, `-` e `/` (barra só letra, dígito e `@`, e "letra/dígito seguido de ponto", para não cortar e-mail ao meio), o TLD aceita punycode e não exige ausência de `-` depois, e o ponto de largura total e o ideográfico viram `.` antes da busca. Host fora do texto confiável é retido qualquer que seja o esquema ou o caminho                                                                                                                                                                                                                                                                                                                                          | Lista de esquemas (`ftp`, `smb`…): sempre incompleta. Exigir esquema: perderia `evil.com/x`, que o WhatsApp torna clicável. Barrar o domínio seguido de `@` (`(?!@)`, para `ana.silva@loja.com.br` deixar de ser falso positivo): afrouxa a guarda para `evil.com@x.io/p?e=…`, formato cuja clicabilidade não foi verificada; o custo do falso positivo é só um handoff, então fica como resíduo (§5.2, P-6)                              |
| D-3  | 9          | **Filtro `account_id` na leitura da conversa e nos dois `UPDATE` do handoff.** `context.ts` não muda a consulta: documenta a pré-condição (a conversa já foi lida filtrada pela conta). **Nenhuma RPC muda**: `claim_ai_reply_slot` é só de `service_role` e recebe o id já conferido; `claim_ai_tool_call` já confere conta (`110:116-121`)                                                                                                                                                                                                                                                                                                                                                                                                                                      | Embutir `conversations!inner(account_id)` em `context.ts`: junção a mais por turno e relação não verificada (`PGRST201` se houver duas FKs). `p_account_id` em `claim_ai_reply_slot`: exige migração e deploy em duas etapas, sem ganho contra ameaça que já pressupõe o servidor comprometido                                                                                                                                            |
| D-4  | 7          | **Consulta do portão de automações que falha fecha**: a IA não responde aquela mensagem, e o log leva só o código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Abrir na falha (hoje): pode responder em dobro com uma automação, o que a regra 2 de `ia-agentes.md` existe para evitar                                                                                                                                                                                                                                                                                                                   |
| D-5  | 12         | **O portão olha o mesmo escopo do motor de automações**: só as automações sem canal e as do canal da mensagem. Sem canal conhecido, continua por conta (o mais conservador)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Manter por conta: silencia a IA em números que não têm automação, contra a SPEC 065 D-4. Ler o canal da conversa: o motor usa o canal da mensagem (`ingest.ts:588`); usar o mesmo valor evita divergência                                                                                                                                                                                                                                 |
| D-6  | 4          | **Envio que lança depois da vaga vira handoff com nota**; vaga não volta e não há nova tentativa. O `catch` geral passa a logar só o código do erro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Devolver a vaga e tentar de novo: duplica a resposta quando o erro vem depois de a Meta aceitar (`send.ts:806`). Nova tentativa limitada: mesmo risco. Só log (hoje): ninguém sabe que o cliente ficou sem resposta                                                                                                                                                                                                                       |
| D-7  | 8          | **Conferir o `error` dos dois `UPDATE`**: a pausa tenta de novo uma vez; a atribuição roda mesmo se a pausa falhar (conversa atribuída também desliga a IA); o que não gravar vai ao log com o código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Transação numa RPC: migração para um caso de banco fora do ar, em que nada mais funcionaria                                                                                                                                                                                                                                                                                                                                               |
| D-8  | 11         | **O corte vai para `logAiUsage`**, o único ponto de escrita: `tool_calls` em 0 a 200 e `steps` em 1 a 20, os limites do `CHECK` da 105                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Cortar em cada chamador: já falhou uma vez por esquecimento                                                                                                                                                                                                                                                                                                                                                                               |
| D-9  | 10         | **Folga de 60 s nas duas rotas de webhook**: `maxDuration = 120` na da Meta e declarado (120) na da Evolution; o prazo do laço fica em 60 s. Um teste prende `maxDuration × 1000 − deadlineMs ≥ 30.000` nas duas rotas. Turno lento vira linha de log com a duração                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Baixar o prazo do laço para 45 s: transforma turnos lentos legítimos em erro, sem medida que justifique, e não muda nada em produção (standalone não corta)                                                                                                                                                                                                                                                                               |
| D-10 | 2          | **Uma execução por documento, e o fechamento confere o texto**: o `PATCH` não devolve a `pending` um documento em `indexing` recente (só grava o texto novo); o `finish` exige também o mesmo `content_hash` e `title` da reivindicação; se o texto mudou, a própria execução devolve o documento a `pending` e ele é indexado de novo. Sem migração                                                                                                                                                                                                                                                                                                                                                                                                                              | Coluna de geração e RPC de escrita guardada das fatias: fecha também a retomada de documento parado, mas exige migração, mudança na RPC de busca ou nas inserções em lote e código compatível com o banco antigo, para um caso residual (§5.9)                                                                                                                                                                                            |
| D-11 | 15         | **Contagem com erro devolve `searchFailed: true`**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D-12 | 6          | **Chave de embeddings ilegível = sem alvo, nos dois carregadores**; nenhuma troca silenciosa para a chave do chat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Fazer o indexador também cair na chave do chat: a conta pagaria embeddings com uma chave que o admin não escolheu para isso, e a rota de reindexar já para com aviso nesse caso (`knowledge/reindex/route.ts:57-70`)                                                                                                                                                                                                                      |
| D-13 | 17         | **`loadAiConfig` lança erro tipado** (`AiError`: `key_decrypt_failed` 400 para chave ilegível, `database_error` 500 para erro de banco) e as rotas repassam o `AiError` como veio                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Inspecionar a mensagem nas rotas: frágil                                                                                                                                                                                                                                                                                                                                                                                                  |
| D-14 | 16         | **Leitura do corpo num helper** (`readJsonBody` em `providers/shared.ts`): falha de leitura vira `toNetworkError` (logo `timeout` quando é prazo), JSON malformado continua `empty_response`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D-15 | 5          | **O código adota a lista do banco**: `RESERVED_TOOL_NAMES` = os 10 de `TOOL_KEYS` + `send_form_link`, usada por `validateName`; `send_form_link` fica reservado para a SPEC 086 I-15 e **não** vira ferramenta. `23514` do `CHECK` vira `400 name_reserved`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Tirar `send_form_link` do banco: migração, e o nome voltaria a ser livre antes da I-15                                                                                                                                                                                                                                                                                                                                                    |
| D-16 | 14         | **Intervalo de 12 s** (no máximo 15 requisições por minuto no balde de 30) e o painel mantém o último dado quando uma consulta falha                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Balde próprio maior: mexe no limite de taxa para esconder um polling agressivo                                                                                                                                                                                                                                                                                                                                                            |
| D-17 | 20         | **`verify-106` escolhe conversa não pausada e sem atribuição**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D-18 | 13, 18, 19 | **Só comentários**: corrigir os seis comentários do item 19 e o de `examples.ts`; `configOwnerUserId` e `userId` ficam (assinatura compartilhada com os flows), com o comentário dizendo que não têm efeito no envio                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Remover o parâmetro: mexe em `ingest.ts`, nos flows e nos testes, por um efeito nulo                                                                                                                                                                                                                                                                                                                                                      |
| D-19 | —          | **Sem migração e sem interruptor novo.** Tudo é código; reversão por `git revert` da fase. `AI_TOOL_WRITES=off` segue como está                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Interruptor para a guarda de links: desligá-la reabre a exfiltração; o falso positivo só entrega a conversa a um humano                                                                                                                                                                                                                                                                                                                   |
| D-20 | —          | **Cada fase regenera os blocos literais dos anexos por script** (`docs/references/agentes-ia/scripts/regenerar-anexos.mjs`, junto dos verificadores), e a última fase (F5) revisa o texto: apêndice F, referência, guia e README, e refaz as provas às cegas das seções tocadas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Editar os anexos à mão: foi assim que divergem. Regenerar só no fim: o conjunto fica desatualizado entre a F1 e a F4, e cada fase pode ir a produção sozinha. Script em `scripts/` da raiz: a pasta está no `.gitignore`                                                                                                                                                                                                                  |

---

## 5. Desenho

Ordem de leitura = ordem das fases (§7). Mensagens de log: só contagem, código e identificador técnico (UUID), **nunca** texto de mensagem, telefone, e-mail ou link.

### 5.1 Sentinela de handoff (D-1, item 3)

**Problema**: §3, item 3.

**Módulo novo `src/lib/ai/untrusted.ts`** (sem import de outro módulo de `src/lib/ai/`):

- Constantes movidas para cá: `HANDOFF_SENTINEL` (`'[[HANDOFF]]'`), `KNOWLEDGE_TAG`, `EXAMPLE_TAG`, `TOOL_RESULT_TAG`, `BUSINESS_CONTEXT_HEADER`. `defaults.ts` e `tools/wrap.ts` as **reexportam** com o mesmo nome (nenhum import de fora muda).
- `neutralizeHandoffSentinel(text)`: **varredura linear**, como implementada em `untrusted.ts`. A palavra é achada por `SENTINEL_CORE_RE = /hand(?:\s*-\s*|\s*)off/gi` (duas alternativas, não `\s*-?\s*`, que seria quadrática numa corrida de espaços); para cada ocorrência, o laço anda para a esquerda consumindo `[` (espaços entre eles permitidos, nunca antes do primeiro) e para a direita consumindo `]` (idem), e só troca por `[HANDOFF]` se achou **pelo menos um `[` e um `]`**; a retomada começa depois do último `]` consumido (`return last === 0 ? text : out + text.slice(last)`). Como consome todos os colchetes (com espaço entre eles) antes e depois, nunca sobra `[` ou `]` encostado no `[HANDOFF]` de saída: a saída **nunca** contém `[[HANDOFF]]`. **Por que não uma expressão única**: a forma `text.replace(/(?:\[\s*)+hand\s*-?\s*off(?:\s*\])+/gi, '[HANDOFF]')`, que este §5.1 propunha no rascunho, é **quadrática** numa corrida longa de `[` (medido na F5: 20 mil `[` levaram ~3 s; 100 mil, ~30 s), e o texto vem de dado de terceiros guardado, de tamanho qualquer. A varredura leva 1 ms em 100 mil `[` (medido; `testar-sentinela.mjs` tem um limite de 2 s). O resultado é o mesmo da expressão em todas as propriedades abaixo (200 mil cadeias aleatórias, 0 diferenças).
- `neutralizeUntrusted(text)`: normaliza uma **cópia** (`n`: NFKC sem `\p{Cf}`), aplica sobre `n` o sentinela acima, as tags e os cabeçalhos confiáveis (o do negócio e o do dono da plataforma, SPEC 091; o corpo que era de `defaults.ts`, nessa ordem) e **devolve `text`, o original, quando o resultado é igual a `n`**; só quando algo foi neutralizado devolve o resultado (já normalizado). O dado legítimo não muda, e o suspeito sai neutralizado como antes. Idempotente: texto limpo volta igual; texto neutralizado já é a forma normalizada e limpa.

  ```ts
  export function neutralizeUntrusted(text: string): string {
    const n = text.normalize('NFKC').replace(/\p{Cf}/gu, '');
    const out = neutralizeNormalized(n); // sentinela, tags, cabeçalho, nessa ordem
    return out === n ? text : out;
  }
  ```

- `defaults.ts`: `neutralizeUntrusted` e `neutralizeExampleText` passam a delegar a `untrusted.ts`; corrigir o comentário de `:207-215`.
- `tools/wrap.ts`: `neutralizeTag` (`:49-53`) sai; `wrapToolResult` usa `neutralizeUntrusted(safeStringify(value))`. Efeito: o resultado de ferramenta ganha a detecção por NFKC e sem caracteres invisíveis, as variantes de tag com entidade, `-`, `_` ou espaço, e o cabeçalho forjado; **dado legítimo continua idêntico, byte a byte**. O conteúdo embrulhado é só texto para o modelo (`agent-loop.ts:531`); ninguém o interpreta como JSON depois.
- `generate.ts` (`parseGeneration`) **não muda**: lê a saída do modelo e casa o sentinela exato. `tools/note-handoff.ts`, `handoff.ts`, `compose.ts` e `tuning/**` não neutralizam nem leem o sentinela (conferido com `grep`).

**Prova (rascunho, 2026-11-30, com a expressão única; repetida na F5 com a varredura linear, mesmos resultados)**: a expressão acima, com NFKC e `\p{Cf}` antes, levou `[[[HANDOFF]]]`, `[[[[HANDOFF]]]]`, `[[[ hand-off ]]]`, `[ [HANDOFF] ]`, `[[ [HANDOFF]]]`, `［［HANDOFF］］`, `[[HAND​OFF]]`, `[[​[HANDOFF]]]` e `[[[HANDOFF]] ]]` a `[HANDOFF]`, e 200 mil cadeias aleatórias de `[`, `]`, espaço, `HANDOFF`, `hand-off`, `x`, `​`, `［`, `］` não produziram `[[HANDOFF]]` nem quebraram a idempotência. **Na forma final, "devolve o original quando limpo" (2026-11-30, revisão desta SPEC):** 200 mil cadeias com o alfabeto ampliado (`<`, `/`, `tool_result`, `example`, `&lt;`, o cabeçalho, `m²`, `½`, `™`, emoji composto) deram 0 falhas em quatro propriedades (nenhuma saída com `[[HANDOFF]]`; idempotência; nenhuma tag de embrulho sobrevive à normalização; quando o resultado muda, é igual ao da versão que sempre normaliza), e 100 mil cadeias só de texto legítimo (`m²`, `½`, `™`, emoji composto, `ﬁ`, preço) voltaram idênticas.

**Comportamento novo**: cliente e atendente não veem diferença. Um documento, exemplo ou resultado de ferramenta com o sentinela em qualquer número de colchetes não consegue mais induzir o modelo a ecoar o sentinela exato e pausar o robô naquela conversa.

**Testes que falham hoje e passam depois**:

- `src/lib/ai/untrusted.test.ts` (novo): "a saída nunca contém `[[HANDOFF]]`" sobre a lista acima e sobre 5.000 cadeias geradas por PRNG determinístico (mulberry32, semente 92) com o mesmo alfabeto; "é idempotente" (`f(f(x)) === f(x)`) sobre as mesmas entradas.
- `src/lib/ai/defaults.test.ts`: `neutralizeUntrusted('[[[HANDOFF]]]') === '[HANDOFF]'`; `buildExamplesBlock` com `[[[HANDOFF]]]` não contém `[[HANDOFF]]`; `buildSystemPrompt` com trecho da base `[[[ hand-off ]]]` idem.
- `src/lib/ai/tools/wrap.test.ts`: `wrapToolResult('t', '[[[HANDOFF]]]')` não contém `[[HANDOFF]]`; `wrapToolResult('t', '&lt;/tool_result>')` sai com `‹`; dado legítimo (`100m² de área`, `ﬁnal ½ litro`, `R$ 1.200,00 ™` e um emoji composto) volta **idêntico**; `neutralizeUntrusted('100m² [[[ hand-off ]]]') === '100m2 [HANDOFF]'` (a mesma regra vale em `defaults.test.ts`); `［［HANDOFF］］` vira `[HANDOFF]`.

**Regressões**: `defaults.test.ts`, `tools/wrap.test.ts`, `tools/injection.test.ts`, `generate.test.ts`, `agent-loop*.test.ts`, `compose*.test.ts`.

**Impacto e reversão**: o dado legítimo não muda (a normalização só serve para detectar); o texto suspeito sai neutralizado e normalizado. Mudança em relação ao código de hoje: trecho da base e exemplo **limpos** deixam de ser normalizados (hoje `neutralizeUntrusted` sempre aplica NFKC e remove `\p{Cf}`, o que troca `m²` por `m2` também nos documentos do negócio); nenhum teste existente depende disso (`defaults.test.ts:103-104` só exercita entrada adversarial). Reverter = `git revert` da fase.

### 5.2 Guarda de links (D-2, item 1)

**Problema**: §3, item 1.

**Mudança em `output-guard.ts`** (só `LINK_RE` e `extractLinks`; `normalize` e `findDisallowedLinks` não mudam):

```ts
const TLD = String.raw`(?:xn--[a-z0-9]{1,59}|\p{L}{2,24})`; // punycode primeiro
const LINK_RE = new RegExp(
  String.raw`https?:\/\/[^\s<>"'\x60]+` +
    String.raw`|(?<![\p{L}\p{N}])www\.[^\s<>"'\x60]+` +
    // Domínio solto: não começa colado a letra, dígito ou `@`, nem logo depois
    // de "letra/dígito/@ + ponto" (meio de um domínio ou de um e-mail). Depois
    // de `.`, `-`, `/` ou `//` (ftp://, //host, /host, ...host) ele é achado.
    String.raw`|(?<![@\p{L}\p{N}])(?<![@\p{L}\p{N}]\.)(?:${LABEL}\.)+${TLD}(?![\p{L}\p{N}])${REST}` +
    String.raw`|(?<![\p{N}.])(?:${OCTET}\.){3}${OCTET}(?![\p{N}])${REST}`,
  'giu'
);
/** Ponto de largura total, ideográfico e de meia largura: `.` para quem lê o link (IDNA). */
const ALT_DOTS = /[。．｡]/g;
// extractLinks(text): matchAll sobre text.replace(ALT_DOTS, '.'), o resto igual.
```

**Acréscimo da correção do resíduo da F5 (esquema com usuário)**: uma alternativa nova em `LINK_RE`, logo depois de `https?://`, e uma linha de `normalize`:

```ts
// scheme://usuário[:senha]@host, qualquer esquema: o link inteiro (o `@` não é de e-mail)
const SCHEME_USERINFO = String.raw`[a-z][a-z0-9+.\-]{0,31}:\/\/[^\s<>"'\x60@\/?#]*@[^\s<>"'\x60]+`;
//   ... String.raw`https?:\/\/[^\s<>"'\x60]+` + `|${SCHEME_USERINFO}` + String.raw`|(?<![...`
// normalize: qualquer esquema é lido como está (antes, só http(s): `https://ftp://user@host`, host `ftp`)
const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(link)
  ? link
  : `https://${link}`;
```

O esquema de até 32 caracteres mantém a busca linear (sem o limite, uma sequência longa de letras seria varrida a partir de cada letra; medido: 1,2 milhão de caracteres em ~110 ms, crescimento linear); o usuário termina em `/`, `?`, `#`, espaço ou nos delimitadores de link, então `ftp://loja.com.br/x?e=ana@x.com` e `ftp://loja.com.br e ana@x.com` não casam (o `@` está fora da autoridade). Um link com usuário continua não normalizável e é retido, **mesmo** que o administrador o tenha escrito igual no texto confiável.

Como `findDisallowedLinks` passa o texto confiável pela mesma `extractLinks`, `ftp://loja.com.br/arquivo` nas instruções do admin torna `loja.com.br/arquivo` confiável, como antes valia para `https://`.

**Tabela de formatos** (medida no rascunho com o módulo atual e a expressão acima; "retido" = host fora do texto confiável):

| Formato na resposta                                                                                                                   | Hoje           | Depois                                    |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------------------- |
| `https://loja.com.br/catalogo` presente no prompt; `loja.com.br` com o host no prompt                                                 | aceito         | aceito                                    |
| `https://loja.com.br/catalogo?e=…`, `evil.example/x`, `www.evil.example/x`, `10.0.0.1/x`, `evil.example:8080/x`, `wa.me/55…`          | retido         | retido                                    |
| `ftp://`, `smb://`, `https:/` (uma barra), `//evil.example/x`                                                                         | **passa**      | retido                                    |
| `-evil.example/x`, `/evil.example/x`, `.evil.example/x`, `Veja...evil.com/x`                                                          | **passa**      | retido                                    |
| `evil.com-/x?e=…` (TLD seguido de `-`)                                                                                                | **passa**      | retido (`evil.com`)                       |
| `evil.xn--p1ai/x`, `xn--e1afmkfd.xn--p1ai/x`                                                                                          | **passa**      | retido                                    |
| `evil．example/x`, `evil。example/x`                                                                                                  | **passa**      | retido                                    |
| `ftp://user@evil.com/x`, `ftp://user:pw@evil.com/x`, `smb://a@evil.com/x` (esquema que não é `http(s)`, com `@` ASCII)                | **passa**      | retido (extrai o link inteiro)            |
| `ana@loja.com.br`, `ana@x.evil.com` (e-mail)                                                                                          | não é link     | não é link                                |
| `Sr.Silva`, `Fim.Próximo`, `arquivo-final.pdf`, `2.dias`, `ana.silva@loja.com.br` (e-mail com ponto antes do `@`: extrai `ana.silva`) | falso positivo | falso positivo (igual)                    |
| `hxxps://evil[.]example`, `mailto:`, `tel:`                                                                                           | não é link     | não é link (resíduo)                      |
| Texto em chinês ou japonês com `。` entre palavras                                                                                    | —              | falso positivo novo, raro no mercado-alvo |

Nas 28 frases comuns de atendimento medidas (preço, prazo, CEP, telefone, CPF, cupom, "dia 10//12", "Ok...tudo certo", e-mail), o conjunto de falsos positivos é **o mesmo** de hoje.

**E-mail com ponto antes do `@`** (`ana.silva@loja.com.br`) é falso positivo hoje e depois: a expressão extrai `ana.silva` (o domínio depois do `@` não conta; o e-mail sem ponto, `ana@loja.com.br`, não é link). Efeito: resposta que cita um e-mail assim e não o tem no texto confiável é retida e a conversa vai a um humano; se o e-mail está nas instruções do administrador, os dois lados extraem o mesmo `ana.silva` e a resposta passa. Medido (executado, 2026-11-30). Acrescentar `(?!@)` depois do TLD o eliminaria (medido: só mudam as linhas com `@`), mas afrouxa a guarda para `evil.com@x.io/p?e=…`; ver a D-2 e P-6.

**Comportamento novo**: resposta com um dos formatos novos é retida e a conversa vai a um humano com o resumo determinístico, como já acontece com `https://`; o log continua `[ai auto-reply] reply held: link not from the business` com `{ conversationId, links: <número> }`.

**Testes do resíduo do esquema com usuário** (`src/lib/ai/output-guard.test.ts`, escritos antes e vistos falhar no código da F5): `ftp://user@evil.com/x`, `ftp://user:pw@evil.com/x`, `smb://a@evil.com/x` e `1ftp://user@evil.com/x` são retidos; `extractLinks` devolve o link inteiro sem a pontuação final; o mesmo link escrito pelo administrador não o torna confiável; `ftp://loja.com.br/x?e=ana@x.com` e `ftp://loja.com.br e ana@x.com` não caem na alternativa nova; os e-mails comuns seguem sem link. Também em `scripts/testar-guarda-links.mjs`.

**Testes que falham hoje e passam depois** (`src/lib/ai/output-guard.test.ts`): um caso por linha "**passa** → retido" da tabela; `ftp://loja.com.br/x` no texto confiável aceita `loja.com.br/x` na resposta; `ana@loja.com.br` e `ana@x.evil.com` continuam sem link; `ana.silva@loja.com.br` continua extraindo `ana.silva` (teste de caracterização do resíduo: passa antes e depois) (uma versão intermediária da expressão extraía `com.br` daqui: é o motivo do segundo lookbehind).

**Regressões**: `output-guard.test.ts` inteiro; `auto-reply.test.ts` ("holds a reply with a link…", "sends a reply whose link is in the business instructions").

**Impacto e reversão**: piora possível = mais handoffs por falso positivo. Antes de publicar, contar no log de produção quantas respostas foram retidas por dia (`reply held`) e comparar com a semana seguinte; aumento sustentado acima de 2× pede revisão das frases retidas (o mantenedor lê a conversa no inbox, não o log). Reversão: `git revert`.

**Resíduo registrado na F5, corrigido depois** (medido executando o módulo entregue da F5): `scheme://usuário@host` com **arroba ASCII** e esquema que não é `http(s)` (`ftp://user@evil.com/x`, `ftp://user:pw@evil.com/x`) **passava**: o `@` era lido como o de um e-mail (o lookbehind barra o domínio logo depois de `@`), e nenhum link era extraído. Com o arroba de largura total (`ftp://user＠evil.com/x`) o NFKC não é aplicado ao texto da guarda, mas o `＠` não é `@` ASCII: o domínio é achado e retido (`['evil.com/x']`), antes e depois. O `http(s)://usuário@host` já era retido pela normalização (que recusa usuário e senha). **Correção** (sessão própria, 2026-12-22): a alternativa `SCHEME_USERINFO` acima extrai `ftp://user@evil.com/x`, `ftp://user:pw@evil.com/x` e `smb://a@evil.com/x` inteiros e a normalização os recusa, então são sempre retidos. Medido depois: `ana@loja.com.br`, `ana@x.evil.com` e `ana.silva@loja.com.br` seguem como antes (sem link, sem link, `ana.silva`); as 28 frases comuns seguem com zero extração; `1ftp://user@evil.com/x` também é retido (a busca não depende do que vem antes do esquema).

**P-6 e `a@evil.example/?e=123` (decisão desta correção, sem aplicar):** **não entra no mesmo escopo.** O resíduo corrigido tem `esquema://` imediatamente antes do usuário, o que não deixa dúvida de que aquilo é endereço de rede e não e-mail. `a@evil.example/?e=123` não tem esquema: o `@` é ambíguo de verdade, e a clicabilidade no WhatsApp segue sem verificação. Medida num rascunho (fora do código), uma alternativa `x@domínio` seguido de `/`, `?` ou `#` (`(?<![\p{L}\p{N}])[^\s<>"'\x60@\/?#]+@(?:${LABEL}\.)+${TLD}(?=[\/?#])${REST}`) extrai `a@evil.example/?e=123`, `evil.com@x.io/p?e=1`, `ana@loja.com.br?assunto=x` e `contato@loja.com.br/atendimento`, e **não** extrai `ana@loja.com.br`, `ana@x.evil.com`, `ana.silva@loja.com.br` nem `Escreva para contato@loja.com.br.`: é viável e barata, e fica como candidata se o log de `reply held` ou um caso real mostrar o formato. `ana.silva@…` não foi tocado.

**Não verificado**: quais desses formatos o WhatsApp torna clicáveis. A guarda não depende disso: retém todo host desconhecido.

### 5.3 Filtro de conta no auto-reply (D-3, item 9)

- `auto-reply.ts:88-92`: `.eq('id', conversationId).eq('account_id', accountId)`. Sem linha = a função sai, como hoje.
- `handOff` (`:191`, `:195-199`): os dois `UPDATE` ganham `.eq('account_id', accountId)` (ver também §5.6).
- `context.ts`: consulta igual; o comentário de `buildConversationContext` passa a dizer "pré-condição: o chamador já confirmou que `conversationId` é da conta (o auto-reply pela leitura filtrada, o rascunho pela RLS, a captura pela rota autorizada)".
- Nenhuma RPC muda (D-3).

**Testes**: o fake de `auto-reply.test.ts` passa a registrar `[tabela, coluna, valor]` de cada `.eq()` (hoje o ignora, `:111-162`). Casos novos, que falham hoje: "a leitura da conversa filtra por account_id"; "os dois UPDATE do handoff filtram por account_id". Regressões: todo `auto-reply.test.ts`.

**Impacto**: nenhum para conta real (o id sempre foi da conta). Reversão: `git revert`.

### 5.4 Portão de automações: erro e canal (D-4 e D-5, itens 7 e 12)

- `DispatchArgs` ganha `channelId?: string | null`; `ingest.ts:616-621` passa `channelId: ctx.channelId`.
- Módulo puro novo `src/lib/automations/channel-scope.ts`: `export function automationChannelFilter(channelId: string | null | undefined): string | null` → devolve `channel_id.is.null,channel_id.eq.<id>` quando `channelId` casa `^[A-Za-z0-9_-]+$` (a mesma regra de `engine.ts:52`), senão `null`. `engine.ts` **não** é alterado nesta SPEC.
- A consulta (`auto-reply.ts:79-86`) aplica `.or(filtro)` quando há filtro; sem filtro, fica por conta (como hoje). Lê `error`: com erro, `console.error('[ai auto-reply] automations gate query failed', { code: error.code ?? 'unknown' })` e `return`.

**Comportamento novo**: (a) consulta com erro = a IA não responde aquela mensagem (fica no inbox); (b) automação de mensagem restrita a outro número deixa de silenciar a IA neste número. Automação sem canal e automação deste número continuam silenciando.

**Testes que falham hoje** (`auto-reply.test.ts`): "stands down when the automations query fails"; "answers when the only message automation is scoped to another channel"; "stands down for an automation of this channel"; "stands down for an unscoped automation". `src/lib/automations/channel-scope.test.ts` (novo): UUID válido, id com vírgula ou parêntese → `null`, ausente → `null`. Regressão: "stands down when an active message-level automation exists".

**Impacto**: (b) muda o que a conta vê: a IA passa a responder em números onde antes calava. Antes de publicar, o mantenedor conta as contas afetadas no `vn` (só leitura; P-2):

```sql
SELECT count(DISTINCT a.account_id)
  FROM automations a
  JOIN ai_configs c ON c.account_id = a.account_id
 WHERE a.is_active
   AND a.trigger_type IN ('new_message_received', 'keyword_match')
   AND a.channel_id IS NOT NULL
   AND c.is_active AND c.auto_reply_enabled
   AND NOT EXISTS (
     SELECT 1 FROM automations b
      WHERE b.account_id = a.account_id AND b.is_active
        AND b.trigger_type IN ('new_message_received', 'keyword_match')
        AND b.channel_id IS NULL);
```

Zero = nenhuma conta muda. Reversão: `git revert`.

### 5.5 Envio que falha depois da vaga (D-6, item 4)

- Helper local em `auto-reply.ts`: `safeErrorCode(err)` = `err.code` se for texto que casa `^[A-Za-z0-9_.-]{1,40}$`, senão `err.name` se for texto, senão `'unknown'`. Nunca a mensagem.
- `engineSendText` (`:342-349`) num `try`. No `catch`: `console.error('[ai auto-reply] send failed, handing off', { conversationId, code: safeErrorCode(err) })`, depois `handOff(buildHandoffSummary({ messages, replyCount: conv.ai_reply_count ?? 0, note: 'send_failed' }))` e `return`. A vaga fica gasta; não há nova tentativa.
- `handoff.ts`: `buildHandoffSummary` ganha `note?: 'send_failed'`; com ela, depois da frase-base entra ` The automatic reply may not have been delivered.` (o resumo é texto interno em inglês, como o atual; não é traduzido na tela).
- O `catch` geral (`:350-352`) passa a `console.error('[ai auto-reply] dispatch failed', { conversationId, code: safeErrorCode(err) })`.
- Releitura (`stillOurs`) que falha continua saindo calada: a conversa não está pausada nem atribuída, a mensagem está na fila e a próxima mensagem do cliente tenta de novo.

**Comportamento novo**: cliente sem resposta passa a ter um humano avisado (conversa pausada para o robô, na fila ou com o agente de handoff, nota "may not have been delivered"). Se a Meta tiver aceitado a mensagem antes do erro, o cliente recebeu a resposta e a conversa fica com um humano: aceito.

**Testes que falham hoje**: `auto-reply.test.ts` "a send that throws after the slot hands off with the send_failed note" (pausa gravada, `engineSendText` chamado uma vez, nenhuma nova tentativa); "the dispatch log carries the error code, never the message" (erro com `message` contendo um telefone; o `console.error` espionado não contém o telefone). `handoff.test.ts`: nota presente com `note: 'send_failed'`, ausente sem ela.

**Impacto**: com canal fora do ar, cada mensagem que chegar pausa a conversa (o humano reativa pelo inbox). Reversão: `git revert`.

### 5.6 Resultado dos `UPDATE` do handoff (D-7, item 8)

```ts
const pause = () =>
  db
    .from('conversations')
    .update(update)
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .select('id');
let { data: paused, error: pauseErr } = await pause();
if (pauseErr) ({ data: paused, error: pauseErr } = await pause()); // uma nova tentativa
if (pauseErr)
  console.error('[ai auto-reply] handoff pause not recorded', {
    conversationId,
    code: pauseErr.code ?? 'unknown',
  });
else if (!paused?.length)
  console.error('[ai auto-reply] handoff pause matched no conversation', {
    conversationId,
  });
if (assignTo) {
  const { error: assignErr } = await db
    .from('conversations')
    .update({ assigned_agent_id: assignTo })
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .is('assigned_agent_id', null);
  if (assignErr)
    console.error('[ai auto-reply] handoff assignment not recorded', {
      conversationId,
      code: assignErr.code ?? 'unknown',
    });
}
```

A atribuição roda mesmo com a pausa falhando: conversa atribuída também tira a IA (`auto-reply.ts:94`, `110:57`). Estados finais: pausada e na fila; pausada e atribuída; atribuída sem pausa (a IA não responde por estar atribuída); nenhum dos dois só com banco fora do ar, registrado no log.

**Testes que falham hoje** (`auto-reply.test.ts`, com o fake devolvendo erro): "retries the pause once and logs the code when it still fails"; "still assigns when the pause failed"; "logs when the assignment fails". Regressões: o bloco `dispatchInboundToAiReply — handoff`.

### 5.7 Uso gravado (D-8, item 11)

`usage.ts`: constantes `MAX_LOGGED_TOOL_CALLS = 200` e `MAX_LOGGED_STEPS = 20` (comentário: `CHECK` da 105). No `insert`: `tool_calls: clamp(round(toolCalls), 0, 200)`, `steps: clamp(round(steps), 1, 20)`, só quando definidos (como hoje). `sources.ts` não muda. Corrigir o comentário de `:23` ("one row per reply").

**Testes que falham hoje** (`usage.test.ts`): `toolCalls: 250` grava 200; `steps: 0` grava 1. Regressão: `usage*.test.ts`, `sources.test.ts`.

### 5.8 Folga de tempo das rotas de webhook (D-9, item 10)

- `src/app/api/whatsapp/webhook/route.ts:53`: `export const maxDuration = 120;` e o comentário de `:49-52` explica a conta (60 s do laço + ingestão, composição e envio).
- `src/app/api/channels/evolution/webhook/[secret]/route.ts`: `export const maxDuration = 120;` com o mesmo comentário. O valor fica literal (configuração de segmento do Next precisa ser estática).
- `auto-reply.ts`: `const startedAt = Date.now()` no início; ao sair por envio ou handoff, se `Date.now() - startedAt > 45_000`, `console.warn('[ai auto-reply] slow turn', { ms })`. É a medida: `docker logs <container> | grep 'slow turn'` conta quantos turnos chegam perto do limite.

**Testes que falham hoje**: em `src/app/api/whatsapp/webhook/route.test.ts` e `src/app/api/channels/evolution/webhook/[secret]/route.test.ts`, `expect(maxDuration * 1000 - DEFAULT_AGENT_LIMITS.deadlineMs).toBeGreaterThanOrEqual(30_000)` (hoje: 0 na Meta e `NaN` na Evolution). `auto-reply.test.ts`: "logs a slow turn with its duration only" (relógio falso).

**Impacto**: nenhum em produção standalone. Em plataforma que aplica `maxDuration`, o teto real é o do plano. **Não verificado**: o teto da Vercel para um fork.

### 5.9 Corrida da indexação (D-10, item 2)

**`src/app/api/ai/knowledge/[id]/route.ts`** (`PATCH`, só quando `reindex` é verdadeiro; tags e interruptor seguem como estão):

1. `UPDATE` com os campos novos e `status = 'pending'`, `index_attempts = 0`, `index_error = null`, `index_started_at = null`, filtrado por conta, id e `or('status.neq.indexing,index_started_at.lt.<agora − INDEXING_STALE_MINUTES>')` (o mesmo filtro de `knowledge/reindex/route.ts:85-88`), com `.select('id')`. Linha devolvida → `scheduleIndexing` e `200 { success: true, reindexed: true }`.
2. Sem linha: `UPDATE` só dos campos de conteúdo (`title`, `content`, `content_hash`, `char_count`, mais `tags`/`is_enabled` se vieram), filtrado por conta, id, `status = 'indexing'` e `index_started_at >= <corte>`, com `.select('id')`. Linha devolvida → `200 { success: true, reindexed: true }` sem `scheduleIndexing` (a execução em curso verá a troca).
3. Sem linha de novo (a execução terminou entre 1 e 2): repete o passo 1 uma vez. Ainda sem linha: relê o documento; não existe → `404`; existe → `409 { error: 'Document is being indexed. Try again in a few seconds.', code: 'index_busy' }`.

**`src/lib/ai/ingest/indexer.ts`**:

- `ROW_COLUMNS` e `IndexRow` ganham `content_hash` (`string | null`).
- `finish` passa a filtrar também `.eq('title', doc.title)` e `content_hash` (`.eq` com valor, `.is(..., null)` quando nulo), com `.select('id')`, e devolve `boolean` (casou ou não). Erro continua só no log (`:118-120`).
- `runClaimed`: em todo `finish` que devolver `false` (inclusive o intermediário do caminho `embedError`, `:171`), chama `requeueChanged(db, doc)`: `UPDATE status = 'pending', index_attempts = 0, index_error = null, index_started_at = null` filtrado por id, `status = 'indexing'` e `index_attempts = doc.index_attempts`, com `.select('id')`. Casou → log `[ai knowledge] document changed during indexing, requeued` com `{ documentId }` e resultado `'requeued'`; não casou → `'skipped'` (outra execução é dona).
- `IndexOutcome` ganha `'requeued'`. `indexPendingDocuments` processa de novo, uma única vez, o id que voltou `'requeued'` na mesma chamada. `sweepKnowledgeIndexing` conta `'requeued'` em `retried` e deixa para o próximo ciclo.

**Por que fecha**: com o passo 2, o `PATCH` nunca cria uma segunda execução sobre um documento em `indexing` recente, então só uma execução troca as fatias; e a busca só lê documento `ready` (`104`, [`ia-agentes.md`](./context/ia-agentes.md) linha 66). Um fechamento como `ready` exige o mesmo texto e título da reivindicação; se mudaram, o documento volta a `pending` e as fatias antigas nunca ficam visíveis.

**Resíduo aceito**: a varredura retoma `indexing` parado há mais de 10 min (`indexer.ts:270-280`); se a execução antiga ainda estiver viva, as duas podem intercalar fatias. Uma indexação de 500 mil caracteres faz até 7 lotes de embeddings de no máximo 30 s cada, abaixo dos 10 min.

**Comportamento novo**: para o admin, salvar duas vezes seguidas deixa o documento em "indexando" um pouco mais e termina com o texto da última gravação. Raro: `409 index_busy` com a mensagem traduzida.

**i18n**: `Agents.knowledge.errors.index_busy` — en: "This document is being indexed right now. Save again in a few seconds."; pt-BR: "Este documento está sendo indexado agora. Salve de novo em alguns segundos." (`ai-knowledge.tsx:117` já traduz `errors.<code>`). `npm run i18n:check`.

**Testes que falham hoje**:

- `src/lib/ai/ingest/indexer.test.ts`: "a run whose document changed while indexing does not mark it ready and requeues it" (o fake de `ingestDocument` muda o `content_hash` da linha durante a chamada; esperado: `pending`, `index_attempts` 0, resultado `'requeued'`, segunda passagem `ready`); "a title change during indexing also requeues"; "finish reports no match" (o fake do `Query` passa a suportar `.is`, `.gte` e `.select` em `update`).
- `src/app/api/ai/knowledge/routes.test.ts`: "PATCH on a document indexing now saves the text and does not requeue it"; "PATCH on a stale indexing document requeues it"; "PATCH returns 409 index_busy after the retries".

**Regressões**: `indexer.test.ts`, `knowledge/routes.test.ts`, `knowledge.test.ts`.

**Impacto e reversão**: nenhum dado muda de formato. Reversão: `git revert`; documentos parados se resolvem pela varredura.

### 5.10 Busca com contagem que falha (D-11, item 15)

`knowledge.ts:222` e `:224-226`: devolvem `{ ...empty, searchFailed: true }` e `console.error('[ai knowledge] chunk count failed', { code })`. Para o auto-reply nada muda (a recuperação é melhor esforço); a tela "Testar recuperação" passa a mostrar falha em vez de "nada casou".

**Teste que falha hoje** (`knowledge.test.ts`): "a failed chunk count reports searchFailed". Regressão: `knowledge/search/route.test.ts`.

### 5.11 Chave de embeddings ilegível (D-12, item 6)

`config.ts`: com `embeddings_api_key` presente e ilegível, `loadAiConfig` devolve `embeddingsTarget: null` (não chama `resolveEmbeddingsTarget`); o log de `:100-102` fica como está (passa a ser verdadeiro). `loadEmbeddingsTarget` não muda.

**Teste que falha hoje** (`config.openrouter.test.ts`): "an unreadable embeddings key does not fall back to the chat key". Regressões: `config*.test.ts`, `knowledge/search/route.test.ts` (`embeddings_key_unreadable`).

**Impacto**: conta OpenRouter com a chave de embeddings ilegível perde a busca semântica no chat até redigitar a chave (hoje ela usava a chave do chat em silêncio). Só com a chave cifrada por outra `ENCRYPTION_KEY`.

### 5.12 Erro tipado ao carregar a configuração (D-13, item 17)

- `config.ts`: erro do `select` (depois da reserva da 105) → `throw new AiError('Could not load the AI configuration.', { code: 'database_error', status: 500 })`, com `console.error('[ai config] load failed', { code })` antes; `decrypt(row.api_key)` num `try` → `throw new AiError('Stored API key could not be decrypted.', { code: 'key_decrypt_failed', status: 400 })`.
- `draft/route.ts:79-87`, `playground/route.ts:77-84`, `eval/runs/route.ts:69-76`, `tools/test/route.ts:39-46`: o `.catch` repassa `AiError` como veio; qualquer outro erro vira `AiError('Could not load the AI configuration.', { code: 'database_error', status: 500 })`. O `console.error` dessas rotas passa a logar só o código. `examples/export/route.ts:25-27` não muda.
- Sem chave i18n nova: `database_error` já existe em `Agents.tuning.errors`; as outras telas caem no texto genérico (`ai-tools.tsx:199-203`).

**Testes que falham hoje**: `config.test.ts` "a database error throws AiError database_error 500" e "an unreadable chat key throws AiError key_decrypt_failed"; `src/app/api/ai/config-load-errors.test.ts` (novo) para as quatro rotas: erro de banco → 500 `database_error`; chave ilegível → 400 `key_decrypt_failed`. Regressões: `routes.openrouter.test.ts`, `tuning-routes.test.ts`, `auto-reply.test.ts`.

### 5.13 Leitura do corpo da resposta (D-14, item 16)

`providers/shared.ts`: `export async function readJsonBody(res: Response): Promise<unknown | null>` — `res.text()` num `try` (falha → `throw toNetworkError(err)`), depois `JSON.parse` num `try` (falha → `null`). Usado em `openai.ts:65`, `anthropic.ts:192` e `openrouter.ts:103-105`.

**Testes que falham hoje** (`providers/openai.test.ts`, `anthropic.test.ts`, `openrouter.test.ts`): corpo cuja leitura rejeita com `DOMException('…', 'TimeoutError')` → `code: 'timeout'`; com `TypeError` → `network_error`. Regressão: JSON malformado continua `empty_response`.

### 5.14 Nomes reservados de ferramenta HTTP (D-15, item 5)

- `tools/types.ts`: `export const RESERVED_TOOL_NAMES = [...TOOL_KEYS, 'send_form_link'] as const;` com o comentário "igual ao `CHECK ai_custom_tools_name_not_native` da 110 (`110_ai_agent_hardening.sql:415-422`); `send_form_link` é da SPEC 086 I-15, ainda não implementada".
- `custom-tools.ts:164`: `validateName` usa `RESERVED_TOOL_NAMES`.
- `mapDbError` (`:108-138`): `code === '23514'` com `message` contendo `ai_custom_tools_name_not_native` → `{ status: 400, code: 'name_reserved', error: 'That name belongs to a built-in tool.' }`.

**Testes que falham hoje** (`tools/custom-tools.test.ts`): `validateName('send_form_link')` → `name_reserved`; criação com o banco falso devolvendo `23514` → `400 name_reserved`; "RESERVED_TOOL_NAMES lists exactly the 11 names of migration 110" (lista literal no teste). Regressões: `custom-tools.test.ts`, `src/app/api/ai/custom-tools/routes.test.ts`.

### 5.15 Polling da avaliação (D-16, item 14)

- Módulo novo `src/lib/ai/tuning/eval-poll.ts`: `EVAL_POLL_MS = 12_000` e `EVAL_POLL_REQUESTS_PER_TICK = 3` (2 detalhes e a lista de rodadas, todos no balde `ai-eval-runs`).
- `ai-tuning-eval.tsx`: usa `EVAL_POLL_MS`; `fetchDetail` devolve `undefined` quando `!res.ok` e o `tick` só troca `detailA`/`detailB` quando o valor não é `undefined` (falha mantém o último dado).
- **Teste** `src/lib/ai/tuning/eval-poll.test.ts`: `(60_000 / EVAL_POLL_MS) * EVAL_POLL_REQUESTS_PER_TICK <= RATE_LIMITS.adminAction.limit / 2`. A outra metade fica para os cliques do admin.
- **Manual**: abrir a aba Ajuste com uma rodada em curso por 2 minutos; nenhum 429 na aba de rede.

### 5.16 `verify-106` (D-17, item 20)

`scripts/verify-106-ai-tool-calls.sql:51-57`: o `WHERE` ganha `AND NOT COALESCE(c.ai_autoreply_disabled, false) AND c.assigned_agent_id IS NULL`; a mensagem de `:59` passa a dizer "conversa não pausada e sem agente". Só leitura e bloco revertido, como antes. Conferência: o mantenedor roda no `vn` depois de aplicar a 110 (esperado: 31 `ok`, 0 falhas). **Não executado nesta SPEC.**

### 5.17 Comentários (D-18, itens 13, 18 e 19)

| Arquivo                                            | Correção                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `plan-gate.ts:10-16`                               | O portão está ligado no auto-reply e nas rotas desde 2026-11-27; a ordem dado → código já foi cumprida             |
| `whatsapp/encryption.ts:7`                         | `(two colons)`                                                                                                     |
| `usage.ts:23`                                      | Uma linha por resposta (tokens somados entre os passos)                                                            |
| `compose.ts:103-104`                               | A consulta às ferramentas HTTP da conta roda em todo turno; sem ferramenta ligada, o turno não leva ferramenta     |
| `defaults.ts:207-215`                              | Já reescrito na D-1                                                                                                |
| `tuning/examples.ts:585-586`                       | A RPC só responde a sessão de admin (110) e o motor a chama com o service role                                     |
| `auto-reply.ts:23-25` e `flows/meta-send.ts:35-37` | `userId`/`configOwnerUserId` não são usados no envio nem na auditoria (mantidos por compatibilidade de assinatura) |

Sem teste (só comentário).

---

## 6. Segurança e LGPD

- **Superfície que diminui**: injeção indireta (documento, exemplo, resultado de ferramenta) não consegue mais forjar o sentinela de handoff nem passar link de exfiltração pelos formatos do §5.2; consultas de serviço do auto-reply ficam presas à conta; o resultado de ferramenta recebe a mesma neutralização do prompt.
- **Superfície que não muda**: nenhuma RPC, policy ou privilégio; nenhuma rota nova; nenhuma variável de ambiente nova.
- **Resíduos corrigidos depois da F5** (commit próprio, 2026-12-22): `ftp://usuário@host/x` com arroba ASCII passava pela guarda de links, e agora é retido (§5.2); o código de log com `error.code ?? 'unknown'` (três pontos de `auto-reply.ts`, mais `config.ts` e `plan-gate.ts`) virou `error.code || 'unknown'`: `??` não cobre o `code: ''` que o PostgREST devolve em falha de rede, e o teste de cada ponto prende `unknown`. Fora de `src/lib/ai/`, o mesmo padrão aparece em `src/lib/forms/`, `src/lib/platform/assistant/`, `src/lib/api/v1/idempotency.ts`, `src/lib/broadcasts/service.ts`, `src/lib/contact-portal/plan-gate.ts` e `src/lib/service/read-after-write.ts`: não tocados (outro escopo)
- **Resíduos aceitos**: e-mail com caminho ou query sem esquema (`a@evil.example/?e=123`, P-6, §5.2); e-mail na resposta não é tratado como link (abrir o e-mail exige o cliente enviar); formatos "desarmados" (`hxxps`, `[.]`) não são clicáveis; e-mail com ponto antes do `@` (`ana.silva@…`) segue falso positivo (§5.2, P-6); retomada de indexação parada com a execução antiga viva (§5.9).
- **Log**: todas as mensagens novas levam só código de erro, contagem, duração ou UUID. O `catch` geral do auto-reply deixa de logar a mensagem do erro, que podia carregar o telefone do contato (`send.ts:442`).
- **LGPD**: o resumo de handoff com `send_failed` não acrescenta dado do cliente além do que o resumo atual já cita (a última mensagem, para a equipe).

## 7. Fases

Uma fase por sessão, com `/code-review high` ao fim. Nenhuma fase tem migração; cada uma pode ir a produção sozinha, na ordem abaixo (segurança primeiro).

| Fase | Entrega                                                                                                                                                                    | Migração | Modelo sugerido                                                                        | Pronto quando                                                                                                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1   | Defesas de conteúdo: D-1 (`untrusted.ts`, `defaults.ts`, `tools/wrap.ts`) e D-2 (`output-guard.ts`)                                                                        | —        | Sonnet 5.5 (expressões dadas aqui); Opus 5.5 só se um teste do §5.1 ou §5.2 não fechar | Testes novos de §5.1 e §5.2 falham no código antigo e passam; regressões verdes; validação local; **conjunto de referência regenerado** (`regenerar-anexos.mjs`, depois `verificar-anexos.mjs` e `verificar-citacoes.mjs` verdes) |
| F2   | Auto-reply: D-3, D-4, D-5, D-6, D-7, D-8, D-9 (`auto-reply.ts`, `context.ts` comentário, `handoff.ts`, `usage.ts`, `channel-scope.ts`, `ingest.ts`, duas rotas de webhook) | —        | Sonnet 5.5                                                                             | Idem; consulta do §5.4 rodada pelo mantenedor antes do deploy (P-2); **conjunto de referência regenerado** (`regenerar-anexos.mjs`, depois `verificar-anexos.mjs` e `verificar-citacoes.mjs` verdes)                              |
| F3   | Base e configuração: D-10, D-11, D-12, D-13, D-14 (`indexer.ts`, `knowledge/[id]/route.ts`, `knowledge.ts`, `config.ts`, quatro rotas, três adaptadores) e a chave i18n    | —        | Sonnet 5.5                                                                             | Idem, com `npm run i18n:check`; **conjunto de referência regenerado** (`regenerar-anexos.mjs`, depois `verificar-anexos.mjs` e `verificar-citacoes.mjs` verdes)                                                                   |
| F4   | Ferramentas, avaliação, script e comentários: D-15, D-16, D-17, D-18                                                                                                       | —        | Sonnet 5.5                                                                             | Idem; teste manual do §5.15; **conjunto de referência regenerado** (`regenerar-anexos.mjs`, depois `verificar-anexos.mjs` e `verificar-citacoes.mjs` verdes)                                                                      |
| F5   | Documentação (D-20): contexto, texto do conjunto de referência e provas às cegas (§9.1)                                                                                    | —        | Sonnet 5.5                                                                             | `verificar-tudo.mjs` verde; provas às cegas refeitas e registradas; conferências do §9.1                                                                                                                                          |

## 8. Testes

- **Que falham no código atual e passam depois**: os listados em cada subitem do §5. Regra do projeto: cada um é escrito antes da correção e visto falhando.
- **Regressões que precisam continuar verdes**: `auto-reply.test.ts`, `output-guard.test.ts`, `agent-loop.test.ts`, `agent-loop.writes.test.ts`, `tools/*.test.ts` (em especial `wrap`, `injection`, `custom-tools`, `handlers`, `writes`), `ingest/indexer.test.ts`, `defaults.test.ts`, `generate*.test.ts`, `knowledge.test.ts`, `config*.test.ts`, `usage*.test.ts`, `providers/*.test.ts`, `tuning/*.test.ts` e os testes de rota de `src/app/api/ai/**` e das duas rotas de webhook.
- **Fixtures**: nenhuma resposta de provedor nova; os testes de corpo (§5.13) usam `Response` montada no teste, não payload inventado de provedor.
- **Manual**: §5.15 (aba Ajuste); F2 — uma mensagem real num número com a IA ligada, conferindo resposta e, forçando erro de envio (instância QR desconectada no meio), a conversa pausada com a nota.

## 9. Rollout e reversão

- **Ordem de deploy**: só código, fase por fase, na ordem do §7. Não há migração, então a regra "código antes da migração" é cumprida por construção; dev e produção usam o mesmo banco e nada nele muda.
- **Antes da F2**: o mantenedor roda a consulta do §5.4 no `vn` (só leitura) e decide a P-2.
- **Depois de cada fase**: 48 h de log de produção, procurando as linhas novas (`automations gate query failed`, `send failed, handing off`, `handoff pause not recorded`, `slow turn`, `document changed during indexing, requeued`, `chunk count failed`) e a contagem de `reply held`.
- **Reversão**: `git revert` do commit da fase e novo deploy. Nenhuma fase deixa estado no banco que dependa do código novo (documento devolvido a `pending` é indexado pelo código antigo também).
- **Interruptor**: nenhum novo (D-19).

### 9.1 Documentação (F5)

- **Contexto**: [`ia-agentes.md`](./context/ia-agentes.md) (regra 2 com o escopo por canal e a falha fechada; regra 4 com o neutralizador único; seção F8 com a tabela de formatos da guarda; indexação com a guarda de texto; `maxDuration` 120), [`.claude/rules/ia-agentes.md`](../.claude/rules/ia-agentes.md) (linha 11: "nenhuma automação ativa de mensagem/palavra-chave **sem canal ou deste canal**; consulta que falha = não responde"; linha 30: o neutralizador vale também para resultado de ferramenta) e [`status.md`](./context/status.md) (linha "Última SPEC/PRD numerada", pelo mantenedor).
- **Derivada (blocos literais, a cada fase)**: `docs/references/agentes-ia/scripts/regenerar-anexos.mjs` (novo, **criado na F1**, que é a primeira fase a precisar dele; Node, sem dependência, reaproveita `comum.mjs`; fica na pasta do conjunto, versionada, e não em `scripts/` da raiz, que está no `.gitignore`) lê cada cabeçalho `### A.x.y` / `### B.x.y` com o caminho entre crases, substitui o bloco cercado seguinte pelo conteúdo atual do arquivo e atualiza o "(N linhas)"; sai com código 1 se algum caminho não existir; `--check` só compara e lista os blocos diferentes. Rodar, depois `npx prettier --write` nos anexos e `--check` de novo; rodar o script com `--check` e esperar zero diferenças.
- **Referência e guia**: apêndice F de [`agentes-ia-referencia.md`](./references/agentes-ia/agentes-ia-referencia.md) ganha a coluna "Situação" (corrigido no original / refutado / resíduo), sem citar esta SPEC e o item novo do log com telefone; as fichas e linhas que citam "apêndice F, item N" (`grep -n "apêndice F" docs/references/agentes-ia/*.md`) são reescritas; o cabeçalho dos anexos troca o aviso de defeitos pelo commit da correção; o guia ([`agentes-ia-guia-de-reproducao.md`](./references/agentes-ia/agentes-ia-guia-de-reproducao.md)) atualiza as seções que descrevem os módulos tocados (procurar pelos nomes de função do §5).
- **A cada fase** (critério de aceite, além dos testes do §8): rodar `regenerar-anexos.mjs`, `npx prettier --write` nos anexos e `node docs/references/agentes-ia/scripts/verificar-tudo.mjs`. As citações `arquivo:linha` que a fase deslocou são corrigidas na mesma fase (o `verificar-citacoes.mjs` acusa). O conjunto nunca fica desatualizado em relação ao código em produção: o commit da fase leva o código e os blocos regenerados.
- **Texto do conjunto (F5)**: o apêndice F da referência, incluindo a tabela F.1 "Prioridade para quem porta", precisa ficar **autossuficiente**: quem recebe o conjunto não tem esta SPEC. Cada item passa a dizer o que foi corrigido no original e **como** (a expressão, o fluxo, o teste), sem remeter à SPEC 092 nem a números de decisão. Se o F.1 ainda divergir das decisões D-1, D-2 e D-3 (sentinela, guarda de links, filtro de conta) quando a F1 começar, a F1 o alinha antes de codificar. O README e os cabeçalhos trocam o commit verificado e o aviso "`src/` inalterado" pelo commit da correção.
- **Scripts do conjunto**: `testar-sentinela.mjs` procura a troca do sentinela em `wrap.ts` e `defaults.ts`; depois da D-1 ela mora em `untrusted.ts` e o script falha com "troca do sentinela não encontrada". A F1 o adapta (ou o aposenta, com o item 3 marcado como corrigido), e `verificar-tudo.mjs` deve terminar verde.
- **Provas às cegas refeitas (F5)**: as subseções 15.8 (`wrapToolResult`) e 17.6 (guarda de links) mudam de comportamento (§5.1, §5.2), e a evidência do apêndice E.2 é anterior. Repetir a reconstrução às cegas dessas duas subseções pelo protocolo do README do conjunto (`extrair-secao.mjs`, agente novo, teste original sem alteração, primeira execução registrada) e acrescentar uma linha ao E.2. Recomendado: provar também a 10.1 (`neutralizeUntrusted`), que ganha um contrato novo (devolve o original quando limpo).
- **Conferências**: blocos idênticos (script com `--check`), links relativos resolvem (`grep -o '](\./[^)]*)'` e teste de existência), cada `arquivo:linha` citado no apêndice F e na referência confere com o código novo.
- **API pública**: não muda; `docs/public-api.md` e os dois `openapi*.json` ficam como estão.

## 10. Validação local obrigatória

Antes de cada push, na ordem do [`AGENTS.md`](../AGENTS.md):

```bash
npm run typecheck && npm run i18n:check && npm run lint && npm run test && npm run format:check && npm run build
```

O `format:check` continua acusando só o baseline aceito de [`status.md`](./context/status.md) (51 arquivos em `docs/` e `docker/runtime-env.mjs`); nenhum arquivo tocado por esta SPEC pode entrar nele.

## 11. Pendências e perguntas ao mantenedor

| #   | Pergunta                                                                                                           | Recomendação                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-1 | Um commit por fase ou um só no final (a SPEC 089 usou um só)?                                                      | **Um por fase.** Não há migração, cada fase vai a produção sozinha e a reversão por `git revert` fica do tamanho da fase. A F5 (documentação) num commit próprio no fim; os blocos literais regenerados vão no commit de cada fase (§9.1)                 |
| P-2 | Aceitar que a IA passe a responder em números onde hoje cala por causa de automação restrita a outro número (D-5)? | **Sim**, depois de rodar a consulta do §5.4. Se der mais que zero, avisar essas contas antes do deploy da F2                                                                                                                                              |
| P-3 | Tratar e-mail na resposta como link (retido se o domínio não estiver no prompt)?                                   | **Não agora.** Exfiltrar por e-mail exige o cliente enviar a mensagem; o custo seria reter respostas legítimas com o e-mail do próprio cliente. Reavaliar se aparecer caso real                                                                           |
| P-4 | Baixar o prazo do laço se o projeto um dia rodar em plataforma que corta a 60 s?                                   | **Não nesta SPEC.** Produção é standalone; o teste do §5.8 acusa se alguém baixar o `maxDuration` sem ajustar o laço                                                                                                                                      |
| P-5 | Depois de aplicar a 110, rodar o `verify-106` corrigido e o `verify-110`                                           | Rodar os dois no `vn` na mesma janela; esperado 0 falhas                                                                                                                                                                                                  |
| P-6 | Barrar o domínio seguido de `@` na guarda de links, para `ana.silva@loja.com.br` deixar de ser falso positivo?     | **Não agora.** O falso positivo só custa um handoff, e `(?!@)` afrouxa a guarda para `evil.com@x.io/p?e=…`, formato cuja clicabilidade no WhatsApp ninguém verificou. Reavaliar se o log de `reply held` mostrar e-mails legítimos retidos com frequência |

### 11.1 Como as pendências foram resolvidas (2026-12-22)

| #   | Resolução                                                                                                                                                                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-1 | **Assumida a recomendação**: um commit por fase (`b1e63cc`, `ba06a96`, `692797a`, `05139cf`) e a F5 num commit próprio de documentação. Nenhuma migração                                                                                                                                                  |
| P-2 | **Assumida**: a consulta do §5.4 deu **0 contas** afetadas (rodada pelo mantenedor antes do deploy da F2); nenhum aviso foi necessário. Linha de base de `reply held` = 0                                                                                                                                 |
| P-3 | **Assumida (não)**: e-mail na resposta continua sem ser tratado como link                                                                                                                                                                                                                                 |
| P-4 | **Assumida (não)**: o prazo do laço segue em 60 s; o teste de folga dos webhooks (`maxDuration × 1000 − deadlineMs ≥ 30.000`) protege                                                                                                                                                                     |
| P-5 | **Pendente do mantenedor**: rodar `verify-106` (corrigido na F4) e `verify-110` no `vn` na mesma janela; esperado 0 falhas                                                                                                                                                                                |
| P-6 | **Assumida (não)**: `(?!@)` não foi aplicado. O resíduo irmão `ftp://usuário@host/x`, registrado na F5, foi corrigido depois (§5.2) por ter esquema; `a@evil.example/?e=123` (sem esquema) **fica fora**, decisão e medição no §5.2. Reavaliar se o log de `reply held` ou um caso real mostrar o formato |

**Pendente do mantenedor depois da F5** (operação, não código): (1) teste manual do §5.15 (aba Ajuste, polling de 12 s) e o da F2 (envio com erro, conversa pausada com a nota); (2) `verify-106` e `verify-110` no `vn` (P-5); (3) 48 h de log de produção depois do deploy da F1 e da F2, contando `reply held` e procurando as linhas do §9; (4) `git push` dos commits (manual, regra do `AGENTS.md`).

**Achados da F5, sem mudança em `src/`**: a expressão única do sentinela era quadrática (§5.1: corrigida na própria SPEC e nos testes do conjunto, o código entregue já usava a varredura linear); o resíduo da guarda de links com arroba ASCII (§5.2, §6); o `??` no lugar de `||` em três códigos de log de `auto-reply.ts` (§6). **Os dois últimos foram corrigidos em sessão própria, num commit à parte** (2026-12-22): testes escritos antes e vistos falhar, correção, documentação e anexos regenerados; a P-6 não mudou.

## 12. Fontes

- [`docs/references/agentes-ia/agentes-ia-referencia.md`](./references/agentes-ia/agentes-ia-referencia.md), apêndice F (os 20 itens) e apêndice E (registro de verificação).
- [`docs/references/agentes-ia/agentes-ia-guia-de-reproducao.md`](./references/agentes-ia/agentes-ia-guia-de-reproducao.md), [`agentes-ia-anexo-a-sql.md`](./references/agentes-ia/agentes-ia-anexo-a-sql.md), [`agentes-ia-anexo-b-codigo.md`](./references/agentes-ia/agentes-ia-anexo-b-codigo.md).
- [SPEC 089](./spec-089-agentes-de-ia-openrouter-rag-ferramentas.md) (D-16, D-17, §5.6, P-6, P-14, P-15), [`ia-agentes.md`](./context/ia-agentes.md), [`status.md`](./context/status.md), [`catalogo-specs.md`](./context/catalogo-specs.md), [`comandos-desenvolvimento.md`](./comandos-desenvolvimento.md).
- Código conferido em 2026-11-30: `src/lib/ai/{auto-reply,context,defaults,generate,output-guard,handoff,usage,sources,config,embeddings,knowledge,agent-loop,compose,plan-gate}.ts`, `src/lib/ai/tools/{wrap,types,custom-tools}.ts`, `src/lib/ai/ingest/indexer.ts`, `src/lib/ai/providers/{openai,anthropic,openrouter,shared}.ts`, `src/lib/ai/tuning/examples.ts`, `src/app/api/ai/{draft,playground,eval/runs,eval/runs/[id],tools/test,knowledge/[id],knowledge/reindex}/route.ts`, `src/components/agents/ai-tuning-eval.tsx`, `src/lib/channels/{ingest,send}.ts`, `src/lib/flows/meta-send.ts`, `src/lib/automations/engine.ts`, `src/lib/rate-limit.ts`, as duas rotas de webhook, `Dockerfile`, migrações `017`, `105`, `110`, `scripts/verify-106-ai-tool-calls.sql`.
- Next.js: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/02-route-segment-config/maxDuration.md` e `.../04-functions/after.md`.
- Reproduções (rascunho da sessão, fora do repositório): itens 1, 2 e 3 e as propostas do §5.1 e §5.2.
