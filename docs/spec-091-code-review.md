# SPEC 091 — revisão de código de `5a8c5cb..09edad8` (F4b + F4B-1)

- **Escopo:** `git diff 5a8c5cb..09edad8`, os commits `0e35ead` (F4b: API v1 e MCP do assistente, F6 docs/base, correções S-1 a S-7 e X-1, migrações 118 e 119) e `09edad8` (F4B-1, `__proto__` no PATCH). São 97 arquivos, +8.965/−283.
- **Natureza:** revisão de código (correção, regressão, efeitos colaterais), somente leitura. O skill `code-review` rodou em nível `high`, sem `--fix` e sem `--comment`. Nada foi editado e nada foi escrito no banco.
- **Revisor:** sessão independente da que escreveu os commits (Claude Opus 5.5), em 2026-12-11.
- **Base do que rodou:** entre `09edad8` e `HEAD` (`616d090`), `src/`, `mcp-server/` e `messages/` são idênticos. Só mudaram `supabase/setup/*.sql`. Os comandos rodados no working tree valem, portanto, para o intervalo revisado.

## Resultado em uma linha

Nenhum bloqueante. Há 1 achado médio, de dado (a purga apaga escalada aberta com ~90 dias, não 180), 4 baixos e 2 nits. O ponto mais sensível, `generate.ts` (compartilhado com o agente das contas), está provado sem regressão.

| Severidade | Qtde | Ids                    |
| ---------- | ---- | ---------------------- |
| Bloqueante | 0    | —                      |
| Alto       | 0    | —                      |
| Médio      | 1    | CR-1                   |
| Baixo      | 4    | CR-2, CR-3, CR-4, CR-5 |
| Nit        | 2    | CR-6, CR-7             |

## Comandos rodados

| Comando                                                                                                                                                                | Resultado                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `npm run typecheck`                                                                                                                                                    | ok (exit 0)                                  |
| `npm run i18n:check`                                                                                                                                                   | ok: 5.293 chaves, en ↔ pt-BR em paridade     |
| `npx vitest run src/lib/ai src/lib/platform src/lib/auth src/lib/notifications src/lib/mailer src/app/api/assistant src/app/api/platform src/app/api/automations/cron` | 132 arquivos, **2.022 testes, todos passam** |
| `npm --prefix mcp-server test`                                                                                                                                         | 13 arquivos, **414 testes, todos passam**    |
| `npx eslint --no-warn-ignored --ignore-pattern ".claude/**" <arquivos .ts/.tsx do diff fora de mcp-server/>`                                                           | sem erro nem aviso                           |

---

## Achados

### CR-1 — Médio — Escalada aberta é apagada com ~90 dias, não 180 (a regra "sem fio" engole a dos 180)

- **Onde:** `supabase/migrations/118_platform_assistant_hardening.sql:103` (purga de fios) e `:123` (regra "sem fio"). A promessa aparece em `messages/en.json:5148` e `pt-BR.json:5148` (`Platform.assistant.escalations.hint`), em `docs/platform-api.md:173`, em `limits.ts` (`ASSISTANT_OPEN_ESCALATION_MAX_DAYS = 180`) e no cabeçalho da 118.
- **O problema:** `purge_platform_assistant` primeiro apaga os fios sem mensagem há 90 dias. Como `platform_assistant_escalations.thread_id` é `ON DELETE SET NULL` (117:94), a escalada desse fio fica com `thread_id IS NULL`. Na **mesma** chamada, a regra (3) apaga toda escalada sem fio criada há mais de 90 dias, "aberta ou não". O próprio comentário da 118 diz que a ordem é de propósito: "para que um fio que acabou de sair já deixe a escalada dele com thread_id NULL".
- **Cenário concreto:** no dia T, o usuário pergunta, o assistente não sabe responder e escala. O fio fica com `last_message_at ≈ T` e a escalada com `created_at ≈ T`. O usuário não volta e o suporte não clica em "Resolver". No primeiro cron depois de T+90d, o fio sai pela regra dos 90 dias, a escalada vira órfã e sai em seguida pela regra (3). A escalada **aberta** viveu 90 dias, não os 180 prometidos na UI e na documentação.
- **Na prática:** a regra dos 180 dias só vale quando o usuário continua escrevendo no fio escalado. A mesma causa afeta a escalada resolvida: se ela foi resolvida no dia 85 e o fio sai no dia 90, ela também sai no dia 90, e não em resolvida+90.
- **Efeito:** um pedido de suporte não atendido some sem aviso na metade do prazo documentado, junto com a conversa. O `vn` não tem backup (memória de incidentes).
- **Correção mínima (escolher uma):**
  1. Não purgar fio com escalada aberta. Na CTE `victims` dos fios, acrescentar `AND NOT EXISTS (SELECT 1 FROM platform_assistant_escalations e WHERE e.thread_id = t.id AND e.resolved_at IS NULL)`. Assim a escalada aberta segue a regra dos 180 dias e o fio sai na rodada seguinte. Isso pede uma migração 12x e o ajuste do verify-118.
  2. Se 90 dias for o comportamento desejado, corrigir a promessa: `hint` nos dois dicionários, `platform-api.md`, o comentário de `limits.ts` e o cabeçalho da 118.

