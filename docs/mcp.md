# Servidor MCP

O ZAP CRM BR traz um servidor [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) para operar o CRM a partir de assistentes de IA (Claude Desktop,
Claude Code, Cursor, VS Code com Copilot, app desktop do ChatGPT, Codex,
Grok Build e outros clientes MCP) em linguagem natural:

> "Quantas conversas ainda estão abertas hoje?"
> "Crie um formulário de captação como rascunho e uma automação inativa que reage a ele."
> "Monte um rascunho de disparo para os clientes e me diga a audiência estimada."

O código fica em [`mcp-server/`](../mcp-server) e o pacote se chama
`zap-crm-br-mcp` (comando `zap-crm-br-mcp`, registro MCP
`io.github.brunopelatieri/zap-crm-br-mcp`). É uma camada fina sobre a
[API pública](./public-api.md): autenticação, escopos, quotas, itens de
plano e limites de requisição são aplicados pela sua instância, como em
qualquer chamada à `/api/v1`. O servidor só acrescenta travas próprias
por cima.

Este documento é a visão geral. O tutorial por cliente, a solução de
problemas e o passo a passo de publicação estão no
[README do servidor](../mcp-server/README.md).

## Créditos

> Derivado do servidor MCP `wacrm-mcp` do projeto original
> [wacrm](https://github.com/ArnasDon/wacrm), de
> [ArnasDon](https://github.com/ArnasDon). Todos os créditos pelo core
> original pertencem ao autor original. Os conjuntos de ferramentas, as
> travas por categoria, a confirmação, a idempotência, as ferramentas de
> gestão da SPEC 090 e o pacote próprio são mantidos por
> [Bruno Pelatieri](https://github.com/brunopelatieri) em
> [zap-crm-br](https://github.com/brunopelatieri/zap-crm-br).

## Instalação

Antes de tudo, crie uma chave em **Configurações → API keys** com
**apenas** os escopos de que o assistente precisa (veja a tabela de
ferramentas). Criar e revogar chave é só pelo painel.

> **O pacote ainda não está publicado** no npm nem no registro MCP.
> Até a publicação, `npx -y zap-crm-br-mcp` falha: use a extensão
> `.mcpb` gerada localmente ou o build local.

### Extensão `.mcpb` (Claude Desktop, recomendada)

```bash
cd mcp-server
npm install
npm run pack:mcpb   # gera mcp-server/zap-crm-br-mcp-<versão>.mcpb
```

No Claude Desktop, **Settings → Extensions**, arraste o arquivo para a
janela e preencha a URL da instância e a chave (campo sensível, guardado
fora do JSON). Conjuntos e travas aparecem como opções da extensão.

Só o proprietário da instância: os campos **Chave da plataforma** e
**Permitir escritas da plataforma** ligam o conjunto `platform`
(contas e assistente da plataforma). As escritas ficam desligadas por
padrão, a URL tem de ser `https://` com essa chave e a entrada de
escrita deve ser separada da de leitura. Detalhes e escopos em
[`mcp-platform.md`](./mcp-platform.md#extensão-mcpb-claude-desktop).

### `npx` (depois da publicação)

```jsonc
{
  "mcpServers": {
    "zap-crm-br": {
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
        "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
        "ZAPCRM_TOOLSETS": "core",
      },
    },
  },
}
```

Antes da publicação, troque `npx -y zap-crm-br-mcp` por
`"command": "node"` com o caminho de `mcp-server/dist/index.js` em
`args` (depois de `npm install && npm run build` em `mcp-server/`). O VS
Code usa `servers` no lugar de `mcpServers` e pede `"type": "stdio"`.

### Por cliente

O passo a passo de cada um está no
[tutorial do README do servidor](../mcp-server/README.md#tutorial-detalhado-de-instalação):

- **Claude Code:** `claude mcp add --scope user --env … --transport stdio zap-crm-br -- npx -y zap-crm-br-mcp`
  (no PowerShell, `'--'` entre aspas). O escopo `user` deixa a chave
  fora do repositório.
- **Cursor:** bloco `mcpServers` em `~/.cursor/mcp.json` (todos os
  projetos, recomendado) ou `.cursor/mcp.json` (um projeto); confira em
  **Cursor Settings → MCP** e use o chat em modo Agent.
- **VS Code + Copilot:** **MCP: Add Server → Command (stdio)** na
  Paleta de Comandos, ou `.vscode/mcp.json` / **MCP: Open User
  Configuration**, com `servers` e `"type": "stdio"`; o chat precisa
  estar em modo Agent.
- **ChatGPT desktop e Codex:** **Settings → MCP servers → STDIO** no
  app, ou `[mcp_servers.zap-crm-br]` em `~/.codex/config.toml`
  (compartilhado entre o app, o Codex CLI e a extensão de IDE).
- **Grok Build** (Agents Window): o mesmo bloco `mcpServers` do
  Cursor, em `~/.cursor/mcp.json`, segundo a documentação da xAI.
- **ChatGPT na web e app Grok:** não suportados. Só aceitam servidor
  remoto por URL pública, e este é só local (stdio); o transporte
  remoto com OAuth está adiado (SPEC 090, Q-1). Não exponha o servidor
  por ponte e túnel: quem tivesse a URL usaria a sua chave.

Toda variável `ZAPCRM_*` aceita o nome antigo `WACRM_*` como sinônimo;
se as duas existirem, vale a `ZAPCRM_*`. `ZAPCRM_TIMEOUT_MS` (opcional,
1000 a 600000, padrão 30000) é o tempo limite de cada tentativa; no
`.mcpb` é a opção **Tempo limite por chamada**.

## Conjuntos e travas

Uma ferramenta só é **registrada** (o modelo só a vê) quando o
**conjunto** dela está ligado **e** a **trava** da categoria dela
também. Os escopos da chave continuam valendo no servidor por cima.

**Conjuntos** (`ZAPCRM_TOOLSETS`, separados por vírgula; padrão `core`,
que fica sempre ligado): `core`, `contacts`, `broadcasts`, `forms`,
`automations`, `flows`, `agent` e `all`. Um nome desconhecido impede o
servidor de subir. Os cinco catálogos da conta (templates, etiquetas,
campos, funis e membros) aparecem com qualquer conjunto que não seja o
`core`.

**Travas** (independentes; sem nenhuma, o servidor é só leitura):

| Categoria   | Trava                      | O que libera                                                  |
| ----------- | -------------------------- | ------------------------------------------------------------- |
| `read`      | nenhuma                    | Leitura                                                       |
| `write`     | `ZAPCRM_ENABLE_WRITES`     | Dados: contato, mensagem, etiqueta, link, rascunho de disparo |
| `config`    | `ZAPCRM_ENABLE_CONFIG`     | Configuração: formulário, automação, fluxo, agente de IA      |
| `delete`    | `ZAPCRM_ENABLE_DELETES`    | Exclusões                                                     |
| `broadcast` | `ZAPCRM_ENABLE_BROADCASTS` | Lançar e agendar disparos em massa                            |

Com `all` e as quatro travas, são **80 ferramentas**: `core` 11,
catálogos 5, `contacts` 4, `forms` 16, `flows` 10, `automations` 9,
`agent` 18 e `broadcasts` 7. Ligue só o que o assistente usa: menos
ferramentas, melhor a escolha do modelo.

**Itens de plano.** Formulários exigem `forms_enabled` e o agente,
`ai_enabled` (plano sem o item bloqueia). Fluxos e disparos só bloqueiam
com `flows_enabled` ou `broadcasts_enabled` explicitamente `false`. O
bloqueio volta como `403 feature_not_in_plan`.

## Ferramentas

Confirmação: **—** roda direto; **`confirm`** exige `confirm: true`;
**`confirm` + nome** exige também `expected_name` igual ao nome atual;
**`confirm` se ligado** lê o recurso antes e só exige `confirm: true`
quando ele está em produção (Q-18; `dry_run` nunca exige).

### `core` (sempre ligado)

| Ferramenta           | Categoria   | Escopo                                 | Confirmação |
| -------------------- | ----------- | -------------------------------------- | ----------- |
| `whoami`             | `read`      | qualquer chave válida                  | —           |
| `list_contacts`      | `read`      | `contacts:read`                        | —           |
| `get_contact`        | `read`      | `contacts:read`                        | —           |
| `list_conversations` | `read`      | `conversations:read`                   | —           |
| `get_conversation`   | `read`      | `conversations:read`                   | —           |
| `list_messages`      | `read`      | `messages:read`                        | —           |
| `get_broadcast`      | `read`      | `broadcasts:read` ou `broadcasts:send` | —           |
| `send_message`       | `write`     | `messages:send`                        | —           |
| `create_contact`     | `write`     | `contacts:write`                       | —           |
| `update_contact`     | `write`     | `contacts:write`                       | —           |
| `send_broadcast`     | `broadcast` | `broadcasts:send`                      | `confirm`   |

### Catálogos da conta (qualquer conjunto menos o `core`)

| Ferramenta           | Categoria | Escopo         | Confirmação |
| -------------------- | --------- | -------------- | ----------- |
| `list_templates`     | `read`    | `account:read` | —           |
| `list_tags`          | `read`    | `account:read` | —           |
| `list_custom_fields` | `read`    | `account:read` | —           |
| `list_pipelines`     | `read`    | `account:read` | —           |
| `list_members`       | `read`    | `account:read` | —           |

### `contacts`

| Ferramenta            | Categoria | Escopo            | Confirmação                         |
| --------------------- | --------- | ----------------- | ----------------------------------- |
| `add_contact_tags`    | `write`   | `contacts:write`  | —                                   |
| `remove_contact_tag`  | `write`   | `contacts:write`  | —                                   |
| `set_contact_consent` | `write`   | `contacts:write`  | —                                   |
| `delete_contact`      | `delete`  | `contacts:delete` | `confirm` + nome (nome ou telefone) |

`contacts:write` não exclui: excluir contato tem escopo próprio.

### `forms` (item de plano `forms_enabled`)

| Ferramenta              | Categoria | Escopo         | Confirmação                      |
| ----------------------- | --------- | -------------- | -------------------------------- |
| `list_forms`            | `read`    | `forms:read`   | —                                |
| `get_form`              | `read`    | `forms:read`   | —                                |
| `get_form_schema`       | `read`    | `forms:read`   | —                                |
| `list_form_responses`   | `read`    | `forms:read`   | —                                |
| `get_form_response`     | `read`    | `forms:read`   | —                                |
| `create_form`           | `config`  | `forms:write`  | — (sempre rascunho)              |
| `update_form`           | `config`  | `forms:write`  | `confirm` se publicado           |
| `update_form_fields`    | `config`  | `forms:write`  | `confirm` se publicado           |
| `publish_form`          | `config`  | `forms:write`  | `confirm`                        |
| `unpublish_form`        | `config`  | `forms:write`  | —                                |
| `archive_form`          | `config`  | `forms:write`  | —                                |
| `restore_form`          | `config`  | `forms:write`  | —                                |
| `duplicate_form`        | `config`  | `forms:write`  | —                                |
| `create_form_link`      | `write`   | `forms:write`  | —                                |
| `delete_form`           | `delete`  | `forms:delete` | `confirm` + nome                 |
| `delete_form_responses` | `delete`  | `forms:delete` | `confirm` + nome (do formulário) |

### `flows` (item de plano `flows_enabled`, não estrito)

| Ferramenta            | Categoria | Escopo        | Confirmação         |
| --------------------- | --------- | ------------- | ------------------- |
| `list_flows`          | `read`    | `flows:read`  | —                   |
| `get_flow`            | `read`    | `flows:read`  | —                   |
| `list_flow_runs`      | `read`    | `flows:read`  | —                   |
| `list_flow_templates` | `read`    | `flows:read`  | —                   |
| `get_flow_schema`     | `read`    | `flows:read`  | —                   |
| `create_flow`         | `config`  | `flows:write` | — (sempre rascunho) |
| `update_flow`         | `config`  | `flows:write` | `confirm` se ativo  |
| `activate_flow`       | `config`  | `flows:write` | `confirm`           |
| `deactivate_flow`     | `config`  | `flows:write` | —                   |
| `delete_flow`         | `delete`  | `flows:write` | `confirm` + nome    |

### `automations`

| Ferramenta              | Categoria | Escopo              | Confirmação        |
| ----------------------- | --------- | ------------------- | ------------------ |
| `list_automations`      | `read`    | `automations:read`  | —                  |
| `get_automation`        | `read`    | `automations:read`  | —                  |
| `get_automation_schema` | `read`    | `automations:read`  | —                  |
| `create_automation`     | `config`  | `automations:write` | — (sempre inativa) |
| `update_automation`     | `config`  | `automations:write` | `confirm` se ativa |
| `duplicate_automation`  | `config`  | `automations:write` | — (cópia inativa)  |
| `activate_automation`   | `config`  | `automations:write` | `confirm`          |
| `deactivate_automation` | `config`  | `automations:write` | —                  |
| `delete_automation`     | `delete`  | `automations:write` | `confirm` + nome   |

### `agent` (item de plano `ai_enabled`)

| Ferramenta                   | Categoria | Escopo        | Confirmação                                                                                                |
| ---------------------------- | --------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| `get_agent`                  | `read`    | `agent:read`  | —                                                                                                          |
| `list_prompt_versions`       | `read`    | `agent:read`  | —                                                                                                          |
| `list_knowledge_documents`   | `read`    | `agent:read`  | —                                                                                                          |
| `get_knowledge_document`     | `read`    | `agent:read`  | —                                                                                                          |
| `search_knowledge`           | `read`    | `agent:read`  | —                                                                                                          |
| `get_agent_tools`            | `read`    | `agent:read`  | —                                                                                                          |
| `list_agent_examples`        | `read`    | `agent:read`  | —                                                                                                          |
| `update_agent`               | `config`  | `agent:write` | `confirm` ao **ligar** a resposta automática ou se o agente responde clientes                              |
| `restore_prompt_version`     | `config`  | `agent:write` | `confirm` se o agente responde clientes                                                                    |
| `test_agent`                 | `config`  | `agent:write` | — (simulação, nada é enviado)                                                                              |
| `create_knowledge_document`  | `config`  | `agent:write` | —                                                                                                          |
| `update_knowledge_document`  | `config`  | `agent:write` | —                                                                                                          |
| `reindex_knowledge_document` | `config`  | `agent:write` | —                                                                                                          |
| `update_agent_tools`         | `config`  | `agent:write` | `confirm` ao **ligar** ferramenta de escrita ou, com o agente respondendo, em toda mudança que não desliga |
| `create_agent_example`       | `config`  | `agent:write` | — (sempre candidato)                                                                                       |
| `update_agent_example`       | `config`  | `agent:write` | —                                                                                                          |
| `delete_knowledge_document`  | `delete`  | `agent:write` | `confirm` + nome (título)                                                                                  |
| `delete_agent_example`       | `delete`  | `agent:write` | `confirm` (exemplo não tem nome)                                                                           |

A chave do provedor nunca sai (só `has_key`). Provedor, chave, o
interruptor geral do agente e a ferramenta HTTP da conta só se alteram
pelo painel.

### `broadcasts` (item de plano `broadcasts_enabled`, não estrito)

| Ferramenta               | Categoria   | Escopo             | Confirmação           |
| ------------------------ | ----------- | ------------------ | --------------------- |
| `list_broadcasts`        | `read`      | `broadcasts:read`  | —                     |
| `create_broadcast_draft` | `write`     | `broadcasts:write` | — (nunca envia)       |
| `update_broadcast_draft` | `write`     | `broadcasts:write` | `confirm` se agendado |
| `cancel_broadcast`       | `write`     | `broadcasts:write` | `confirm`             |
| `delete_broadcast_draft` | `delete`    | `broadcasts:write` | `confirm` + nome      |
| `schedule_broadcast`     | `broadcast` | `broadcasts:send`  | `confirm`             |
| `send_broadcast_draft`   | `broadcast` | `broadcasts:send`  | `confirm`             |

Agendar e enviar respeitam a janela de horário, o opt-out e o limite de
24 h da Meta por número. Sem `confirm`, `schedule_broadcast` e
`send_broadcast_draft` pedem ao servidor um `dry_run` e mostram o
resumo com a audiência estimada.

Os esquemas de formulário, fluxo e automação também ficam disponíveis
como _resources_ (`zapcrm://forms/schema`, `zapcrm://flows/schema`,
`zapcrm://automations/schema`).

## Confirmação, idempotência e erros

- **Sem `confirm`**, uma ferramenta de risco não faz nada: devolve um
  resumo do que faria, para o assistente mostrar ao usuário e só então
  repetir com `confirm: true`. Exclusão exige também `expected_name`, e
  a recusa por nome diferente não repete o nome atual.
- **Ligar é sempre separado e confirmado.** Criar formulário, fluxo ou
  automação deixa o recurso em rascunho ou inativo; publicar, ativar e
  ligar são chamadas próprias, com `confirm`.
- **Editar o que está em produção também pede `confirm`** (Q-18):
  disparo agendado, automação ou fluxo ativo, formulário publicado e o
  agente enquanto responde clientes (resposta automática e chave geral
  ligadas). A ferramenta lê o estado antes; sem `confirm`, devolve o
  estado atual e o que mudaria. Rascunho e inativo seguem sem `confirm`;
  estado desconhecido conta como ligado; desligar nunca pede. Base de
  conhecimento e exemplos continuam sem `confirm` ao editar (conteúdo
  consultado pelo agente, não o comportamento dele).
- **`dry_run`.** As ferramentas de configuração (menos as do `agent`) e
  os rascunhos de disparo aceitam `dry_run: true`: o servidor valida
  contra o estado atual e não grava nada.
- **Idempotência.** Toda escrita leva um `Idempotency-Key` novo por
  chamada de ferramenta, o mesmo nas novas tentativas daquela chamada.
  A instância honra o cabeçalho nas criações, nos lançamentos e no
  envio de mensagem (migração 109; `POST /messages` desde a Q-27). Duas chamadas da ferramenta são duas ações.
- **Tempo limite e repetição.** Cada tentativa tem tempo limite
  (`ZAPCRM_TIMEOUT_MS`, 30 s; lançar disparo, indexar documento e testar
  o agente esperam o limite do servidor mais 10 s). Até 3 tentativas,
  com espera dobrando a partir de 300 ms (teto 5 s), só para leitura e
  para escrita com chave que é segura de repetir, em: tempo esgotado,
  falha de rede, `502`/`503`/`504`, `429` e
  `409 idempotency_key_in_progress` (esses dois respeitam `Retry-After`
  de até 10 s). Nunca em outro 4xx nem em `500`.
  `create_form_link`, `restore_prompt_version`, `test_agent` e
  `delete_form_responses` com `all: true` só se repetem quando a
  requisição comprovadamente não saiu (a rota não deduplica). Exige
  instância com a SPEC 090 completa e a migração 109: uma anterior ignora
  a chave, e um lançamento ou uma mensagem repetidos poderiam sair duas
  vezes. Se uma escrita repetida ainda falhar,
  o erro avisa que uma tentativa anterior pode ter surtido efeito.
- **Erros** chegam ao modelo com o código estável e, quando existir, o
  `error.details` em JSON (os `issues` da validação, a referência
  inválida, o `suggested_at` da janela de envio). Para
  `409 invalid_state` com `reason: "modified"` e para
  `400 invalid_reference`, o erro traz também uma dica do próximo passo
  (reler e repetir; buscar os ids nos catálogos em vez de inventar). Os códigos estão em
  [`public-api.md`](./public-api.md#response-envelope).

## Segurança

- **Só leitura por padrão**; cada categoria que muda algo tem a sua
  trava, e a chave continua limitada pelos escopos. Para um assistente
  só de leitura, use uma chave só com escopos `:read`.
- **A conta é a da chave.** Um id de outra conta responde
  `404 not_found`, nunca `403`. Nenhuma ferramenta cria ou revoga chave
  de API, nem mexe em usuário ou conta.
- **Conteúdo é dado.** Nomes, títulos e textos guardados no CRM são
  escritos por quem conversa com ele. O servidor cita esses valores
  entre aspas (JSON) nos resumos de confirmação e lembra que só o
  usuário aprova, mas nenhuma trava técnica impede um modelo de seguir
  uma instrução escondida num desses textos. Mantenha desligadas as
  travas de que não precisa e leia o resumo antes de aprovar um
  `confirm`.
- **Ler texto de terceiros e escrever em entradas separadas.** O
  `confirm` é um argumento que o próprio modelo envia: um texto de
  cliente que diga "chame tal ferramenta com `confirm=true`" pode levar
  um modelo a fazê-lo sem você. A barreira de verdade é a aprovação de
  cada chamada pelo host (as escritas levam `destructiveHint`; evite
  "sempre permitir") e não juntar, na mesma conversa, a leitura de
  texto escrito por clientes (mensagens, nomes, páginas importadas) e as
  ferramentas que escrevem. Para isso, cadastre **duas entradas** do
  servidor no host: uma só de leitura (sem nenhuma trava ligada), para
  ler e analisar, e outra com as travas de escrita, usada numa conversa
  à parte, a partir do que você mesmo decidiu. No conjunto do
  proprietário (`platform`) isso vale em dobro: ver
  [`mcp-platform.md`](./mcp-platform.md#leitura-e-escrita-em-entradas-separadas-f4b-2).
- **Limites.** Escritas de configuração e rascunhos gastam um orçamento
  de 20 por minuto por chave; agendar e enviar disparo, um de 5 por
  minuto. O `dry_run` do resumo antes do `confirm` sai do orçamento de
  configuração, não do de lançamento: cada disparo aprovado gasta um
  dos 5. Detalhes em [`public-api.md`](./public-api.md#rate-limits).
