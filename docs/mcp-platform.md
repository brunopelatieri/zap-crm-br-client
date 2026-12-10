# MCP do proprietário — conjunto `platform`

> SPEC 091 F4a. O mesmo servidor MCP (`zap-crm-br-mcp`, [`mcp-server/`](../mcp-server)) ganha um conjunto de ferramentas separado, `platform`, que fala com a [API de plataforma](./platform-api.md) (`/api/platform/v1`) e administra **todas as contas** da instância. Quem usa é só o proprietário da plataforma.

> **Atenção — o `vn` não tem backup (R-7 da SPEC 091).** Não ligue `ZAPCRM_PLATFORM_ENABLE_WRITES` enquanto não houver backup do banco. Sem essa variável o conjunto só lê.

## O que ele não faz (A-19, ratificada)

Não existe ferramenta que exclua conta, usuário ou membro, com ou sem opt-in. O registro recusa, ao carregar, qualquer ferramenta de plataforma com nome de exclusão, e `mcp-server/src/tools/platform.test.ts` falha se uma aparecer ou se alguma ferramenta enviar `DELETE`. Exclusão continua só pelo console `/admin` e pela "Zona de risco" do titular.

## Variáveis

| Variável                        | Padrão    | Efeito                                                                                                        |
| ------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `ZAPCRM_BASE_URL`               | —         | URL da instância (obrigatória, a mesma do MCP de conta).                                                      |
| `ZAPCRM_PLATFORM_KEY`           | —         | Chave `zapcrm_platform_…` criada em `/admin/settings`. **Só com ela** o conjunto `platform` é registrado.     |
| `ZAPCRM_PLATFORM_ENABLE_WRITES` | desligado | `true` registra as escritas em contas. Independe de `ZAPCRM_ENABLE_WRITES` (o opt-in de conta não liga este). |
| `ZAPCRM_API_KEY`                | —         | Opcional quando há chave de plataforma. Com as duas, o mesmo processo serve os dois conjuntos.                |

- O conjunto `platform` **não** é escolhido por `ZAPCRM_TOOLSETS` nem por `all`: só a chave o liga.
- Não há sinônimo `WACRM_*` para estas variáveis (o upstream não tem o conjunto).
- A própria chave limita o que a API aceita: uma chave só com `platform:read` faz as escritas responderem `403` mesmo com o opt-in ligado. São duas travas, uma no servidor e outra no cliente.

## Ferramentas

Leitura (sempre registradas com a chave):

| Ferramenta            | O que faz                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------ |
| `platform_summary`    | Visão geral: contas por plano e estado, bloqueadas, vencimentos, solicitações pendentes.               |
| `list_accounts`       | Lista contas com filtros (`q`, `plan`, `status`, `blocked`, `expiring_in_days`, `expired`, `overage`). |
| `get_account`         | Uma conta: plano, estado, uso × quota e membros só por id, papel e bloqueio (sem e-mail e sem nome).   |
| `list_plans`          | Catálogo de planos.                                                                                    |
| `list_plan_requests`  | Solicitações de troca de plano (pendentes por padrão).                                                 |
| `list_platform_audit` | Auditoria da plataforma, com e-mails mascarados.                                                       |

Escrita em contas (só com `ZAPCRM_PLATFORM_ENABLE_WRITES=true`):

| Ferramenta               | O que faz                                                                       |
| ------------------------ | ------------------------------------------------------------------------------- |
| `block_account`          | Bloqueia a conta (os membros perdem acesso; mensagens continuam chegando).      |
| `unblock_account`        | Desbloqueia.                                                                    |
| `change_account_plan`    | Troca plano, estado e limites sob medida.                                       |
| `set_account_period_end` | Altera o vencimento (de hoje a 3 anos).                                         |
| `record_manual_payment`  | Registra pagamento manual e avança o vencimento; idempotente por `payment_ref`. |
| `resolve_plan_request`   | Aprova (troca o plano) ou recusa uma solicitação.                               |

### Confirmação (A-16)

Toda escrita exige `confirm: true` **e** `expected_account_name` igual ao nome atual da conta:

1. Sem `confirm`, a ferramenta não muda nada e devolve um resumo do que faria, com o nome da conta, para o modelo mostrar ao usuário.
2. Com `confirm` e nome errado, recusa **sem** repetir o nome certo: o modelo tem de ler a conta com `get_account` (ou a solicitação com `list_plan_requests`).
3. Só com os dois certos a chamada vai para a API.

As ferramentas de escrita também levam `destructiveHint`, então clientes que respeitam anotações pedem aprovação antes.

### Própria conta (A-17)

A API recusa (`self_account`) bloquear, trocar plano, alterar vencimento, registrar pagamento ou aprovar solicitação na conta de qualquer proprietário da plataforma. O MCP repassa o erro.

## Instalação

O pacote `.mcpb` (Claude Desktop, clique duplo) **ainda não** traz os campos da plataforma; configure por JSON. Duas formas:

### Duas entradas (recomendado)

Uma entrada para a sua conta, outra só para a plataforma. Fica claro qual chave cada conversa usa e dá para desligar uma sem mexer na outra.

```json
{
  "mcpServers": {
    "zap-crm-br": {
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.seudominio.com.br",
        "ZAPCRM_API_KEY": "wacrm_live_..."
      }
    },
    "zap-crm-br-plataforma": {
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.seudominio.com.br",
        "ZAPCRM_PLATFORM_KEY": "zapcrm_platform_..."
      }
    }
  }
}
```

Para ligar as escritas na entrada da plataforma, acrescente `"ZAPCRM_PLATFORM_ENABLE_WRITES": "true"` — leia antes o aviso da R-7 no topo.

Até o pacote ser publicado com esta versão, troque `npx -y zap-crm-br-mcp` por `node <caminho do repositório>/mcp-server/dist/index.js` (depois de `npm --prefix mcp-server run build`).

### Uma entrada

Com `ZAPCRM_API_KEY` e `ZAPCRM_PLATFORM_KEY` na mesma entrada, o processo registra os dois conjuntos. Os nomes não colidem (teste em `platform.test.ts`).

## Criar a chave

1. Entre em `/admin/settings` com um e-mail de `PLATFORM_OWNER_EMAILS`.
2. "Chaves de API da plataforma" → **Nova chave**. Dê um nome (ex.: a máquina) e marque `platform:read` e, só se for escrever, `platform:accounts:write`.
3. Copie o segredo na hora: ele não aparece de novo.
4. Revogue pela mesma tela. A chave para de funcionar na próxima chamada.

Ao iniciar, o servidor escreve no stderr quantas ferramentas de plataforma registrou e se as escritas estão ligadas.