### CR-2 — Baixo — O teto por conta é conferido antes do turno e sem trava: turnos concorrentes passam do teto

- **Onde:** `118_platform_assistant_hardening.sql:263-268` (`v_account_cap`, `v_account_spent`).
- **Cenário:** uma conta com 3 admins está a 1 token do teto de 15%. Três turnos simultâneos leem o mesmo `v_account_spent < v_account_cap` e todos passam. O gasto do turno só entra em `platform_assistant_usage` depois do provedor. O excesso fica limitado a (turnos em voo) × (custo de um turno). Com S-2 (3 passos e 3 ferramentas), isso fica na casa de dezenas de milhares de tokens.
- **Contexto:** o orçamento global da 115 tem o mesmo comportamento, e o teto é por natureza "suave", porque o custo de um turno não se conhece antes. Não é regressão. Registro para que ninguém leia o teto como rígido.
- **Correção mínima:** nenhuma obrigatória. Se quiser rigidez, serializar por conta com `pg_advisory_xact_lock(hashtext(p_account_id::text))` antes do `SELECT sum(...)`. Isso só serializa a leitura: continua sem prever o custo do turno.

### CR-3 — Baixo (PLAUSÍVEL) — "Resolver" pode fechar um fio que acabou de ser escalado de novo

- **Onde:** `src/lib/platform/assistant/admin/escalations-service.ts:208` (marca `resolved_at`) e `:242` (fecha o fio com `status = 'escalated'`), em duas instruções separadas.
- **Cenário:** o proprietário clica em "Resolver". A primeira instrução grava `resolved_at`. Entre ela e a segunda, o usuário pede suporte de novo no mesmo fio. `escalate_platform_assistant_thread` (117) não vê escalada aberta, cria uma nova e põe o fio em `escalated`. A segunda instrução então acha o fio `escalated` e o fecha. O resultado é uma escalada nova **aberta** num fio `closed`, que o widget esconde (`assistant-panel.tsx:97` escolhe o primeiro fio `!== 'closed'`).
- **Por que PLAUSÍVEL:** a janela é de milissegundos (duas idas ao banco), e não reproduzi.
- **Correção mínima:** fechar o fio só se não houver outra escalada aberta, em RPC ou com um `NOT EXISTS` no `UPDATE`. Outra opção é fazer as duas escritas numa RPC só, com `FOR UPDATE` no fio, como a 117 já faz ao escalar.

### CR-4 — Baixo — Ferramentas de escrita do MCP dependem do escopo de leitura para mostrar o resumo de confirmação

