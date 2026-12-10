# API de plataforma — `/api/platform/v1`

> Contrato da API do **proprietário da plataforma** (SPEC 091 F4a). É outra API, separada da API pública de conta (`/api/v1`, [`public-api.md`](./public-api.md)): outra chave, outros escopos, outra tabela. Por decisão da SPEC 091 ela **não** entra em `public/openapi*.json` — quem a usa é o dono da instância, não o integrador de uma conta. Esta página é a fonte de verdade do contrato.

## Para que serve

Ler e administrar **todas as contas** da instância pelo MCP do proprietário ([`mcp-platform.md`](./mcp-platform.md)) ou por script: a visão geral, a lista e o detalhe das contas, o catálogo de planos, as solicitações de plano e a auditoria; e as mesmas escritas que o console `/admin` faz (bloquear, desbloquear, trocar plano, alterar vencimento, registrar pagamento manual, resolver solicitação).

Cada endpoint chama **a mesma função de `src/lib/platform/`** que o console usa. A regra de negócio não é duplicada: muda num lugar, muda nas duas portas.

## Não existe exclusão (A-19, ratificada)

Não há endpoint, escopo nem opt-in que exclua conta, usuário ou membro — nem haverá. A exclusão continua só pelo console (`/admin`) e pela "Zona de risco" do titular, com as guardas das SPECs 062 e 073. O `vn` não tem backup, e uma exclusão de usuário já apagou 1.627 contatos de outra conta por cascata.

O teste `src/app/api/platform/v1/a19.test.ts` falha se algum `route.ts` sob `/api/platform/v1` exportar `DELETE`, ou se surgir rota de usuário ou de membro. Se ele quebrar, a correção é remover a rota.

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

| Situação                                           | Resposta                               |
| -------------------------------------------------- | -------------------------------------- |
| `PLATFORM_OWNER_EMAILS` vazio ou ausente           | `404`                                  |
| Sem cabeçalho `Authorization`                      | `404`                                  |
| Chave fora do formato (inclui chave de conta)      | `404`                                  |
| Chave desconhecida                                 | `404`                                  |
| Chave revogada                                     | `404`                                  |
| Criador da chave fora de `PLATFORM_OWNER_EMAILS`   | `404`                                  |
| Tabela ausente (116 não aplicada) ou erro de banco | `404`                                  |
| Chave válida **sem o escopo** do endpoint          | `403 forbidden`                        |
| Mais de 60 chamadas por minuto na mesma chave      | `429 rate_limited` (com `Retry-After`) |

`403` só aparece para chave válida: quem não tem chave nunca o vê.

## Escopos

| Escopo                     | Dá acesso a                                                                      | Concedido pelo console |
| -------------------------- | -------------------------------------------------------------------------------- | ---------------------- |
| `platform:read`            | Todos os `GET` abaixo                                                            | Sim                    |
| `platform:accounts:write`  | Bloquear, desbloquear, trocar plano, vencimento, pagamento, resolver solicitação | Sim                    |
| `platform:assistant:read`  | Reservado para a F4b (assistente da plataforma)                                  | Ainda não              |
| `platform:assistant:write` | Reservado para a F4b                                                             | Ainda não              |

O `CHECK` da tabela aceita só estes quatro valores. Não existe escopo de exclusão.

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

## Banco

Migração `supabase/migrations/116_platform_api_keys.sql`; conferência em `scripts/verify-116-platform-api-keys.sql`. RLS ligada sem policy: só `service_role` lê e escreve, e só depois de a chave ser validada (`platformRoute` em `src/lib/platform/api-v1.ts` garante a ordem).
