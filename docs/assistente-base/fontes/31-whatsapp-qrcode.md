# Fontes: 31-whatsapp-qrcode

Etiquetas sugeridas: whatsapp qrcode, instancia, pareamento, envio frio, canal nao oficial

## Evidências

- Tela, botões por status, "Excluir" sempre visível para admin (inclusive em canal removido): src/components/settings/whatsapp-qrcode-config.tsx.
- QR com validade de 60 s, abas QR e pareamento, telefone com 10 dígitos ou mais, fechamento ao conectar: mesmo arquivo, diálogo de conexão.
- Limite de instâncias (plano, teto antigo por conta e teto do deployment): src/lib/evolution/instances.ts (getInstanceLimitStatus, InstanceLimitReachedError), src/lib/evolution/limits.ts.
- Exclusão (canal vira disabled, instância apagada, conversas preservadas) e readoção pelo telefone: src/lib/evolution/instances.ts (deleteEvolutionInstance, bindChannelToPhone).
- Capacidades do canal (sem template, botões, disparo, janela 24h; áudio como anexo): src/lib/channels/capabilities.ts.
- Envio frio (24 h de silêncio, 12/h, 60/dia, 45 s, aquecimento 14 dias): src/lib/channels/cold-send-limit.ts.
- Humano na caixa de entrada não é bloqueado; API recebe 429: src/lib/whatsapp/send-message.ts (perto da linha 361). Automação/fluxo/IA: ColdSendLimitError em src/lib/channels/send.ts (perto da linha 764) e passo "skipped" em src/lib/automations/engine.ts (661, 1329).
- Mensagens de grupo ignoradas (só JID de telefone ou LID): src/lib/evolution (parseJid) e src/app/api/channels/evolution/webhook.
- Triagem de importados, só admin: src/app/api/evolution/harvested/promote e ignore.
- Janela de coleta 0h–6h, configurável pela plataforma: src/app/api/contacts/harvest/cron/route.ts.

## Pendências do mantenedor

- Os limites de envio frio e de checagem podem ser alterados pela plataforma por conta ou instância; o texto cita só o padrão de fábrica.
- Definir se o suporte orienta algo em caso de banimento (o texto diz que não há o que o suporte do ZAP CRM BR faça).
- Confirmar o canal de suporte e o que o cliente deve enviar.
- Mensagens de grupo: confirmar em produção que nenhum evento de grupo vira conversa.

## Bugs e textos errados na tela

- A tela "não configurado" mostra nomes de variáveis de ambiente ao cliente.
- A descrição da tela diz "Independente da conexão oficial da Meta acima", mas o oficial fica em outra aba.
- Erros da rota de instâncias chegam em inglês (limite, rate limit, Evolution API error).