- **Onde:** `mcp-server/src/tools/platform.ts:697` (`update_assistant_prompt` chama `getAssistant`), `:733` (`restore_assistant_prompt_version` chama `listAssistantPromptVersions`), `:871` (`update_assistant_document`) e `:895` (`delete_assistant_document`). As duas últimas chamam `getAssistantDocument`.
- **O problema:** `requirePlatformApiKey` (`src/lib/platform/api-keys.ts:241`) exige o escopo exato, e `platform:assistant:write` **não** implica `:read`. Já o guia (`docs/mcp-platform.md:139`) manda marcar "só o que precisa".
- **Cenário:** uma chave criada só com `platform:assistant:write`, chamada sem `confirm`, faz o MCP pedir um GET de leitura. A API devolve 403 `missing the 'platform:assistant:read' scope`, e o usuário vê um erro em vez do resumo a confirmar. O modelo pode "resolver" isso repetindo a chamada com `confirm: true` sem ter mostrado nada a ninguém. O mesmo padrão já existia nas escritas de conta da F4a, que leem com `platform:read`.
- **Correção mínima:** documentar em `mcp-platform.md` (e na descrição do escopo no console) que a escrita do assistente precisa também de `platform:assistant:read`. A alternativa é fazer a escrita implicar a leitura em `requirePlatformApiKey`.

### CR-5 — Baixo — `PATCH /api/platform/v1/assistant` não é atômico: devolve erro com a configuração já gravada

- **Onde:** `src/lib/platform/assistant/admin/api-v1-service.ts:194` (`applyV1ConfigPatch`).
- **Cenário:** o corpo traz `model` e `system_prompt`. `updateAssistantConfig` grava o modelo, e em seguida `updatePrompt` falha (erro de banco, 500). O cliente (o MCP ou um script) recebe erro e supõe que nada mudou, mas o modelo já foi trocado. A ordem é documentada no comentário ("a configuração vai primeiro"), e o prompt é validado antes por `parsePromptInput`. Por isso só falha de banco cai aqui.
- **Correção mínima:** na falha do prompt depois da configuração gravada, devolver um erro que diga isso (por exemplo `extra: { config_applied: true }`). Outra opção é documentar em `platform-api.md` que o PATCH misto pode aplicar só a configuração.

### CR-6 — Nit — Card de escaladas mostra a lista do filtro anterior quando a troca de filtro falha

- **Onde:** `src/components/platform/assistant/escalations-card.tsx:66`.
- **Cenário:** com o filtro "Abertas" carregado, o proprietário clica em "Resolvidas" e o GET falha (500 ou rede). O código mostra o toast e sai **sem** limpar `items` nem `hasMore`. O botão "Resolvidas" fica ativo, mas a lista exibida ainda é a das abertas, com botões "Resolver".
- **Correção mínima:** no `if (!res.ok)` com `offset === 0`, rodar `setItems([])` e `setHasMore(false)`.

### CR-7 — Nit (teste) — Duas barreiras sem teste que as isole

- O guard de `__proto__` em `api-v1-service.ts` (F4B-1) e o `Object.fromEntries` são defesas redundantes. O teste novo falha no código antigo, mas **continua passando se só o guard for removido**, porque o `fromEntries` cria `__proto__` como chave própria e `parseAssistantConfigPatch` a recusa. O terceiro corpo do teste (`{"__proto__":{"model":"m"}}`) passaria até no código antigo ("Nothing to update"). Isso não é defeito, só cobertura: as defesas estão certas.
- O teto por conta da 118 (`account_budget_exhausted`) não tem teste fora do banco. Do lado TS só há `parseClaimRow`, o mapeamento em `turn.test.ts` e o 429 em `routes.test.ts`. A regra SQL (floor, `GREATEST(1, …)`, uso sem conta fora do teto) depende só de `scripts/verify-118-*.sql`, rodado manualmente no `vn`.
- **Correção mínima:** opcional. Um caso que chame `parseAssistantConfigPatch` direto com um objeto de protótipo trocado, e manter o verify-118 no roteiro de regressão.

---

## Revisado e sem problema (com evidência)

### (1) `src/lib/ai/generate.ts` — compartilhado com o agente das contas: **sem regressão**

