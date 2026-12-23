# Fontes: 55-mcp-e-n8n

Etiquetas sugeridas: mcp, claude desktop, n8n, integração, automação externa

## Evidências

- Conjuntos, travas, confirmação, clientes aceitos e não aceitos: `docs/mcp.md` (só o conjunto de conta; `docs/mcp-platform.md` não foi usado).
- Pacote ainda não publicado e Node 20+: `docs/mcp.md` "Instalação", `mcp-server/README.md` "Pré-requisitos", `mcp-server/package.json:32-33`.
- Nomes das opções da extensão: `mcp-server/manifest.json` (`user_config`).
- n8n: o workflow de `n8n_automation/` fala direto com o banco usando chave de serviço (`n8n_automation/README.md`); a base não o recomenda ao cliente e orienta a API pública.
- Passo de automação "Enviar webhook": `Automations.builder.steps.send_webhook`.

## Pendências do mantenedor

- Publicar o pacote do MCP (ou definir como o cliente recebe o arquivo de extensão). Enquanto isso, a instalação depende do suporte.
- Decidir se há serviço de instalação do MCP e do n8n, e se é pago.
- Atualizar ou retirar o workflow de n8n que usa chave de serviço, para não ser copiado por clientes.

## Bugs e textos errados

- `docs/mcp.md` e `mcp-server/README.md` mandam criar a chave em "Configurações → API keys"; na tela o nome é "Chaves de API".
- `n8n_automation/README.md` publica o endereço e o identificador de um fluxo real do mantenedor.
