# Servidor MCP do ZAP CRM BR

Um servidor [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) para o **[ZAP CRM BR](../README.md)** — o CRM para WhatsApp
auto-hospedável e em português do Brasil. Ele permite que assistentes
de IA compatíveis com MCP (Claude Desktop, Claude Code, Cursor, VS Code
com GitHub Copilot, app desktop do ChatGPT, Codex, Grok Build e outros)
operem o seu CRM em linguagem natural:

> "Quantas conversas ainda estão abertas?"
> "Encontre o contato do número +55 11 91234-5678 e mostre as últimas mensagens."
> "Rascunhe e envie um template de atualização de pedido para a Jane."

É uma camada fina sobre a API REST pública do CRM
([`/api/v1`](../docs/public-api.md)). Toda autenticação, escopo de
permissões, quota e limite de requisições são aplicados pela sua
instância — este servidor apenas expõe essa API como ferramentas
(_tools_) MCP, com travas próprias por cima.

- **Pacote npm:** `zap-crm-br-mcp` (comando `zap-crm-br-mcp`)
- **Registro MCP:** `io.github.brunopelatieri/zap-crm-br-mcp`
- **Mantenedor:** [Bruno Pelatieri](https://github.com/brunopelatieri) —
  [brunopelatieri/zap-crm-br](https://github.com/brunopelatieri/zap-crm-br)

> 📖 Veja também a visão geral em [docs/mcp.md](../docs/mcp.md) e o
> [README principal do repositório](../README.md) para instalar e
> hospedar o CRM em si.

## Créditos

> Este servidor é derivado do servidor MCP (`wacrm-mcp`) do projeto
> original [wacrm](https://github.com/ArnasDon/wacrm), desenvolvido por
> [ArnasDon](https://github.com/ArnasDon). Todos os créditos pelo core
> original pertencem ao autor original. As modificações — conjuntos de
> ferramentas, novas travas, confirmação, idempotência, pacote próprio
> e extensão `.mcpb` — são mantidas por
> [Bruno Pelatieri](https://github.com/brunopelatieri) no repositório
> [zap-crm-br](https://github.com/brunopelatieri/zap-crm-br).

---

## Por que isso é um diferencial

Poucos CRMs de WhatsApp open source — e praticamente nenhum
auto-hospedável e em português — oferecem suporte **nativo** a MCP.
O ZAP CRM BR vem com esse servidor pronto no repositório: sem plugin
pago, sem SaaS de integração no meio, sem esperar por uma API
"parceira". Você aponta o seu assistente de IA preferido para a sua
própria instância e, em minutos, está consultando conversas, contatos
e funil — ou até enviando mensagens — direto do chat da IA, com
controle total sobre o que ela pode fazer.

---

## Índice

- [Pré-requisitos](#pré-requisitos)
- [Instalação recomendada: extensão `.mcpb` (Claude Desktop)](#instalação-recomendada-extensão-mcpb-claude-desktop)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Conjuntos de ferramentas](#conjuntos-de-ferramentas)
- [Travas (opt-ins)](#travas-opt-ins)
- [Confirmação de ações de risco](#confirmação-de-ações-de-risco)
- [Resumo rápido (quem já conhece MCP)](#resumo-rápido-quem-já-conhece-mcp)
- [Tutorial detalhado de instalação](#tutorial-detalhado-de-instalação)
- [Ferramentas (tools) disponíveis](#ferramentas-tools-disponíveis)
- [Modelo de segurança](#modelo-de-segurança)
- [Exemplos de perguntas para testar](#exemplos-de-perguntas-para-testar)
- [Solução de problemas](#solução-de-problemas)
- [Desenvolvimento](#desenvolvimento)
- [Publicação (mantenedor)](#publicação-mantenedor)
- [Licença](#licença)

---

## Pré-requisitos

1. Uma instância do ZAP CRM BR rodando (o seu deploy — veja o
   [README principal](../README.md) para colocar uma no ar).
2. Uma chave de API: no painel, vá em **Configurações → API keys →
   Nova API key** e conceda apenas os escopos necessários. A chave é
   exibida **uma única vez** — copie e guarde em local seguro.
3. [Node.js](https://nodejs.org) 20 ou superior, para instalar via
   `npx` ou JSON. A extensão `.mcpb` usa o Node que já vem com o
   Claude Desktop. Confirme no terminal:

   ```bash
   node --version
   ```

> **Situação da publicação:** o pacote `zap-crm-br-mcp` ainda **não**
> está publicado no npm nem no registro MCP: publicar é ato do
> mantenedor (passo a passo em [Publicação](#publicação-mantenedor)).
> Até lá, `npx -y zap-crm-br-mcp` não funciona: gere a extensão `.mcpb`
> (veja abaixo) ou aponte o cliente para o build local
> (`node /caminho/para/mcp-server/dist/index.js`, depois de
> `npm install && npm run build` em `mcp-server/`).

## Instalação recomendada: extensão `.mcpb` (Claude Desktop)

A extensão `.mcpb` instala o servidor com um clique, sem editar JSON:
o Claude Desktop pede a **URL da instância** e a **chave de API** na
própria tela de instalação. A chave é declarada como campo sensível:
o Claude Desktop mascara o valor e o guarda de forma protegida, fora do
JSON de configuração que você editaria à mão. As travas, os conjuntos de ferramentas
e o tempo limite por chamada aparecem como opções da extensão.

1. Gere o arquivo (enquanto ele não é distribuído pronto):

   ```bash
   cd mcp-server
   npm install
   npm run pack:mcpb
   ```

   O script confere que `package.json`, `server.json` e
   `manifest.json` têm a mesma versão, compila, monta uma cópia limpa
   só com as dependências de produção e empacota com a CLI oficial
   [`@anthropic-ai/mcpb`](https://github.com/modelcontextprotocol/mcpb)
   (via `npx`, versão fixada no script). Sai
   `mcp-server/zap-crm-br-mcp-<versão>.mcpb`.

2. No Claude Desktop, abra **Settings → Extensions** e arraste o
   arquivo `.mcpb` para a janela (ou dê dois cliques no arquivo).
3. Preencha **URL da instância** e **Chave de API** (ou só a chave da
   plataforma, abaixo); ligue apenas as
   travas de que precisa. Salve e ative a extensão.

   Só o proprietário da instância: **Chave da plataforma** (campo
   sensível, `zapcrm_platform_…`, exige URL `https://`) liga o conjunto
   `platform` (escopos `platform:read`, `platform:accounts:write`,
   `platform:assistant:read`, `platform:assistant:content`,
   `platform:assistant:config`). **Permitir escritas da plataforma**
   vem desligado e deve continuar assim; faça as escritas numa entrada
   separada, e lembre que `confirm` é trava de cooperação, não barreira
   de segurança. Veja [`docs/mcp-platform.md`](../docs/mcp-platform.md).

## Variáveis de ambiente

Para instalação por arquivo ou comando (Claude Desktop manual, Claude
Code, Cursor, VS Code, ChatGPT desktop, Codex, Grok Build). Toda variável `ZAPCRM_*` também aceita o nome antigo
`WACRM_*` (do `wacrm-mcp`) como sinônimo, para não quebrar instalação
existente; se as duas estiverem definidas, vale a `ZAPCRM_*`.

| Variável                   | Obrigatória | Finalidade                                                                    |
| -------------------------- | ----------- | ----------------------------------------------------------------------------- |
| `ZAPCRM_BASE_URL`          | sim         | URL da sua instância, ex.: `https://crm.exemplo.com.br`                       |
| `ZAPCRM_API_KEY`           | sim         | Uma chave de API criada no painel                                             |
| `ZAPCRM_TOOLSETS`          | não         | Conjuntos de ferramentas, separados por vírgula (padrão `core`)               |
| `ZAPCRM_TIMEOUT_MS`        | não         | Tempo limite de cada tentativa, em ms (1000 a 600000; padrão `30000`)         |
| `ZAPCRM_ENABLE_WRITES`     | não         | `true` para criar e editar **dados** (contato, mensagem, rascunho de disparo) |
| `ZAPCRM_ENABLE_CONFIG`     | não         | `true` para criar e editar **configuração** (agente, formulário, automação…)  |
| `ZAPCRM_ENABLE_DELETES`    | não         | `true` para expor ferramentas que **excluem**                                 |
| `ZAPCRM_ENABLE_BROADCASTS` | não         | `true` para **lançar e agendar disparos** em massa                            |

Sem nenhuma trava ligada, o servidor é **somente leitura** — a opção
mais segura para começar.

## Conjuntos de ferramentas

Muitas ferramentas carregadas de uma vez pioram a escolha do modelo e
gastam contexto. Por isso elas são agrupadas em conjuntos, escolhidos
em `ZAPCRM_TOOLSETS` (valores separados por vírgula, sem diferenciar
maiúsculas):

| Conjunto      | Conteúdo                                                                 |
| ------------- | ------------------------------------------------------------------------ |
| `core`        | As 11 ferramentas originais (abaixo). **Sempre ligado**, é o padrão      |
| `contacts`    | Gestão de contatos: excluir, etiquetas, consentimento, campos (SPEC 090) |
| `broadcasts`  | Rascunho, agenda e desagendamento de disparos (SPEC 090)                 |
| `forms`       | Formulários (SPEC 090)                                                   |
| `automations` | Automações, com esquema (SPEC 090)                                       |
| `flows`       | Fluxos, com esquema (SPEC 090)                                           |
| `agent`       | Agente de IA: prompt, base de conhecimento, teste (SPEC 090)             |
| `all`         | Todos os conjuntos acima                                                 |

Exemplo: `ZAPCRM_TOOLSETS=contacts,forms`. Um nome desconhecido impede
o servidor de subir (com a lista de valores válidos), para que um erro
de digitação não esconda ferramentas em silêncio.

> Os catálogos da conta (`list_templates`, `list_tags`,
> `list_custom_fields`, `list_pipelines`, `list_members`) pertencem a
> todos os conjuntos menos o `core`: aparecem assim que qualquer outro
> conjunto é ligado. Com `all` e as quatro travas ligadas, o servidor
> registra **80 ferramentas**: `core` 11, catálogos 5, `contacts` 4,
> `forms` 16, `flows` 10, `automations` 9, `agent` 18 e `broadcasts` 7.
> Ligue só os conjuntos de que precisa.

## Travas (opt-ins)

Cada ferramenta tem uma **categoria**, e cada categoria que muda algo
exige a sua trava. Sem a trava, a ferramenta **nem é registrada** — o
modelo não a vê. As travas são independentes entre si.

| Categoria   | Trava                      | Exemplos                                                  |
| ----------- | -------------------------- | --------------------------------------------------------- |
| `read`      | — (sempre)                 | `whoami`, `list_contacts`, `get_broadcast`                |
| `write`     | `ZAPCRM_ENABLE_WRITES`     | `send_message`, `create_contact`, `update_contact`        |
| `config`    | `ZAPCRM_ENABLE_CONFIG`     | prompt do agente, formulário, automação, fluxo (SPEC 090) |
| `delete`    | `ZAPCRM_ENABLE_DELETES`    | excluir contato, formulário… (SPEC 090)                   |
| `broadcast` | `ZAPCRM_ENABLE_BROADCASTS` | `send_broadcast`; agendar e enviar rascunho (SPEC 090)    |

Uma ferramenta só aparece quando o **conjunto** dela está selecionado
**e** a **trava** da categoria dela está ligada. Os escopos da chave de
API continuam valendo no servidor por cima disso.

> Mudança em relação ao `wacrm-mcp`: antes, `WACRM_ENABLE_BROADCASTS`
> exigia `WACRM_ENABLE_WRITES`. Agora as travas são independentes —
> quem quer só disparos não precisa liberar a escrita de contatos.

## Confirmação de ações de risco

Toda ação que **exclui**, que **entra em produção** (lançar ou agendar
disparo, ativar automação ou fluxo, publicar formulário, ligar a
resposta automática do agente) ou que **edita um recurso em produção**
(ver abaixo) exige o argumento `confirm: true` e é marcada como
`destructiveHint`, para que o cliente peça confirmação antes de
executar.

- **Sem `confirm`**, a ferramenta não faz nada e devolve um resumo do
  que faria (ex.: nome do disparo, template, quantos destinatários e os
  primeiros números). O assistente deve mostrar esse resumo e só então
  chamar de novo com `confirm: true`.
- **Exclusão** exige também `expected_name`, igual ao nome atual do
  recurso: o modelo tem de ter lido o que vai apagar. A recusa por nome
  diferente não repete o nome atual. Exemplo de agente não tem nome:
  `delete_agent_example` pede só `confirm`.
- **Os valores citados no resumo vêm do CRM** (nome de contato,
  título de formulário, nome de disparo) e aparecem entre aspas, no
  formato JSON, para que uma quebra de linha ou um texto forjado não
  se passe por texto do servidor. O resumo termina lembrando ao modelo
  que só o usuário aprova a ação. Veja
  [Modelo de segurança](#modelo-de-segurança).
- **Editar recurso em produção** (Q-18 da SPEC 090): a ferramenta lê o
  estado antes e só pede `confirm` se o alvo estiver ligado. Rascunho e
  inativo seguem sem `confirm`; `dry_run: true` nunca pede (não grava).
  Sem `confirm`, o resumo traz o estado atual e o que mudaria (listas
  aparecem como contagem, textos longos cortados). Estado desconhecido
  conta como ligado.

  | Ferramenta               | Pede `confirm` quando o alvo está…                                     |
  | ------------------------ | ---------------------------------------------------------------------- |
  | `update_broadcast_draft` | agendado (ou qualquer estado que não seja rascunho)                    |
  | `update_automation`      | ativo                                                                  |
  | `update_flow`            | ativo (rascunho e arquivado passam)                                    |
  | `update_form`            | publicado (rascunho e arquivado passam)                                |
  | `update_form_fields`     | publicado (um bloco omitido é removido)                                |
  | `update_agent`           | respondendo clientes: resposta automática e chave geral ligadas        |
  | `restore_prompt_version` | respondendo clientes                                                   |
  | `update_agent_tools`     | respondendo clientes, para qualquer mudança que não seja desligar algo |

- `update_agent` também pede `confirm` para **ligar** a resposta
  automática, e `update_agent_tools`, para **ligar** uma ferramenta de
  escrita, com o agente ligado ou não. **Desligar** (resposta
  automática, ferramenta, automação, fluxo, despublicar formulário)
  nunca pede. `cancel_broadcast` pede `confirm` porque desfaz um
  agendamento.
- Documentos da base de conhecimento e exemplos do agente continuam
  sem `confirm` ao criar e editar: são o conteúdo que o agente
  consulta, editado com frequência, e não o comportamento dele (a
  exclusão continua pedindo). A leitura do estado e a gravação são duas
  chamadas: um recurso ligado no painel entre as duas passa sem
  `confirm` (a API ainda valida o recurso ativo).

### Idempotência, tempo limite e repetição

Toda chamada que escreve (POST/PUT/PATCH/DELETE) leva um cabeçalho
`Idempotency-Key` gerado pelo servidor MCP, o mesmo em todas as
tentativas daquela chamada. A instância honra o cabeçalho nas criações
e nos lançamentos (contato, formulário, fluxo, automação, documento,
exemplo, rascunho, agendar e enviar disparo; migração 109) e no envio
de mensagem (`send_message`, desde a SPEC 090 Q-27): uma
repetição com a mesma chave devolve a resposta guardada em vez de
executar de novo.

**Tempo limite.** Cada tentativa é cortada depois de
`ZAPCRM_TIMEOUT_MS` (padrão 30 s). Lançar disparo (`send_broadcast_draft`,
300 s no servidor), indexar documento (300 s), testar o agente (60 s)
e criar disparo (60 s) esperam pelo menos o limite do próprio servidor
mais 10 s.

**Repetição automática** (até 3 tentativas no total, espera de 300 ms
dobrando a cada vez, teto de 5 s):

- só em leitura (`GET`) ou em escrita com `Idempotency-Key` que é
  segura de repetir: a rota deduplica pela chave, ou repetir deixa o
  mesmo estado (editar com valores fixos, ligar/desligar, etiquetas,
  excluir);
- nos casos: tempo esgotado, falha de rede, `502`, `503`, `504`, `429`
  e `409 idempotency_key_in_progress` (os dois últimos respeitam
  `Retry-After`; uma espera maior que 10 s não é feita, o erro vai ao
  modelo com o `retry after`);
- **nunca** em outro 4xx (validação, permissão, não encontrado,
  conflito) nem em `500`, que pode ter gravado.

Quatro escritas só se repetem quando a requisição comprovadamente não
saiu (conexão recusada, DNS), porque a rota não deduplica e repetir
teria efeito duplicado: `create_form_link` (outro link), `restore_prompt_version` (outra
versão), `test_agent` (outra chamada paga ao modelo) e
`delete_form_responses` com `all: true` (apagaria as respostas que
chegaram entre as tentativas).

> **Exige instância atualizada.** A repetição de escrita conta com a
> deduplicação do servidor (SPEC 090 completa e migração 109). Contra
> uma instância anterior, que ignora o `Idempotency-Key`, um lançamento
> de disparo ou uma mensagem repetidos depois de tempo esgotado ou
> `502`/`504` podem sair duas vezes: atualize a instância antes de usar
> esta versão do servidor MCP com `ZAPCRM_ENABLE_WRITES` ou
> `ZAPCRM_ENABLE_BROADCASTS`. Não há como o servidor MCP detectar a
> versão da instância antes da primeira escrita. Quando uma
> escrita foi repetida e ainda assim falhou (ou esgotou o tempo), o erro
> avisa que uma tentativa anterior pode ter surtido efeito: leia o
> recurso antes de chamar de novo.

> A chave vale por **chamada de ferramenta**. Se o modelo chamar a
> mesma ferramenta duas vezes, são duas chaves e duas ações. É por isso
> que lançar disparo e excluir exigem `confirm`.

### Erros

Um erro da API chega ao modelo como `ZAP CRM BR API error [<código>]:
<mensagem>` e, quando a instância manda, uma linha `Details:` com o
`error.details` em JSON (os `issues` de uma validação, a referência
inválida, o `suggested_at` da janela de envio). É isso que permite ao
modelo corrigir a chamada sem adivinhar. Dois erros trazem ainda uma
linha `Hint:` com o próximo passo: `409 invalid_state` com
`reason: "modified"` (o recurso mudou depois da leitura; reler e
repetir) e `400 invalid_reference` (id, nome ou arquivo de outra conta;
buscar nos catálogos em vez de inventar). Os códigos estão em
[`docs/public-api.md`](../docs/public-api.md#response-envelope).

---

## Resumo rápido (quem já conhece MCP)

Se você já configura servidores MCP no seu dia a dia, aqui está tudo
que precisa:

| Cliente                     | Arquivo de configuração                                                                                      | Chave raiz             | Campo extra obrigatório                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------- | --------------------------------------- |
| **Claude Desktop**          | extensão `.mcpb` (recomendado) ou `claude_desktop_config.json`                                               | `mcpServers`           | —                                       |
| **Claude Code**             | `claude mcp add --scope user` (recomendado) ou `.mcp.json` do projeto                                        | `mcpServers`           | —                                       |
| **Cursor**                  | `.cursor/mcp.json` (projeto) ou `~/.cursor/mcp.json` (global)                                                | `mcpServers`           | —                                       |
| **VS Code + Copilot**       | `.vscode/mcp.json` (workspace) ou config de usuário (`MCP: Open User Configuration`)                         | `servers`              | `"type": "stdio"` em cada servidor      |
| **ChatGPT desktop / Codex** | **Settings → MCP servers** ou `~/.codex/config.toml` (TOML)                                                  | `[mcp_servers.<nome>]` | variáveis em `[mcp_servers.<nome>.env]` |
| **Grok Build**              | `~/.cursor/mcp.json` (global) ou `.cursor/mcp.json` (projeto), segundo a doc da xAI                          | `mcpServers`           | `"type": "stdio"`                       |
| ChatGPT web, app Grok       | **não suportado** hoje: só aceitam servidor remoto (veja [abaixo](#clientes-que-só-aceitam-servidor-remoto)) | —                      | —                                       |

Bloco base (Claude Desktop / Claude Code / Cursor):

```jsonc
{
  "mcpServers": {
    "zap-crm-br": {
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
        "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      },
    },
  },
}
```

Bloco equivalente para VS Code (repare em `servers` no lugar de
`mcpServers`, e no campo `type`):

```jsonc
{
  "servers": {
    "zap-crm-br": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
        "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
      },
    },
  },
}
```

> O nome do servidor entre aspas (`"zap-crm-br"`) é apenas um rótulo
> escolhido por você. As chaves de API do ZAP CRM BR começam com
> `wacrm_live_` (prefixo herdado do projeto original).
>
> Antes da publicação no npm, use o build local no lugar do `npx`:
> `"command": "node"` e, em `args`, o caminho de
> `mcp-server/dist/index.js`.

Se isso já é suficiente para você, pule direto para a
[tabela de ferramentas](#ferramentas-tools-disponíveis).

---

## Tutorial detalhado de instalação

Cada seção abaixo assume que você já tem em mãos:

- A **URL da sua instância** do ZAP CRM BR (ex.: `https://crm.exemplo.com.br`).
- A **API key** criada em **Configurações → API keys** no painel.
- O **Node.js 20+** instalado (veja [Pré-requisitos](#pré-requisitos)).

> No Claude Desktop, prefira a [extensão `.mcpb`](#instalação-recomendada-extensão-mcpb-claude-desktop).
> O passo a passo abaixo é a alternativa por JSON.

### Claude Desktop (configuração manual)

1. **Instale o Claude Desktop**, se ainda não tiver: baixe em
   [claude.ai/download](https://claude.ai/download) (Windows ou
   macOS) e conclua a instalação normalmente.
2. **Abra o Claude Desktop** e acesse as configurações do aplicativo
   (não as configurações da sua conta): clique no menu do app — no
   Windows, o menu de três linhas (☰) ou o menu **File**; no macOS, o
   menu **Claude** na barra superior — e selecione **Settings...**
   (Configurações).
3. No painel de Settings, clique na aba **Developer** (Desenvolvedor)
   na lateral esquerda e depois no botão **Edit Config** (Editar
   configuração). Isso cria (se não existir) e abre o arquivo de
   configuração no seu editor de texto padrão.
   - Caso prefira editar o arquivo diretamente, ele fica em:
     - **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
     - **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
4. **Cole o bloco abaixo** no arquivo (se já houver conteúdo com
   outros servidores MCP, apenas adicione a chave `"zap-crm-br"` dentro do
   objeto `"mcpServers"` existente, sem apagar o resto):

   ```jsonc
   {
     "mcpServers": {
       "zap-crm-br": {
         "command": "npx",
         "args": ["-y", "zap-crm-br-mcp"],
         "env": {
           "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
           "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
         },
       },
     },
   }
   ```

5. Substitua a URL e a API key pelos valores reais da sua instância e
   **salve o arquivo**.
6. **Feche o Claude Desktop completamente** (não apenas minimize) e
   **abra de novo**. O app precisa reiniciar para carregar o novo
   servidor.
7. **Confirme a conexão:** no canto inferior esquerdo do campo de
   mensagem, clique no ícone de **"Adicionar arquivos, conectores e
   mais" ( + )** (em versões mais antigas, um ícone de martelo 🔨) →
   passe o mouse em **Connectors** → **Manage connectors**. O servidor
   `zap-crm-br` deve aparecer na lista com suas ferramentas disponíveis.
8. **Teste** digitando no chat, por exemplo:
   > "Quantas conversas estão abertas agora no CRM?"

**Não conectou?** Veja [Solução de problemas](#solução-de-problemas).

### Claude Code

O Claude Code (a CLI, as extensões de IDE e a aba **Code** do app
Claude Desktop) registra servidores MCP com o comando `claude mcp add`.
Para o CRM, use o escopo **user** (`--scope user`): o servidor fica
disponível em todos os projetos e a configuração vai para
`~/.claude.json`, que é só seu e não entra em repositório.

1. Confirme o **Node.js 20+** (`node --version`) e o Claude Code
   instalado (`claude --version`).
2. **Adicione o servidor.** No bash/zsh (macOS, Linux, Git Bash):

   ```bash
   claude mcp add --scope user \
     --env ZAPCRM_BASE_URL=https://crm.exemplo.com.br \
     --env ZAPCRM_API_KEY=wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx \
     --transport stdio zap-crm-br -- npx -y zap-crm-br-mcp
   ```

   No **PowerShell** (Windows), escreva o `--` **entre aspas**. Sem
   elas, quando o `claude` é o atalho `claude.ps1` instalado pelo npm, o
   PowerShell consome o `--` e o `-y` vira opção do próprio Claude Code:

   ```powershell
   claude mcp add --scope user --env ZAPCRM_BASE_URL=https://crm.exemplo.com.br --env ZAPCRM_API_KEY=wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx --transport stdio zap-crm-br '--' npx -y zap-crm-br-mcp
   ```

   Regras do comando:
   - Tudo antes do `--` é opção do Claude Code; depois dele vem o
     comando que sobe o servidor.
   - Não ponha o nome do servidor (`zap-crm-br`) logo depois de um
     `--env`: o Claude Code o leria como mais um par `CHAVE=valor`. Por
     isso o `--transport stdio` fica entre eles.
   - Conjuntos e travas são mais `--env`, por exemplo
     `--env ZAPCRM_TOOLSETS=contacts,forms --env ZAPCRM_ENABLE_WRITES=true`.
   - Antes da publicação no npm, troque `npx -y zap-crm-br-mcp` por
     `node /caminho/para/mcp-server/dist/index.js` (no Windows, com
     barras normais: `node E:/caminho/mcp-server/dist/index.js`).

3. **Confira:** `claude mcp list` mostra `zap-crm-br` e se ele
   conectou; `claude mcp get zap-crm-br` mostra o comando e o escopo.
   Dentro de uma sessão, o comando `/mcp` lista o estado e as
   ferramentas.
4. **Teste** numa sessão:

   > "Quantas conversas estão abertas no CRM?"

   O Claude Code pede permissão antes de usar cada ferramenta.

Para remover: `claude mcp remove zap-crm-br --scope user`. Trocar a
chave é remover e adicionar de novo.

> ⚠️ **Escopo `project`:** grava `.mcp.json` na raiz do projeto, um
> arquivo feito para ser commitado. Não ponha a chave em texto puro
> nele: use a expansão de variável do Claude Code
> (`"ZAPCRM_API_KEY": "${ZAPCRM_API_KEY}"` no bloco `env`) e defina a
> variável no seu ambiente. O escopo padrão, `local`, também fica fora
> do repositório (em `~/.claude.json`), mas só vale para a pasta atual.
> Detalhes na [documentação de MCP do Claude Code](https://code.claude.com/docs/en/mcp).

### Cursor

1. Confirme que o **Node.js 20+** está instalado (`node --version`).
2. Escolha o escopo da configuração:
   - **Só neste projeto:** crie o arquivo `.cursor/mcp.json` na raiz
     do seu projeto atual.
   - **Em todos os projetos (recomendado para o CRM):** crie o
     arquivo `~/.cursor/mcp.json` na sua pasta de usuário (home) —
     como o CRM não é ligado a um repositório de código específico,
     faz mais sentido ter o servidor disponível globalmente.
3. Cole o conteúdo abaixo no arquivo, ajustando URL e API key:

   ```jsonc
   {
     "mcpServers": {
       "zap-crm-br": {
         "command": "npx",
         "args": ["-y", "zap-crm-br-mcp"],
         "env": {
           "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
           "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
         },
       },
     },
   }
   ```

4. Salve o arquivo. O Cursor detecta a mudança automaticamente, mas
   se quiser conferir: abra **Cursor Settings** (atalho
   `Ctrl+Shift+J`, ou pelo menu do Cursor) → seção **MCP** (também
   pode aparecer como **Tools & Integrations**). O servidor `zap-crm-br`
   deve aparecer na lista, com um botão/toggle para ativar ou
   desativar sem precisar remover a configuração.
5. Se o toggle estiver desligado, ative-o. As ferramentas do servidor
   (ex.: `list_contacts`, `send_message`) aparecem listadas ali
   dentro.
6. No chat do Cursor, use o **modo Agent** e teste:
   > "Liste os últimos contatos cadastrados no CRM."

**Problemas de conexão:** abra o painel **Output** (`Ctrl+Shift+U`) e
selecione **MCP Logs** no menu suspenso para ver erros de
inicialização.

> ⚠️ **Escopo de projeto:** o `.cursor/mcp.json` costuma ir para o
> repositório. Nele, não cole a chave: use
> `"ZAPCRM_API_KEY": "${env:ZAPCRM_API_KEY}"` e defina a variável no seu
> ambiente. O mesmo arquivo global (`~/.cursor/mcp.json`) também é lido
> pelo [Grok Build](#grok-xai).

### VS Code (via extensão GitHub Copilot)

O VS Code **não tem**, por padrão, um gerenciador de MCP nativo como
o Claude Desktop ou o Cursor — mas a extensão **GitHub Copilot Chat**
resolve exatamente isso: ao instalá-la, o VS Code ganha suporte
completo a servidores MCP (configuração, confiança, listagem de
ferramentas e uso no chat em modo Agent), tornando a experiência tão
simples quanto nos outros dois clientes.

1. **Instale a extensão:** abra o painel de extensões
   (`Ctrl+Shift+X`), busque por **GitHub Copilot Chat** e clique em
   **Install**. É necessária uma conta com acesso ao GitHub Copilot.
2. **Adicione o servidor pelo assistente guiado:** abra a Paleta de
   Comandos (`Ctrl+Shift+P`), digite **MCP: Add Server** e siga o
   fluxo:
   - Tipo de servidor: **Command (stdio)**
   - Comando: `npx`
   - Argumentos: `-y zap-crm-br-mcp`
   - Nome do servidor: `zap-crm-br`
   - Escopo: **Workspace** (salva em `.vscode/mcp.json`, dentro do
     projeto atual) ou **Global/User** (disponível em todos os
     projetos — recomendado, pelo mesmo motivo do Cursor).
3. **Ou edite o arquivo manualmente.** Para o escopo de workspace,
   crie/edite `.vscode/mcp.json` na raiz do projeto; para o escopo de
   usuário, rode **MCP: Open User Configuration** pela Paleta de
   Comandos. Em ambos os casos, use este formato — repare que a
   chave raiz é `servers` (não `mcpServers`) e cada entrada precisa
   do campo `"type": "stdio"`:

   ```jsonc
   {
     "servers": {
       "zap-crm-br": {
         "type": "stdio",
         "command": "npx",
         "args": ["-y", "zap-crm-br-mcp"],
         "env": {
           "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
           "ZAPCRM_API_KEY": "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx",
         },
       },
     },
   }
   ```

4. **Salve o arquivo.** Na primeira vez que o VS Code iniciar esse
   servidor, ele mostra um diálogo pedindo para **confiar** na
   configuração — revise o comando exibido e aprove.
5. **Abra o Copilot Chat** (ícone de chat na barra lateral, ou
   `Ctrl+Alt+I`) e mude o seletor de modo, no topo do painel, para
   **Agent**.
6. Clique no ícone de ferramentas (🔧) dentro do chat para conferir
   que as tools do `zap-crm-br` aparecem listadas e habilitadas.
7. **Teste** no chat, em modo Agent:
   > "Quantas conversas estão abertas no CRM?"

> ⚠️ **Segurança em repositórios versionados:** se usar o escopo
> _Workspace_ (`.vscode/mcp.json`), evite commitar a API key em texto
> puro — prefira o escopo _User/Global_ para dados sensíveis, ou use o
> mecanismo de variáveis de entrada (`${input:...}`) do VS Code. Veja
> a [documentação oficial de MCP no VS Code](https://code.visualstudio.com/docs/copilot/customization/mcp-servers)
> para esse nível avançado.

### ChatGPT (OpenAI): app desktop e Codex

O **app desktop do ChatGPT** roda servidores MCP locais (stdio). Ele
compartilha a configuração com o **Codex CLI** e a extensão do Codex
para IDE: os três leem `~/.codex/config.toml` (no Windows,
`%USERPROFILE%\.codex\config.toml`), então o que você configura em um
aparece nos outros. O ChatGPT **na web** é outra história: veja
[Clientes que só aceitam servidor remoto](#clientes-que-só-aceitam-servidor-remoto).

**Pelo app:**

1. Abra **Settings → MCP servers** e clique em **Add server**.
2. Escolha **STDIO**, dê o nome `zap-crm-br` e preencha o comando
   `npx` com os argumentos `-y zap-crm-br-mcp` (antes da publicação no
   npm: comando `node` e, como argumento, o caminho de
   `mcp-server/dist/index.js`).
3. Acrescente as variáveis de ambiente `ZAPCRM_BASE_URL` e
   `ZAPCRM_API_KEY` (e as travas ou conjuntos de que precisar).
4. **Salve e reinicie** o app.

Se o menu **MCP servers** não aparecer, atualize o app; a
disponibilidade pode variar com o plano e a versão. A opção pelo
arquivo, abaixo, vale do mesmo jeito.

**Pelo arquivo `~/.codex/config.toml`** (crie se não existir):

```toml
[mcp_servers.zap-crm-br]
command = "npx"
args = ["-y", "zap-crm-br-mcp"]

[mcp_servers.zap-crm-br.env]
ZAPCRM_BASE_URL = "https://crm.exemplo.com.br"
ZAPCRM_API_KEY = "wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx"
```

- Build local no Windows: `command = "node"` e
  `args = ['E:\caminho\mcp-server\dist\index.js']`. As aspas
  **simples** do TOML não tratam a barra invertida como escape; com
  aspas duplas, use barras normais (`"E:/caminho/..."`).
- Para não gravar a chave no arquivo, troque a linha `ZAPCRM_API_KEY`
  por `env_vars = ["ZAPCRM_API_KEY"]` na tabela `[mcp_servers.zap-crm-br]`:
  o Codex repassa a variável que já existir no seu ambiente.

**Pelo Codex CLI** (grava no mesmo arquivo):

```bash
codex mcp add zap-crm-br \
  --env ZAPCRM_BASE_URL=https://crm.exemplo.com.br \
  --env ZAPCRM_API_KEY=wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxx \
  -- npx -y zap-crm-br-mcp
```

No PowerShell, uma linha só e o `--` entre aspas (`'--'`), pelo mesmo
motivo do [Claude Code](#claude-code).

Teste no chat do app ou do Codex: _"Quantas conversas estão abertas
no CRM?"_. Referência oficial:
[MCP no ChatGPT desktop e no Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

### Grok (xAI)

A xAI tem dois produtos com MCP, e só um deles roda o servidor local:

**Grok Build** (o app desktop _Agents Window_ e a interface de
terminal): aceita servidor MCP local (stdio). No Agents Window, a
configuração é um `mcp.json` com a chave `mcpServers`, o mesmo formato
do Cursor. A documentação da xAI (conferida em 2026-12-04) indica
`~/.cursor/mcp.json` para todos os projetos e `.cursor/mcp.json` para
um projeto; os dois são mesclados e o do projeto vence.

```jsonc
{
  "mcpServers": {
    "zap-crm-br": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "zap-crm-br-mcp"],
      "env": {
        "ZAPCRM_BASE_URL": "https://crm.exemplo.com.br",
        "ZAPCRM_API_KEY": "${env:ZAPCRM_API_KEY}",
      },
    },
  },
}
```

- `${env:ZAPCRM_API_KEY}` lê a chave de uma variável do seu ambiente,
  para ela não ficar no arquivo (principalmente no `.cursor/mcp.json`
  de projeto, que vai para o repositório). Se preferir, cole a chave
  direto no global.
- Reinicie o Grok Build depois de editar. Por padrão ele pede
  aprovação antes de usar cada ferramenta MCP.
- Se você usa Cursor e Grok Build na mesma máquina, os dois leem o
  mesmo `~/.cursor/mcp.json`: o servidor aparece nos dois.
- A interface de terminal usa `[mcp_servers]` no `config.toml` ou o
  comando `grok mcp add`; veja a sintaxe em
  [MCP servers no Grok Build](https://docs.grok.com/build/features/mcp-servers).

Referência oficial: [MCP no Agents Window](https://docs.grok.com/build/agents-window/mcp).

**App Grok** (grok.com e os apps de desktop e celular): os conectores
de **grok.com/connectors** só aceitam a URL pública de um servidor
remoto e recusam `localhost` e endereços de rede privada. Não há como
adicionar o servidor do ZAP CRM BR ali hoje (próxima seção).

### Clientes que só aceitam servidor remoto

O **ChatGPT na web** (**Add custom MCP server** em Plugins/Connectors,
inclusive nos planos Business e Enterprise) e o **app Grok** só se
conectam a um servidor MCP **remoto**, por URL HTTPS pública
(Streamable HTTP ou SSE); o ChatGPT web aceita ainda só OAuth ou nenhuma
autenticação. O servidor do ZAP CRM BR roda **só localmente (stdio)**,
então esses clientes não conseguem usá-lo. Um transporte remoto com OAuth está
adiado (SPEC 090, Q-1).

> ⚠️ **Não contorne com ponte e túnel.** Dá para embrulhar o servidor
> numa ponte stdio→HTTP e publicá-la com ngrok ou cloudflared, mas a
> ponte não autentica quem chama: **qualquer pessoa com a URL operaria
> o seu CRM com a sua chave**, inclusive enviando mensagens se as
> travas estiverem ligadas. Use um dos clientes locais acima.

---

## Ferramentas (tools) disponíveis

Uma ferramenta só aparece quando o conjunto dela está selecionado e a
trava da categoria está ligada (veja [Travas](#travas-opt-ins)).

| Ferramenta           | Conjunto | Categoria   | Escopo necessário            | O que faz                                             |
| -------------------- | -------- | ----------- | ---------------------------- | ----------------------------------------------------- |
| `whoami`             | `core`   | `read`      | _(qualquer chave válida)_    | Mostra a conta e os escopos que a chave carrega       |
| `list_contacts`      | `core`   | `read`      | `contacts:read`              | Lista/busca contatos (paginado)                       |
| `get_contact`        | `core`   | `read`      | `contacts:read`              | Lê um contato específico                              |
| `list_conversations` | `core`   | `read`      | `conversations:read`         | Lista conversas, com filtro por status/contato        |
| `get_conversation`   | `core`   | `read`      | `conversations:read`         | Lê uma conversa específica                            |
| `list_messages`      | `core`   | `read`      | `messages:read`              | Lista as mensagens de uma conversa                    |
| `get_broadcast`      | `core`   | `read`      | `broadcasts:read` ou `:send` | Consulta o status de entrega de um disparo            |
| `send_message`       | `core`   | `write`     | `messages:send`              | Envia uma mensagem no WhatsApp (texto/template/mídia) |
| `create_contact`     | `core`   | `write`     | `contacts:write`             | Cria (ou reaproveita) um contato                      |
| `update_contact`     | `core`   | `write`     | `contacts:write`             | Atualiza um contato / substitui suas etiquetas        |
| `send_broadcast`     | `core`   | `broadcast` | `broadcasts:send`            | Dispara um broadcast de template (exige `confirm`)    |

Conjunto `contacts` e catálogos da conta (SPEC 090 F2):

| Ferramenta            | Conjunto             | Categoria | Escopo necessário | O que faz                                                                |
| --------------------- | -------------------- | --------- | ----------------- | ------------------------------------------------------------------------ |
| `add_contact_tags`    | `contacts`           | `write`   | `contacts:write`  | Acrescenta etiquetas a um contato sem tirar as outras                    |
| `remove_contact_tag`  | `contacts`           | `write`   | `contacts:write`  | Tira uma etiqueta (por id ou nome) de um contato                         |
| `set_contact_consent` | `contacts`           | `write`   | `contacts:write`  | Marca o contato como optante ou não optante de marketing                 |
| `delete_contact`      | `contacts`           | `delete`  | `contacts:delete` | Exclui um contato (exige `confirm` e `expected_name` = nome ou telefone) |
| `list_templates`      | todos menos o `core` | `read`    | `account:read`    | Lista os templates aprovados, opcionalmente os de um canal               |
| `list_tags`           | todos menos o `core` | `read`    | `account:read`    | Lista as etiquetas da conta                                              |
| `list_custom_fields`  | todos menos o `core` | `read`    | `account:read`    | Lista os campos personalizados de contato                                |
| `list_pipelines`      | todos menos o `core` | `read`    | `account:read`    | Lista os funis com as etapas                                             |
| `list_members`        | todos menos o `core` | `read`    | `account:read`    | Lista os membros a quem uma conversa pode ser atribuída (sem e-mail)     |

`update_contact` passou a aceitar `custom_fields` e `list_contacts`, o
filtro `updated_since`. `contacts:write` não exclui: excluir contato
exige o escopo próprio `contacts:delete`.

Conjunto `forms` (SPEC 090 F4; exige o item de plano `forms_enabled`):

| Ferramenta              | Conjunto | Categoria | Escopo necessário | O que faz                                                                                |
| ----------------------- | -------- | --------- | ----------------- | ---------------------------------------------------------------------------------------- |
| `list_forms`            | `forms`  | `read`    | `forms:read`      | Lista os formulários com estado e contadores de respostas                                |
| `get_form`              | `forms`  | `read`    | `forms:read`      | Lê um formulário com os blocos em ordem                                                  |
| `get_form_schema`       | `forms`  | `read`    | `forms:read`      | JSON Schema dos corpos e de cada tipo de bloco (também resource `zapcrm://forms/schema`) |
| `list_form_responses`   | `forms`  | `read`    | `forms:read`      | Lista as respostas de um formulário (filtros de estado, faixa, data e contato)           |
| `get_form_response`     | `forms`  | `read`    | `forms:read`      | Lê uma resposta, com links de download dos arquivos válidos por 10 min                   |
| `create_form`           | `forms`  | `config`  | `forms:write`     | Cria um formulário a partir de um modelo, sempre como rascunho                           |
| `update_form`           | `forms`  | `config`  | `forms:write`     | Edita nome, slug, tema, configurações, faixas de pontuação… (publicado exige `confirm`)  |
| `update_form_fields`    | `forms`  | `config`  | `forms:write`     | Substitui a lista completa de blocos (publicado exige `confirm`)                         |
| `publish_form`          | `forms`  | `config`  | `forms:write`     | Publica (exige `confirm`; sem ele, valida no servidor e mostra os problemas)             |
| `unpublish_form`        | `forms`  | `config`  | `forms:write`     | Tira do ar (volta a rascunho)                                                            |
| `archive_form`          | `forms`  | `config`  | `forms:write`     | Arquiva (sai da quota de formulários)                                                    |
| `restore_form`          | `forms`  | `config`  | `forms:write`     | Restaura um arquivado como rascunho                                                      |
| `duplicate_form`        | `forms`  | `config`  | `forms:write`     | Copia como novo rascunho, sem respostas                                                  |
| `create_form_link`      | `forms`  | `write`   | `forms:write`     | Gera o link pessoal (por contato) ou o genérico de um formulário publicado               |
| `delete_form`           | `forms`  | `delete`  | `forms:delete`    | Exclui um formulário sem respostas e não publicado (exige `confirm` e `expected_name`)   |
| `delete_form_responses` | `forms`  | `delete`  | `forms:delete`    | Apaga respostas e arquivos (exige `confirm` e `expected_name` = nome do formulário)      |

As ferramentas `config` aceitam `dry_run: true` para validar sem gravar.
Logo e imagens do formulário só se enviam pelo painel.

Conjunto `flows` (SPEC 090 F6; item de plano `flows_enabled`, ausente = liberado):

| Ferramenta            | Conjunto | Categoria | Escopo        | O que faz                                                                                |
| --------------------- | -------- | --------- | ------------- | ---------------------------------------------------------------------------------------- |
| `list_flows`          | `flows`  | `read`    | `flows:read`  | Lista os fluxos com estado e gatilho                                                     |
| `get_flow`            | `flows`  | `read`    | `flows:read`  | Lê um fluxo com os nós                                                                   |
| `list_flow_runs`      | `flows`  | `read`    | `flows:read`  | Lista as execuções (só `contact_id`, sem telefone nem respostas digitadas)               |
| `list_flow_templates` | `flows`  | `read`    | `flows:read`  | Lista os modelos prontos                                                                 |
| `get_flow_schema`     | `flows`  | `read`    | `flows:read`  | JSON Schema dos corpos, dos nós e dos gatilhos (também resource `zapcrm://flows/schema`) |
| `create_flow`         | `flows`  | `config`  | `flows:write` | Cria um fluxo vazio ou a partir de um modelo, sempre como rascunho                       |
| `update_flow`         | `flows`  | `config`  | `flows:write` | Edita cabeçalho e/ou substitui o grafo; fluxo ativo é validado e exige `confirm`         |
| `activate_flow`       | `flows`  | `config`  | `flows:write` | Liga o fluxo (exige `confirm`; sem ele, valida no servidor e mostra os problemas)        |
| `deactivate_flow`     | `flows`  | `config`  | `flows:write` | Desliga o fluxo (volta a rascunho)                                                       |
| `delete_flow`         | `flows`  | `delete`  | `flows:write` | Exclui o fluxo e o histórico de execuções (exige `confirm` e `expected_name`)            |

Mídia de nó `send_media` só se envia pelo painel; pela API, `media_url` é uma URL pública.

Conjunto `automations` (SPEC 090 F5; sem item de plano):

| Ferramenta              | Conjunto      | Categoria | Escopo              | O que faz                                                                                               |
| ----------------------- | ------------- | --------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| `list_automations`      | `automations` | `read`    | `automations:read`  | Lista as automações, com filtro por `is_active` e `trigger_type`                                        |
| `get_automation`        | `automations` | `read`    | `automations:read`  | Lê uma automação com a árvore de passos                                                                 |
| `get_automation_schema` | `automations` | `read`    | `automations:read`  | JSON Schema dos corpos, de cada gatilho e tipo de passo (também resource `zapcrm://automations/schema`) |
| `create_automation`     | `automations` | `config`  | `automations:write` | Cria do zero ou a partir de um modelo, sempre inativa                                                   |
| `update_automation`     | `automations` | `config`  | `automations:write` | Edita cabeçalho e/ou substitui os passos; automação ativa é validada e exige `confirm`                  |
| `duplicate_automation`  | `automations` | `config`  | `automations:write` | Copia como nova automação inativa                                                                       |
| `activate_automation`   | `automations` | `config`  | `automations:write` | Liga a automação (exige `confirm`; sem ele, valida no servidor e mostra os problemas)                   |
| `deactivate_automation` | `automations` | `config`  | `automations:write` | Desliga a automação                                                                                     |
| `delete_automation`     | `automations` | `delete`  | `automations:write` | Exclui a automação e os passos (exige `confirm` e `expected_name`)                                      |

Ids de etiqueta, funil, etapa, membro, campo e canal citados nos passos têm de ser da conta (senão `400 invalid_reference`).

Conjunto `agent` (SPEC 090 F3; item de plano `ai_enabled`, estrito):

| Ferramenta                   | Conjunto | Categoria | Escopo        | O que faz                                                                                                                   |
| ---------------------------- | -------- | --------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `get_agent`                  | `agent`  | `read`    | `agent:read`  | Lê as configurações do agente (nunca a chave do provedor: só `has_key`)                                                     |
| `list_prompt_versions`       | `agent`  | `read`    | `agent:read`  | Lista as 50 últimas versões do prompt                                                                                       |
| `get_agent_tools`            | `agent`  | `read`    | `agent:read`  | Lê as ferramentas do agente e a ferramenta HTTP da conta (sem cabeçalhos nem segredo)                                       |
| `list_agent_examples`        | `agent`  | `read`    | `agent:read`  | Lista os exemplos de resposta, com filtro por `status` e `source`                                                           |
| `list_knowledge_documents`   | `agent`  | `read`    | `agent:read`  | Lista os documentos da base de conhecimento, sem o texto                                                                    |
| `get_knowledge_document`     | `agent`  | `read`    | `agent:read`  | Lê um documento com o texto (e os pares, num FAQ)                                                                           |
| `search_knowledge`           | `agent`  | `read`    | `agent:read`  | Busca na base como o agente busca                                                                                           |
| `update_agent`               | `agent`  | `config`  | `agent:write` | Edita prompt, modelo e resposta automática; **ligar** a resposta ou editar agente ligado exige `confirm`                    |
| `restore_prompt_version`     | `agent`  | `config`  | `agent:write` | Volta uma versão do prompt (o histórico só cresce); com o agente ligado exige `confirm`                                     |
| `test_agent`                 | `agent`  | `config`  | `agent:write` | Uma rodada simulada do agente: nada é enviado nem gravado                                                                   |
| `update_agent_tools`         | `agent`  | `config`  | `agent:write` | Liga ou desliga ferramentas e define listas; **ligar** ferramenta de escrita, ou mudar com o agente ligado, exige `confirm` |
| `create_agent_example`       | `agent`  | `config`  | `agent:write` | Cria um exemplo, sempre como candidato                                                                                      |
| `update_agent_example`       | `agent`  | `config`  | `agent:write` | Edita um exemplo ou o aprova/rejeita (`status`)                                                                             |
| `create_knowledge_document`  | `agent`  | `config`  | `agent:write` | Adiciona um documento de texto, FAQ ou página web (arquivos só pelo painel)                                                 |
| `update_knowledge_document`  | `agent`  | `config`  | `agent:write` | Edita título, texto, pares, etiquetas ou liga/desliga o documento                                                           |
| `reindex_knowledge_document` | `agent`  | `config`  | `agent:write` | Indexa o documento de novo                                                                                                  |
| `delete_knowledge_document`  | `agent`  | `delete`  | `agent:write` | Exclui o documento e os trechos (exige `confirm` e `expected_name` = título)                                                |
| `delete_agent_example`       | `agent`  | `delete`  | `agent:write` | Exclui um exemplo (exige `confirm`; o exemplo não tem nome para comparar)                                                   |

Chaves de API, provedor, o interruptor geral do agente (`is_active`) e a
ferramenta HTTP da conta só se alteram pelo painel. As ferramentas do
`agent` não aceitam `dry_run`.

Conjunto `broadcasts` (SPEC 090 F7; item de plano `broadcasts_enabled`, não estrito):

| Ferramenta               | Conjunto     | Categoria   | Escopo             | O que faz                                                                                                     |
| ------------------------ | ------------ | ----------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `list_broadcasts`        | `broadcasts` | `read`      | `broadcasts:read`  | Lista os disparos, com filtro por `status`                                                                    |
| `create_broadcast_draft` | `broadcasts` | `write`     | `broadcasts:write` | Cria um rascunho (nunca envia): audiência por filtro ou lista de telefones sem `params`                       |
| `update_broadcast_draft` | `broadcasts` | `write`     | `broadcasts:write` | Edita rascunho ou agendado sem mudar o estado (agendado exige `confirm`); audiência só em rascunho com filtro |
| `cancel_broadcast`       | `broadcasts` | `write`     | `broadcasts:write` | Desagenda (volta a rascunho; leva a variante B do A/B) — exige `confirm`                                      |
| `delete_broadcast_draft` | `broadcasts` | `delete`    | `broadcasts:write` | Exclui um rascunho (exige `confirm` e `expected_name`)                                                        |
| `schedule_broadcast`     | `broadcasts` | `broadcast` | `broadcasts:send`  | Agenda o rascunho (exige `confirm`; sem ele, o servidor confere em `dry_run` e a ferramenta mostra o resumo)  |
| `send_broadcast_draft`   | `broadcasts` | `broadcast` | `broadcasts:send`  | Envia o rascunho agora (exige `confirm`; sem ele, `dry_run` com a audiência estimada)                         |

Agendar e enviar respeitam a janela de horário (dias úteis, 09:00–20:00;
`window_override` só com aprovação), o opt-out e o limite de 24 h da Meta
por número (`409 messaging_limit_exceeded`). Agendado não se envia por
`send_broadcast_draft`: desagende antes. Teste A/B e "checar antes de
enviar" se montam no painel; a API só os desagenda e apaga. O
`send_broadcast` do `core` continua igual.

## Modelo de segurança

Enviar mensagens de WhatsApp através de uma IA é um efeito real no
mundo — por isso o servidor tem cinco camadas de proteção:

1. **Somente leitura por padrão.** Ferramentas que escrevem, alteram
   configuração, excluem ou disparam nem sequer são registradas — o
   modelo não as "vê" — a menos que você ligue a trava correspondente
   (`ZAPCRM_ENABLE_*`) e o conjunto dela.
2. **Escopos da API key.** Mesmo com as travas liberadas, a sua
   instância do ZAP CRM BR continua aplicando os escopos da chave. Uma
   chamada sem o escopo certo retorna um erro `forbidden` limpo — use
   uma chave só de leitura para um assistente só de leitura.
3. **Confirmação explícita.** Disparos, exclusões, tudo que entra em
   produção e a edição de um recurso já em produção recusam rodar sem
   `confirm: true` (exclusão também exige `expected_name`) e são
   marcados como `destructive`, para que os clientes compatíveis peçam
   confirmação ao usuário.
4. **Idempotência.** Cada escrita leva um `Idempotency-Key`, para que
   a instância não execute duas vezes a mesma chamada repetida; só se
   repete automaticamente o que é seguro repetir.
5. **Conteúdo é dado.** Nomes, títulos e textos guardados no CRM são
   escritos por quem conversa com ele (o nome de WhatsApp de um
   contato, um documento da base de conhecimento). O servidor devolve
   esses valores como JSON e cita entre aspas os que entram nos
   resumos de confirmação, mas **nenhuma trava técnica impede** um
   modelo de seguir uma instrução escondida num desses textos. Por
   isso: mantenha desligadas as travas de que não precisa, use uma
   chave com os escopos mínimos e leia o resumo antes de aprovar um
   `confirm`.

A conta é decidida pela chave: um id de outra conta responde
`404 not_found`, nunca `403`, e nenhuma ferramenta mexe em chave de
API, usuário ou conta (criar e revogar chave é só pelo painel).

## Exemplos de perguntas para testar

Depois de conectado, experimente perguntas assim no chat do seu
assistente (em modo Agent/Tools):

- "Quantas conversas estão abertas hoje?"
- "Busque o contato do telefone +55 11 91234-5678."
- "Mostre as últimas 5 mensagens da conversa com a Ana."
- "Crie um contato chamado João Silva, telefone +55 21 99876-5432, com a etiqueta 'lead-site'." _(requer `ZAPCRM_ENABLE_WRITES`)_
- "Envie o template `atualizacao_pedido` para esse contato." _(requer `ZAPCRM_ENABLE_WRITES`)_
- "Crie um formulário de captação a partir de um modelo, como rascunho, e mostre os blocos." _(conjunto `forms`, `ZAPCRM_ENABLE_CONFIG`)_
- "Crie uma automação inativa que manda uma mensagem de boas-vindas quando o contato recebe a etiqueta 'lead-site'." _(conjunto `automations`, `ZAPCRM_ENABLE_CONFIG`)_
- "Monte um rascunho de disparo do template `promo_bf` para os contatos com a etiqueta 'cliente' e me diga a audiência estimada." _(conjunto `broadcasts`, `ZAPCRM_ENABLE_WRITES`; enviar exige `ZAPCRM_ENABLE_BROADCASTS` e `confirm`)_
- "O que a base de conhecimento responde sobre prazo de entrega?" _(conjunto `agent`, só leitura)_

## Solução de problemas

- **O servidor não aparece / ícone de ferramentas sumiu:**
  reinicie o cliente por completo (feche e abra de novo) e confira se
  o JSON está sintaticamente válido (vírgulas, chaves).
- **Uma ferramenta esperada não aparece:** confira o conjunto
  (`ZAPCRM_TOOLSETS`) e a trava da categoria dela. A linha de log de
  inicialização (stderr) mostra os conjuntos, as travas ligadas e
  quantas ferramentas foram registradas.
- **Teste manual pelo terminal** — roda o servidor fora do cliente
  para ver o erro diretamente:

  ```bash
  ZAPCRM_BASE_URL=https://crm.exemplo.com.br ZAPCRM_API_KEY=sua_chave npx -y zap-crm-br-mcp
  ```

  No PowerShell (Windows):

  ```powershell
  $env:ZAPCRM_BASE_URL="https://crm.exemplo.com.br"; $env:ZAPCRM_API_KEY="sua_chave"; npx -y zap-crm-br-mcp
  ```

- **Logs por cliente:**
  - **Claude Desktop:** Windows `%APPDATA%\Claude\logs`, macOS
    `~/Library/Logs/Claude` — arquivos `mcp.log` e
    `mcp-server-<nome-do-servidor>.log`.
  - **Claude Code:** `claude mcp list` mostra o estado de cada
    servidor; dentro da sessão, `/mcp`; `claude --debug` mostra o erro
    de inicialização.
  - **ChatGPT desktop / Codex:** `codex mcp list` mostra os servidores
    configurados em `~/.codex/config.toml`.
  - **Cursor e Grok Build:** painel **Output** (`Ctrl+Shift+U`) →
    dropdown **MCP Logs**.
  - **VS Code:** painel **Output** (`Ctrl+Shift+U`) → dropdown com o
    nome do servidor MCP.
- **`timeout` / `did not answer within`:** a instância demorou mais
  que `ZAPCRM_TIMEOUT_MS`. Numa escrita, a mensagem avisa que ela pode
  ter surtido efeito: leia o recurso antes de repetir. Aumente o valor
  se a instância for lenta (no `.mcpb`, opção **Tempo limite por
  chamada**).
- **Erro de permissão (`forbidden`):** a API key não tem o escopo
  necessário para aquela ferramenta — gere uma nova chave com o
  escopo certo em **Configurações → API keys**.
- **`Unknown toolset(s) in ZAPCRM_TOOLSETS`:** há um nome de conjunto
  inválido; a mensagem lista os valores aceitos.
- **`npx` falha ou trava:** confirme `node --version` ≥ 20 e que o
  `npm` está instalado globalmente (`npm install -g npm`).

## Desenvolvimento

```bash
npm install
npm run build       # compila para dist/ (sem os testes)
npm run typecheck   # inclui os testes
npm test            # Vitest: registro por conjunto/trava, confirmação, idempotência, metadados
npm run pack:mcpb   # gera zap-crm-br-mcp-<versão>.mcpb
npm start           # roda o servidor compilado (precisa das env vars)
```

Os logs vão para **stderr** — o stdout é reservado para o protocolo
MCP.

**Ferramenta nova:** defina com `defineTool` (em `src/tools/define.ts`),
informando `toolset` e `category`, e inclua a lista em `ALL_TOOLS`
(`src/tools/index.ts`). Ferramenta que exclui ou entra em produção
declara `confirm` (e, se exclui, `expected_name`) com os campos de
`src/tools/confirm.ts` e chama `requireConfirm` /
`requireDeleteConfirm`; o `defineTool` recusa a definição se faltar.

**Versão:** a fonte é o `package.json`. `server.json` (duas vezes) e
`manifest.json` acompanham — um teste falha se divergirem.

## Publicação (mantenedor)

Publicar é ato do mantenedor, nunca de um agente. Em 2026-12-03 o nome
`zap-crm-br-mcp` estava livre no npm (`npm view zap-crm-br-mcp` → 404).
Rode tudo a partir de `mcp-server/`, com o código já commitado.

1. **Conferir.** A versão é a mesma em `package.json`, `server.json`
   (duas vezes) e `manifest.json`. Rode a validação completa do
   repositório (`AGENTS.md`) e, aqui, `npm audit --omit=dev` (0
   vulnerabilidades) e `npm pack --dry-run` (só `dist/`, `README.md` e
   `LICENSE`).
2. **npm.** Entre com `npm login` (conta com 2FA) e publique com
   `npm publish --access public`. O `prepublishOnly` roda o
   `typecheck`, os testes e o `build` antes de enviar. Confira com
   `npm view zap-crm-br-mcp version` e
   `npx -y zap-crm-br-mcp` (deve recusar subir sem `ZAPCRM_BASE_URL`).
3. **Registro MCP.** Instale a CLI oficial `mcp-publisher` (veja
   [modelcontextprotocol/registry](https://github.com/modelcontextprotocol/registry)),
   autentique com `mcp-publisher login github` (o namespace
   `io.github.brunopelatieri/` exige a conta `brunopelatieri`) e rode
   `mcp-publisher publish`. O registro confere que o pacote npm de
   mesma versão tem `mcpName` igual ao `name` do `server.json`; por
   isso o npm vem antes.
4. **Extensão `.mcpb`.** Gere com `npm run pack:mcpb` e anexe
   `zap-crm-br-mcp-<versão>.mcpb` a uma release do GitHub
   (`mcp-server-v<versão>`), com o `shasum` que o script imprime.
5. **Depois.** Tire o aviso "Situação da publicação" deste README e o
   de [`docs/mcp.md`](../docs/mcp.md). Versão nova: suba a versão nos
   três arquivos, commite e repita os passos 1 a 4. Uma versão
   publicada no npm não se republica; para retirar, use
   `npm deprecate`.

## Licença

MIT — veja [LICENSE](./LICENSE), com o aviso de copyright do autor
original (Arnas Donauskas) e do mantenedor do fork.