- **Antes (`5a8c5cb`):** `limits: { ...DEFAULT_AGENT_LIMITS, callTimeoutMs: timeoutMs }`.
- **Depois:** `limits: agentLimitsFor(timeoutMs, args.limits)`. Sem `overrides`, `agentLimitsFor` devolve exatamente `{ ...DEFAULT_AGENT_LIMITS, callTimeoutMs: timeoutMs }` (`if (!overrides) return limits;`). As mesmas chaves e os mesmos valores dão `maxSteps` 4, `maxCallsPerStep` 8 e `maxCallsPerTurn` ausente (o laço usa `MAX_CALLS_PER_TURN = 8`). Custo e passos ficam idênticos.
- `agent-loop.ts` não mudou no intervalo (`git diff --stat` vazio).
- Um override só **abaixa** (`value >= 1 && value < ceiling && Number.isInteger`). O prazo e os timeouts continuam globais.
- **Chamadores de `generateReply`:** `src/app/api/ai/draft/route.ts:126`, `src/app/api/ai/playground/route.ts:107`, `src/lib/ai/agent-service.ts:660`, `src/lib/ai/auto-reply.ts:232` e `src/lib/ai/tuning/eval.ts:606` passam os mesmos 6 campos (`config`, `systemPrompt`, `messages`, `tools`, `toolContext`, `fallbackSystemPrompt`). **Nenhum passa `limits`.** Só `src/lib/platform/assistant/turn.ts` passa (`{ maxSteps: 3, maxCallsPerTurn: 3 }`). `config-service.ts:543` (teste do provedor) não passa e nem usa ferramentas.
- `generate.limits.test.ts` usa `toStrictEqual` contra o objeto de sempre, com e sem `{}`. Removida a barreira, o teste falha.

### (2) Turno do assistente: quota, devolução, `account_budget_exhausted`, passos

- **Devolução de vaga:** `release` é idempotente (`released`). Ela roda na exceção geral depois do claim (`runPlatformTurn`), na falha ao carregar a configuração, na configuração ausente, na falha do provedor (registrando o uso parcial via `partialOf`) e na falha do `record`. Depois do `record` com sucesso, nada devolve a vaga (comentário explícito). A escalada com erro é capturada (`.catch`) e não desfaz o turno.
- **Corrida claim × record:** o claim incrementa o contador mensal de forma atômica (`UPDATE … WHERE value < v_limit`). O `record` grava o turno numa RPC. Se o `record` falhar, a vaga volta e o uso é registrado, para o orçamento não ficar cego. Entre os dois passos não há estado que outra requisição possa corromper, salvo o teto suave do CR-2.
- **`account_budget_exhausted` ponta a ponta:** a 118 devolve o código, que está em `DB_CLAIM_OUTCOMES` (senão `parseClaimRow` o leria como `error`). O código também está em `LIMITED`/`isLimited` (`turn.ts`). A rota `POST /api/assistant/messages` responde 429 com `code` (caso `limited`), e o teste de rota cobre isso. No front, o código está em `KNOWN_CODES` do hook e vira `toast.error(t('errors.account_budget_exhausted'))`, com a chave presente em `en.json` e `pt-BR.json` (6378). O 429 devolve `used: 0` e `limit` igual à quota mensal, sem tokens, como decidido.
- **`floor` do teto:** `daily_token_budget` é `NOT NULL CHECK (> 0)` (115:128), então o teto nunca é NULL. Com orçamento menor que 7, `floor` dá 0 e `GREATEST(1, …)` evita travar a conta antes do global.
- **`maxSteps` e escalada por `step_limit`:** com 3 passos, o modelo que ainda pede ferramenta no 3º passo recebe `finish('', step, 'step_limit')` (`agent-loop.ts`). `isNotCovered` trata `step_limit` como não coberto, e o usuário recebe `notCoveredText` e uma escalada. A escalada é deduplicada por fio na 117 (devolve a aberta, sem e-mail novo). `maxCallsPerStep` continua 8, mas `maxCallsPerTurn = 3` limita antes.
- `thread-store.ts`: `HISTORY_MESSAGES` passou de 12 para 8 (via `limits.ts`), sem outro efeito.
- `compose.ts`: só a linha nova do scaffold (não revelar instruções). O teste foi atualizado.

### (3) Escaladas (service, rotas, UI)

