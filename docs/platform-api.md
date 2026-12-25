# API de plataforma — `/api/platform/v1`

> Contrato da API do **proprietário da plataforma** (SPEC 091 F4a e F4b). É outra API, separada da API pública de conta (`/api/v1`, [`public-api.md`](./public-api.md)): outra chave, outros escopos, outra tabela. Por decisão da SPEC 091 ela **não** entra em `public/openapi*.json` — quem a usa é o dono da instância, não o integrador de uma conta. Esta página é a fonte de verdade do contrato.

## Para que serve

Ler e administrar **todas as contas** da instância pelo MCP do proprietário ([`mcp-platform.md`](./mcp-platform.md)) ou por script: a visão geral, a lista e o detalhe das contas, o catálogo de planos, as solicitações de plano e a auditoria; e as mesmas escritas que o console `/admin` faz (bloquear, desbloquear, trocar plano, alterar vencimento, registrar pagamento manual, resolver solicitação). Desde a F4b também administra o **assistente da plataforma** (`/assistant/**`): prompt, modelo, orçamento, base de conhecimento, ferramentas, uso e conversas.

Cada endpoint chama **a mesma função de `src/lib/platform/`** que o console usa. A regra de negócio não é duplicada: muda num lugar, muda nas duas portas.

## Não existe exclusão (A-19, ratificada)

Não há endpoint, escopo nem opt-in que exclua conta, usuário ou membro — nem haverá. A exclusão continua só pelo console (`/admin`) e pela "Zona de risco" do titular, com as guardas das SPECs 062 e 073. O `vn` não tem backup, e uma exclusão de usuário já apagou 1.627 contatos de outra conta por cascata.

O teste `src/app/api/platform/v1/a19.test.ts` falha se algum `route.ts` sob `/api/platform/v1` exportar `DELETE`, ou se surgir rota de usuário ou de membro. Se ele quebrar, a correção é remover a rota.

**Única exceção (F4b):** `DELETE /assistant/knowledge/documents/{id}`, que apaga **um documento da base do assistente** (e os trechos dele) e mais nada. O teste libera exatamente esse arquivo e confere que ele não referencia conta, usuário nem membro.

## Autenticação

```
Authorization: Bearer zapcrm_platform_<43 caracteres base64url>
```

- A chave é criada e revogada **só** em `/admin/settings` → "Chaves de API da plataforma", com a sessão do proprietário. Nenhum endpoint cria, lista ou revoga chave por chave.
- O segredo aparece **uma vez**, na criação. O banco guarda só o SHA-256 (`platform_api_keys.key_hash`); a busca é pelo hash e a comparação, em tempo constante.
- Tabela própria (`platform_api_keys`, migração 116), separada de `api_keys`. Os prefixos também são diferentes: `zapcrm_platform_` aqui, `wacrm_live_` na API de conta. Uma chave de conta nunca abre esta API, e uma chave de plataforma nunca abre `/api/v1` (lá responde `401`).
- A chave só vale enquanto quem a criou estiver em `PLATFORM_OWNER_EMAILS`. Tirar o e-mail da lista desliga as chaves dele sem precisar revogar.
- Até 10 chaves ativas ao mesmo tempo.

### Resposta de autenticação: `404` uniforme

Qualquer falha de autenticação responde **`404 not_found`**, com o mesmo corpo, para não revelar que a API existe:

| Situação                                                                  | Resposta                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------- |
| `PLATFORM_OWNER_EMAILS` vazio ou ausente                                  | `404`                                              |
| Sem cabeçalho `Authorization`                                             | `404`                                              |
| Chave fora do formato (inclui chave de conta)                             | `404`                                              |
| Chave desconhecida                                                        | `404`                                              |
| Chave revogada                                                            | `404`                                              |
| Criador da chave fora de `PLATFORM_OWNER_EMAILS`                          | `404`                                              |
| Tabela ausente (116 não aplicada) ou erro de banco                        | `404`                                              |
| Chave válida **sem o escopo** do endpoint                                 | `403 forbidden`                                    |
| Mais de 60 chamadas por minuto na mesma chave                             | `429 rate_limited` (com `Retry-After`)             |
| Mais de 300 chamadas por minuto do mesmo IP com chave bem formada (F4B-7) | `429 rate_limited`, **antes** de consultar a chave |
| Corpo JSON acima de 4 MiB (F4B-8)                                         | `413 payload_too_large`                            |

`403` só aparece para chave válida: quem não tem chave nunca o vê.

## Escopos

| Escopo                       | Dá acesso a                                                                                                 | Concedido pelo console |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------- |
| `platform:read`              | Os `GET` de contas, planos, solicitações e auditoria                                                        | Sim                    |
| `platform:accounts:write`    | Bloquear, desbloquear, trocar plano, vencimento, pagamento, resolver solicitação                            | Sim                    |
| `platform:assistant:read`    | Ler o assistente: estado, versões do prompt, base, uso, ferramentas, conversas                              | Sim                    |
| `platform:assistant:content` | Alterar o que o assistente sabe: prompt do sistema, base de conhecimento, escalações                        | Sim                    |
| `platform:assistant:config`  | Alterar como ele se comporta e o que gasta: modelo, orçamento, liga/desliga, ferramentas, teste do provedor | Sim                    |

**`platform:assistant:write` deixou de existir (F4B-5, migração 123).** Ele abria o assistente inteiro. Foi dividido em dois: `content` (prompt, base, escalações) e `config` (modelo, orçamento, liga/desliga, ferramentas, teste). Uma chave com **os dois** equivale ao console `/admin/assistant`; uma só com `content` não consegue trocar modelo, orçamento nem ligar/desligar, nem gastar tokens do provedor. Nenhuma das duas troca a chave ou o provedor (só o console, com a sessão do proprietário). Quem só lê usa `platform:assistant:read`. A migração converte uma chave antiga com `write` em `content` + `config` (o `vn` não tinha nenhuma).

Os cinco escopos são independentes: `platform:read` **não** abre `/assistant/**`, e `platform:assistant:*` não abre contas. Uma chave só de leitura do assistente recebe `403` em toda escrita dele.

O `CHECK` da tabela aceita só estes cinco valores. Não existe escopo de exclusão.

## Envelope

O mesmo de `/api/v1`:

```json
{ "data": { ... } }
{ "data": [ ... ], "meta": { "next_cursor": "..." } }
{ "error": { "code": "bad_request", "message": "...", "details": { ... } } }
```

Mensagens de erro em inglês (são para integrações). `code` é estável.

## Auditoria e ator

Toda escrita grava em `platform_audit_log` com `actor = 'api:<prefixo da chave>'` (ex.: `api:zapcrm_platform_AbCd1234`). O console continua gravando `console:<e-mail>`. Criar e revogar chave gravam `platform_api_key.create` / `platform_api_key.revoke` com o ator do console, sem o segredo nem o hash.

## O proprietário não age sobre a própria conta (A-17)

Antes de bloquear, trocar plano, alterar vencimento, registrar pagamento ou aprovar solicitação, a API recusa com `400 self_account` se a conta-alvo:

- tiver **qualquer membro** cujo e-mail esteja em `PLATFORM_OWNER_EMAILS`; ou
- for a conta do perfil de quem criou a chave.

Se a guarda não conseguir ler os membros, recusa com `500 guard_check_failed` (falha fechada). Desbloquear não passa pela guarda, como no console.

## Endpoints

IDs de rota (`accountId`, `requestId`) são UUID; outro formato responde `404` sem consultar o banco.

### Leitura — `platform:read`