- **`resolveEscalation`:** `UPDATE … WHERE resolved_at IS NULL` faz a operação idempotente (segundo clique ou outra chave dá `changed: false`, sem auditoria nova). Inexistente ou id inválido dá 404. A falha ao fechar o fio não desfaz a resolução (testado). A auditoria leva só `escalationId`, `threadId` e `threadClosed`, sem resumo.
- **Rotas:** o console usa `withAssistantAdmin` (com `rateLimit` no PATCH). A v1 usa `platformRoute` com `platform:assistant:read` no GET e `:write` no PATCH, mais `uuidOr404` e `enforceAdminBucket`. As exceções lançadas, inclusive o 429, viram envelope por `toApiErrorResponse`.
- **Lista:** `.range(offset, offset + limit)` traz uma linha a mais e calcula `hasMore` certo. A query string inválida dá 400, não um padrão silencioso.
- **UI:** `requestSeq` descarta respostas velhas. Resolver no filtro "Abertas" tira o item da lista, o que mantém o `offset` coerente com o servidor. "Carregar mais" deduplica por id. O resumo é renderizado como nó de texto, nunca HTML. Há estados de vazio (`empty`) e de carregamento. Todas as strings estão em `Platform.assistant.escalations.*`, presentes e usadas nos dois dicionários. O ICU está certo (`{date}`).

### (4) S-3 — e-mail confirmado

- `getCurrentAccount` usa `supabase.auth.getUser()` (o usuário completo, com `email_confirmed_at`), e `verifiedEmailOf` só devolve e-mail com confirmação.
- `session.ts` não lê mais `profiles.email`.
- Em `escalate.ts`, o e-mail do titular vem de `auth.admin.getUserById` (service role) e nunca lança.
- `render.ts` mostra sempre o `user_id` ao lado do e-mail, ou "(e-mail não confirmado)" quando não há.
- O teste semeia um `profiles.email` forjado e confirma que ele não aparece.

### (5) Retenção da outbox e fase 11 do cron

- A fase 11 é a **última** dentro do `after()` sequencial e nunca lança: `try/catch` total, o erro vira log e um código ausente (`42883`/`PGRST202`) é silenciado. Assim, ela não derruba as outras fases.
- O throttle é de 1×/hora por processo (testado: 30 min não roda, 61 min roda, `force` roda).
- A RPC `purge_system_notifications(p_keep_days)` existe na 070, com `REVOKE` de `PUBLIC`, `anon` e `authenticated`. Ela só apaga linhas sem canal `pending`.
- Observação de desenho, não defeito: `lastRunAt` é gravado antes da RPC, e uma falha transitória espera 1 h.

### (6) Migrações

- **118, privilégios:** as duas funções mantêm assinatura, `SECURITY DEFINER`, `search_path` fixo, dono `postgres`, `REVOKE` nominal de `PUBLIC`, `anon` e `authenticated`, e `GRANT` só para `service_role`. As asserções finais falham alto.
- **118, purga com `p_content_days` pequeno:** `v_days` é limitado a 30..3650, e `v_open_days = GREATEST(180, v_days)`. Nada abaixo de 30 dias. Teto por chamada de 1..5000. O defeito real da purga é o CR-1.
- **118, `platform_audit_log`:** `REVOKE ALL` de `PUBLIC`, `anon` e `authenticated`, com `SELECT, INSERT` para `service_role`. A asserção confere privilégios e a RLS.
- **119, trigger:** `INVOKER` (asserção impede `DEFINER`), e só contém `current_user IN ('authenticated','anon')`.
- **119, quem escreve em `accounts`:** os escritores legítimos passam. `transfer_account_ownership` (018) é `SECURITY DEFINER` com dono `postgres`, e o `service_role` também passa. As ações referenciais de FK rodam como dono da tabela.
- **119, o que o app grava pela sessão:** só `name` (`src/app/api/account/route.ts:85`) e `default_currency` (`src/components/settings/deals-settings.tsx:58`), nenhum protegido. Não há `INSERT … ON CONFLICT DO UPDATE` em `accounts` pela sessão, e o trigger é `BEFORE UPDATE`, então também pegaria um upsert.
- **119, `UPDATE` em lote:** o trigger é `FOR EACH ROW` e aborta a instrução inteira.
- **119, `EXECUTE` revogado da função de trigger:** não afeta o disparo (o privilégio é conferido no `CREATE TRIGGER`, não ao disparar).