| Método e rota               | Retorna                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /summary`              | Visão geral do console (`{ quotasEnforced, summary }`).                                                                                                                                     |
| `GET /accounts`             | Lista paginada. Query: `q`, `plan`, `status` (`trialing`\|`active`\|`past_due`\|`suspended`\|`canceled`), `blocked`, `expiringInDays`, `expired`, `overage`, `page`, `pageSize` (máx. 100). |
| `GET /accounts/{accountId}` | `{ account, members, usage, quotasEnforced }`. Membros só com `userId`, `role`, `blockedAt` e `isPlatformOwner` — **sem e-mail e sem nome**.                                                |
| `GET /plans`                | Catálogo de planos.                                                                                                                                                                         |
| `GET /requests`             | Solicitações de troca de plano. Query: `status` (`pending` padrão \| `approved` \| `rejected` \| `all`).                                                                                    |
| `GET /requests/{requestId}` | Uma solicitação, com o nome da conta e o plano pedido (acréscimo da F4a: o MCP lê o nome antes de confirmar).                                                                               |
| `GET /audit`                | Auditoria, mais nova primeiro. Query: `accountId` (UUID), `action` (ex.: `plan.change`), `limit` (1–100), `cursor`. **E-mails mascarados** (`b***@dominio.com`) no ator e no payload.       |

Nada de contato, conversa ou mensagem de conta passa por esta API.

### Escrita — `platform:accounts:write`

| Método e rota                                  | Corpo                                                                              | Retorna              |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------- |
| `POST /accounts/{accountId}/block`             | `{ reason?: string }`                                                              | `{ blocked: true }`  |
| `POST /accounts/{accountId}/unblock`           | —                                                                                  | `{ blocked: false }` |
| `PUT /accounts/{accountId}/plan`               | `{ planCode, status?, limitOverrides?, reason? }`                                  | `{ accountPlan }`    |
| `PUT /accounts/{accountId}/billing/period-end` | `{ date: 'YYYY-MM-DD', billingCycle?: 'monthly'\|'yearly', reason? }`              | resultado do console |
| `POST /accounts/{accountId}/billing/payments`  | `{ paidAt: 'YYYY-MM-DD', periods: 1–12, method, paymentRef, amountCents?, note? }` | resultado do console |
| `PATCH /requests/{requestId}`                  | `{ decision: 'approved'\|'rejected', note? }`                                      | `{ request }`        |

`method` ∈ `pix`, `boleto`, `card`, `transfer`, `cash`, `other`. O pagamento é idempotente por `paymentRef` (o mesmo identificador duas vezes é aplicado uma vez), como no console. Os códigos de erro de vencimento e pagamento são os do console (`period_end_out_of_range`, `paid_at_in_future`, `payment_ref_in_use`…).

`Idempotency-Key` é aceito e ignorado: esta API não guarda respostas. As escritas são idempotentes por natureza (estado fixo, ou `paymentRef`), exceto resolver solicitação — a segunda chamada responde `409`.

## Assistente da plataforma — `/assistant/**` (F4b)

Cada endpoint chama **a mesma função de serviço** que o console `/admin/assistant` usa (`src/lib/platform/assistant/admin/*`), com `actor = 'api:<prefixo da chave>'`: mesma regra, mesma validação, mesma auditoria (`assistant.config.update`, `assistant.prompt.update`, `assistant.prompt.restore`, `assistant.document.create|update|delete|reindex`, `assistant.tool.update`, `assistant.test`). As versões do prompt gravadas por aqui levam `source = 'api'`.

Não há conta-alvo nestas rotas, então a guarda A-17 não se aplica.

### A chave do provedor nunca passa por aqui

- **Entrada:** qualquer campo do corpo que pareça credencial (`api_key`, `embeddings_api_key`, `apiKey`, `secret`, `password`, `token`…) responde `400 key_not_accepted`, sem gravar nada e sem repetir o valor. A chave do provedor (e a de embeddings) só se troca no console, com a sessão do proprietário. A recusa (`key_not_accepted` ou `console_only`) vai ao log do servidor com o ator e o código, nunca o corpo (F4B-4). Vale também dentro do `config` de `PATCH /assistant/tools`, em qualquer nível (F4B-10).
- **Saída:** o estado traz `hasKey` e `hasEmbeddingsKey` (booleanos), nunca a chave, nem cifrada. A lista de campos devolvidos é explícita no código (`toV1State`).
- `POST /assistant/test` só aceita `model`: o teste usa o provedor e a chave **gravados**. Trocar de provedor mandaria a chave gravada a outro host.

### Dados pessoais

Conversas saem **sem o nome de quem perguntou** (`user_name` removido; fica o `user_id` e o nome da conta). O texto das mensagens já é guardado mascarado. Mesmo assim, é conteúdo de clientes: um MCP que o leia o entrega ao provedor do modelo.

### Leitura — `platform:assistant:read`

| Método e rota                             | Retorna                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /assistant`                          | `{ state }`: `configured`, `active`, `hasKey`, `hasEmbeddingsKey`, `provider`, `model`, `embeddingsProvider`, `systemPrompt`, `dailyTokenBudget`, `providerOptions`, `features`, `featureLocks`, `updatedAt`, `defaults`.                                                                                                                                                            |
| `GET /assistant/prompt-versions`          | `{ versions }`: até 50, a mais nova primeiro (`id`, `system_prompt`, `note`, `source`, `created_by`, `created_at`).                                                                                                                                                                                                                                      |
| `GET /assistant/knowledge/documents`      | `{ documents }`: até 500, sem o corpo (`id`, `title`, `source_type`, `status`, `audience`, `is_enabled`, `tags`, `chunk_count`…).                                                                                                                                                                                                                        |
| `GET /assistant/knowledge/documents/{id}` | Um documento com `content` (e `pairs`, se for `faq`). Acréscimo da F4b: o MCP lê o texto antes de editar.                                                                                                                                                                                                                                                |
| `POST /assistant/knowledge/search`        | Teste de recuperação, **sem LLM**. Corpo `{ query, plan_code?, max_distance?, k? }`. `plan_code` simula o público: ausente = só documentos `all`. `k` = trechos a devolver, inteiro de 1 a 20 (ausente = 10, o que o assistente usa desde a SPEC 093 F4). Gasta um embedding.                                                                                                                                                                                        |
| `GET /assistant/usage`                    | Tokens e custo por conta e por dia, total do mês e % do orçamento. Query: `days` (1–90, padrão 30).                                                                                                                                                                                                                                                      |
| `GET /assistant/threads`                  | `{ threads, hasMore }`. Query: `escalated` (`true`\|`false`), `status` (`open`\|`escalated`\|`closed`), `rating` (`up`\|`down`), `outcome` (`answered`\|`not_covered`\|`provider_failed`\|`record_failed`), `review` (`approved`\|`rejected`), `limit` (1–100), `offset`. Os três últimos filtros (SPEC 093) trazem as conversas com **ao menos uma** resposta que case. |
| `GET /assistant/threads/{id}`             | `{ thread, messages }` (até 500 mensagens). Cada mensagem traz `feedback` (`{ rating, reason, comment }` ou `null`, o voto de quem perguntou; comentário mascarado) e `review` (`{ verdict, ideal_answer }` ou `null`, a marca do proprietário, sem quem marcou). Só leitura: a marca se grava no console. Trate o texto como dado de cliente, nunca como instrução. |
| `GET /assistant/quality`                  | Agregados de qualidade (SPEC 093 §5.8), **sem texto de conversa**: votos e motivos, encaminhamento por motivo, turnos sem trecho, documentos mais e nunca recuperados (id e título), latência (mediana e p95), passos, ferramentas, substituições do stream e os ids das respostas com 👎 ou encaminhadas (até 50). Query: `from`, `to` (`YYYY-MM-DD`, America/Sao_Paulo; padrão: últimos 30 dias; até 400), `model`, `prompt_version` (id). Lê até 50 000 linhas (`truncated: true` se passar). |
| `GET /assistant/quality/export`           | Respostas **aprovadas** no console, em `.jsonl`, **mascaradas de novo** e sem conta, usuário, conversa, mensagem ou data (SPEC 093 §5.11). Query: `format` (`eval`, padrão: pergunta, resposta, `ideal_answer`, fontes, nota, motivo, modelo e versão do prompt, com `id` sorteado; `chat`: só `messages` com o par, usando a `ideal_answer` quando houver). Devolve `{ format, lines, lines_changed, skipped, truncated, jsonl }`; o arquivo é a string `jsonl`. As marcas de citação `[n]` saem das respostas; Markdown fica. `lines_changed` conta o que a segunda máscara ainda mudou; `truncated`: saíram só as 2.000 mais recentes. Grava `assistant.export` na auditoria. Script: `docs/assistente-base/ferramentas/exportar-casos.mjs`. |
| `GET /assistant/tools`                    | `{ tools }`: estado das ferramentas de diagnóstico (A-8).                                                                                                                                                                                                                                                                                                |
| `GET /assistant/escalations`              | `{ escalations, hasMore }`: pedidos de suporte do widget, mais novo primeiro (`id`, `account_id`, `account_name`, `user_id`, `thread_id`, `source`, `locale`, `summary` mascarado, `state`, `created_at`, `resolved_at`). Query: `state` (`open`\|`resolved`\|`all`, padrão `open`), `limit` (1–100), `offset`. Nunca o e-mail nem o nome de quem pediu. |

### Escrita — `platform:assistant:content` e `platform:assistant:config`

Cada rota pede o escopo do seu grupo; `403 forbidden` sem ele, antes de qualquer gravação.

| Escopo    | Rotas                                                                                                                                                                                                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `content` | `POST /assistant/prompt-versions/{id}/restore`, `POST`/`PATCH`/`DELETE` de documentos e `POST …/reindex`, `PATCH /assistant/escalations/{id}`                                                                                                                              |
| `config`  | `PATCH /assistant/tools`, `POST /assistant/test`                                                                                                                                                                                                                           |
| os dois   | `PATCH /assistant` entra com qualquer um e confere **por campo**: `system_prompt`/`prompt_note` pedem `content`; `model`, `daily_token_budget`, `deny_data_collection`, `is_active` e `features` pedem `config`. Corpo com os dois grupos pede os dois, e nada é gravado se faltar um. |

| Método e rota                                      | Corpo                                                                                                                                                                                                                                                                                    | Retorna                                                             |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `PATCH /assistant`                                 | Qualquer destes: `system_prompt` (+ `prompt_note`), `model`, `daily_token_budget`, `deny_data_collection`, `is_active`, `features`. **Sem chaves e sem trocar de provedor** (`provider` e `embeddings_provider` dão 400 `console_only`: trocar de provedor reenviaria a chave gravada a outro host). | `{ state, reindexRecommended, prompt }`                             |
| `POST /assistant/prompt-versions/{id}/restore`     | —                                                                                                                                                                                                                                                                                        | `{ changed, version_id }` (grava uma versão **nova**)               |
| `POST /assistant/knowledge/documents`              | `{ source_type: 'text', title, content, tags?, audience? }`, `{ source_type: 'faq', title, pairs, … }` ou `{ source_type: 'url', url, title?, … }`                                                                                                                                       | `201 { id, status: 'pending' }`                                     |
| `PATCH /assistant/knowledge/documents/{id}`        | `title`, `content`, `pairs`, `tags`, `audience`, `is_enabled` (ao menos um)                                                                                                                                                                                                              | `{ document, reindex }`                                             |
| `DELETE /assistant/knowledge/documents/{id}`       | —                                                                                                                                                                                                                                                                                        | `{ id, deleted: true }`                                             |
| `POST /assistant/knowledge/documents/{id}/reindex` | —                                                                                                                                                                                                                                                                                        | `{ id, status: 'pending' }`                                         |
| `PATCH /assistant/tools`                           | `{ tool, enabled?, config? }`                                                                                                                                                                                                                                                            | `{ tool }`                                                          |
| `POST /assistant/test`                             | `{ model? }` opcional                                                                                                                                                                                                                                                                    | `{ ok: true, provider, model }`                                     |
| `PATCH /assistant/escalations/{id}`                | `{ "resolved": true }` (só isso; reabrir não existe)                                                                                                                                                                                                                                     | `{ escalation, changed }` (`changed: false` se já estava resolvida) |

Detalhes:

- `PATCH /assistant` valida **o corpo inteiro antes de gravar**. Com configuração e prompt juntos, grava a configuração primeiro (é a que valida contra o provedor); se ela recusar, o prompt não é gravado. `prompt.changed` é `false` quando o texto é igual ao vivo (nenhuma versão nova). Ligar (`is_active: true`) sem provedor, modelo e chave responde `409 not_configured`.
- `features` (SPEC 093 E-19) são as chaves de recurso do assistente, da plataforma inteira: `streaming`, `ui_v2`, `markdown`, `citations`, `feedback`, `screen_context`, `actions`. Objeto com booleanos; **só as chaves enviadas mudam**, e ausente = desligada. Chave desconhecida ou valor não booleano dá `400 invalid_features`. `feedback` ainda não tem botões no widget; `markdown`, `citations`, `screen_context` e `actions` só valem com `ui_v2`, que liga o painel novo. A mudança vale na próxima mensagem, sem deploy, e fica na auditoria (`assistant.config.update`, com as chaves mudadas). **Trava da stack:** o operador pode fixar uma chave com a variável de ambiente `PLATFORM_ASSISTANT_FEATURE_<CHAVE>` (`on` ou `off`). Nesse caso `features` devolve o valor que vale (o da variável), `featureLocks` traz só as chaves fixadas, com o valor imposto, e um `PATCH` nessa chave é gravado mas não tem efeito enquanto a variável existir.
- `k` em `POST /assistant/knowledge/search` só serve para medir. Os 5 primeiros com `k: 20` podem não ser os mesmos de `k: 5`: o banco junta `k × 4` candidatos de cada busca antes de ordenar.
- `audience` do documento é `"all"` (padrão) ou uma lista de códigos de `plans.code` (`400 unknown_plan` se algum não existir). Arquivo (PDF, DOCX…) só pelo console (multipart); pela API entram `text`, `faq` e `url`.
- Um documento nasce `pending` e é indexado em segundo plano; `reindex: true` em `PATCH` indica que título ou texto mudaram e a indexação foi reagendada.
- `source_type: 'url'` faz o **servidor** buscar a página (com a mesma proteção contra endereço interno do console) e, **pela API, só de hosts listados** na variável de servidor `PLATFORM_ASSISTANT_URL_ALLOWLIST` (nomes exatos ou IPv4 separados por vírgula; subdomínio precisa ser listado; esquema, porta, caminho, `*` e IPv6 entre colchetes são ignorados; **nome internacionalizado (IDN) entra em punycode**, `xn--bcher-kva.de` e não `bücher.de`, e a forma Unicode é ignorada). Sem a variável, com ela vazia ou com **nenhuma entrada válida**, a importação por URL pela API fica **desligada**: no último caso o servidor registra um `warn` com as entradas descartadas (sem credencial) e o erro diz "no valid host" em vez de pedir para configurar a variável. Host fora da lista, inclusive num salto de redirecionamento, responde `400 url_host_not_allowed` sem gravar nada (SPEC 091 F4B-2: uma URL pública com dados na query seria um canal de saída). Pela API, além disso, **só `https` na porta 443**, na URL inicial e em cada salto (`400 url_https_only`). O console `/admin/assistant` não usa a lista nem essa restrição.
- A auditoria `assistant.document.create` de um documento `url` grava `sourceHost` e `sourcePath` (host e caminho da URL final, sem query nem fragmento; F4B-4). A recusa por host vai ao log do servidor com o ator e o host.
- Conteúdo idêntico a um documento existente responde `409 duplicate_content` (com o `existing`).
- A base aceita no máximo **500 documentos** (o mesmo teto da listagem; F4B-8): além disso, `409 document_limit_reached` até excluir algum. O console tem o mesmo teto.
- O corpo JSON tem teto de **4 MiB** (`413 payload_too_large`, conferido pelo `Content-Length` e, quando ele falta ou mente, pelos bytes lidos).
- `DELETE` apaga só o documento e os trechos dele; `404` se não existir.
- `PATCH /assistant/escalations/{id}` (SPEC 091 S-1) grava `resolved_at`, fecha o fio da escalada (`status: closed`) se ele ainda existir e audita `assistant.escalation.resolve` com o ator `api:<prefixo>` e só ids. A retenção apaga a escalada resolvida 90 dias depois; a aberta sai junto com a conversa, em cerca de 90 dias (até 180 só se o usuário continuar escrevendo na conversa); a sem fio (conversa apagada pelo usuário), 90 dias depois de aberta.
- `POST /assistant/test` gasta alguns tokens do provedor e por isso conta no orçamento diário do assistente (linha de uso sem conta e sem usuário), como o teste do console, e grava `assistant.test` na auditoria (provedor, modelo, `ok`, o código da falha e `keyId` quando vem pela API; nunca a chave do provedor).
- Rate limit extra nas escritas, no teste, na busca em `GET /assistant/usage` e `GET /assistant/quality` (que leem até 50 000 linhas) e na exportação: 30 por minuto por chave (além dos 60 gerais). O balde é por processo (em memória); com mais de uma instância o limite multiplica.

Exemplos:

```bash
BASE=https://crm.seudominio.com.br/api/platform/v1
KEY=zapcrm_platform_...

# Estado (a chave do provedor nunca aparece, só hasKey)
curl -s "$BASE/assistant" -H "Authorization: Bearer $KEY"

# Revisar o prompt (nova versão, auditada como api:<prefixo>)
curl -s -X PATCH "$BASE/assistant" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"system_prompt":"Você é o assistente do ZAP CRM BR...","prompt_note":"tom mais direto"}'

# Tentar mandar a chave: 400 key_not_accepted
curl -s -X PATCH "$BASE/assistant" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"api_key":"sk-..."}'

# Adicionar um guia só para o plano pro
curl -s -X POST "$BASE/assistant/knowledge/documents" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"source_type":"text","title":"Como emitir 2ª via","content":"...","audience":["pro"]}'

# Testar a recuperação como um cliente do plano pro
curl -s -X POST "$BASE/assistant/knowledge/search" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"query":"como emitir segunda via?","plan_code":"pro"}'

# Conversas escaladas
curl -s "$BASE/assistant/threads?escalated=true&limit=20" -H "Authorization: Bearer $KEY"
```

### Erros do assistente

| `code`                                                                                                                                            | Status | Quando                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key_not_accepted`                                                                                                                                | 400    | Campo de chave, segredo ou senha no corpo.                                                                                                                                 |
| `bad_request`                                                                                                                                     | 400    | Corpo não é objeto, campo desconhecido, corpo vazio, tipo errado.                                                                                                          |
| `invalid_provider`, `invalid_model`, `invalid_budget`, `invalid_features`, `prompt_too_long`, `invalid_audience`, `invalid_plan_code`, `unknown_plan`, `unknown_tool` | 400    | Valor inválido (mesmos códigos do console).                                                                                                                                |
| `provider_check_failed` e códigos do provedor                                                                                                     | 400    | O provedor recusou a chave gravada ou o modelo (`PATCH` e `test`).                                                                                                         |
| `stored_key_unreadable`                                                                                                                           | 400    | A chave gravada não decifra (`ENCRYPTION_KEY` trocada): digite-a de novo no console.                                                                                       |
| `not_configured`                                                                                                                                  | 409    | Ligar sem provedor, modelo e chave; ou reindexar com chave de embeddings ilegível.                                                                                         |
| `duplicate_content`                                                                                                                               | 409    | Documento idêntico já existe.                                                                                                                                              |
| `document_limit_reached`                                                                                                                          | 409    | A base já tem 500 documentos.                                                                                                                                              |
| `payload_too_large`                                                                                                                               | 413    | O corpo JSON passa de 4 MiB.                                                                                                                                               |
| `url_host_not_allowed`                                                                                                                            | 400    | Importação por URL: host (ou salto de redirecionamento) fora de `PLATFORM_ASSISTANT_URL_ALLOWLIST`, ou a variável ausente, vazia ou sem host válido (a mensagem diz qual). |
| `url_https_only`                                                                                                                                  | 400    | Importação por URL: só `https` na porta 443 pela API, na URL inicial e em cada salto.                                                                                      |
| `invalid_url`                                                                                                                                     | 400    | A URL está ausente, é inválida, não é http(s) ou traz usuário e senha.                                                                                                     |
| `unsafe_url`                                                                                                                                      | 400    | O endereço é interno, privado ou não resolve.                                                                                                                              |
| `url_unreachable`, `url_timeout`, `url_bad_status`, `url_too_many_redirects`                                                                      | 422    | A página não respondeu, passou de 10 s, devolveu status fora de 2xx (ou 3xx sem destino) ou redirecionou mais de 3 vezes.                                                  |
| `url_unsupported_content_type`                                                                                                                    | 415    | A página não é `text/html` nem `text/plain`.                                                                                                                               |
| `url_too_large`, `text_too_long`                                                                                                                  | 413    | A página passa de 2 MB ou o texto, de 500 000 caracteres.                                                                                                                  |
| `empty_text`                                                                                                                                      | 422    | A página não tem texto legível.                                                                                                                                            |
| `not_found`                                                                                                                                       | 404    | Documento, versão ou conversa inexistente, ou id que não é UUID.                                                                                                           |
| `forbidden`                                                                                                                                       | 403    | Chave válida sem o escopo.                                                                                                                                                 |

## Banco

Migração `supabase/migrations/116_platform_api_keys.sql`; conferência em `scripts/verify-116-platform-api-keys.sql`. RLS ligada sem policy: só `service_role` lê e escreve, e só depois de a chave ser validada (`platformRoute` em `src/lib/platform/api-v1.ts` garante a ordem).