### (7) MCP

- **https obrigatório:** `ZAPCRM_PLATFORM_KEY` com `http://` só é aceito para `localhost`, `127.0.0.1` e `[::1]`. `URL.hostname` devolve `[::1]` com colchetes. O teste usa `/i` e falha fechado em qualquer outro host.
- **Allowlist de DELETE:** `ALLOWED_DELETE_TOOL_NAMES` tem um nome só. `platformTool` recusa qualquer outro nome com verbo de exclusão e obriga a ferramenta permitida a ser `write` com `gate: 'confirm'`. É o único `DELETE` de `PlatformClient`.
- **Formato das respostas:** os formatos que as ferramentas leem batem com o que as rotas devolvem: `data.state.systemPrompt`, `data.versions[].system_prompt` e o documento plano com `title`/`status`.
- **Descrições:** batem com o que as ferramentas fazem. "Nunca a chave" vale: `parseV1ConfigPatch` recusa campos com cara de credencial e `provider`/`embeddings_provider`, e `toV1State` é uma lista explícita, só com `hasKey`.

### (8) i18n

- Paridade ok.
- As chaves novas são todas usadas: `prompt.publicWarning` em `prompt-tab.tsx:145`, `apiKeys.scopeDescriptions.assistantRead/assistantWrite` em `platform-api-keys-card.tsx`, `escalations.*` no card e `Assistant.errors.account_budget_exhausted` no painel.
- Nenhuma chave duplicada no diff.
- As mensagens de `/api/**` estão em inglês.

### (9) Amostra de testes ("se eu removo a barreira, o teste falha?")

| Teste                                                       | Barreira removida                               | Falha?                                                           |
| ----------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `generate.limits.test.ts` "sem `limits`… limites de sempre" | `agentLimitsFor` aplicar override sem pedido    | Sim (`toStrictEqual`)                                            |
| `turn.test.ts` "turno feliz"                                | tirar `limits` da chamada em `turn.ts`          | Sim (`toEqual({ maxSteps: 3, maxCallsPerTurn: 3 })`)             |
| `retention.test.ts` "uma vez por hora"                      | tirar o throttle                                | Sim (4 chamadas ≠ 3)                                             |
| `escalate.test.ts` "escalada nova… e-mail no evento"        | voltar a ler `profiles.email`                   | Sim (o e-mail forjado apareceria; `authEmail` não seria chamado) |
| `api-v1-service.test.ts` F4B-1                              | só o guard `__proto__` (mantendo `fromEntries`) | **Não** (ver CR-7). Os dois juntos: sim                          |

---

## Não consegui verificar

- **Estado do banco.** O conector `vn` devolveu uma URL `*.supabase.co`, e eu não tinha como confirmar que ela é o `vn` oficial (a memória do projeto registra o `vn` em domínio próprio). Por isso **não rodei nenhum SELECT**. Não confirmei no banco que 118 e 119 estão aplicadas, quem é dono de `transfer_account_ownership`, nem se existe hoje alguma escalada aberta perto dos 90 dias (relevante para o CR-1). O `status.md` diz que as duas estão aplicadas, com verify-118 (30 ok) e verify-119 (13 ok).
- **Comportamento com provedor real.** Não medi quantos turnos reais batem em `step_limit` com 3 passos, nem o custo por turno depois da S-2.
- **Visual.** Não abri o card de escaladas nem o e-mail renderizado no navegador.
- **Outros comandos.** Não rodei `npm run build` nem o lint específico de `mcp-server/` (o eslint rodou só nos arquivos do app). `format:check` não foi rodado no diff.
- **Partes não revisadas linha a linha.** As rotas de conhecimento da v1 (`knowledge/documents/**`, `reindex`, `search`), `threads`, `tools` e `usage` passaram só por amostragem (padrão `platformRoute` → serviço do console). A documentação (`docs/assistente-base/**`, guias) não foi revisada.
