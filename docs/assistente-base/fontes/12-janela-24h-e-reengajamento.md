# Fontes: 12-janela-24h-e-reengajamento

Etiquetas sugeridas: janela de 24 horas, template, reengajamento, canais, automações

## Evidência das afirmações não óbvias

- 24 h a partir da última mensagem do cliente; sem mensagem do cliente = fechada: src/lib/whatsapp/session-window.ts; message-thread.tsx:270-325 (indicador; some em canal sem janela).
- Janela só no canal oficial: src/lib/channels/capabilities.ts (sessionWindow24h).
- Bloqueios do compositor e botões do aviso: message-composer.tsx:316, 812-840, 1072-1076.
- O envio pela inbox não valida a janela no servidor: a recusa vem da Meta (src/lib/whatsapp/send-message.ts).
- Templates só APPROVED e da WABA do canal; sem variáveis envia no clique; {{1}} do corpo pré-preenchido: template-picker.tsx.
- Transferência (só texto, destino conectado, janela se destino oficial, opt-out bloqueia, cota fria QRCode): src/lib/channels/transfer.ts, src/app/api/inbox/conversations/transfer/route.ts, transfer-channel-dialog.tsx, contact-sidebar.tsx.
- Iniciar conversa: contact-detail-view.tsx:105, 475 (find-or-create por contact_id com template).
- Reengajamento: src/lib/automations/window-scan.ts; rótulos Automations.builder.* e Automations.logs.window.*.

## Pendências do mantenedor

- Preço dos templates e das conversas cobradas pela Meta: a base só diz "pode ser cobrado".
- Reengajamento depende do agendador de cron do servidor; se ele parar, nada dispara e o cliente não vê erro. Definir texto de suporte.
- Não há na tela como iniciar conversa QRCode de texto livre com contato novo (só API/automação). Confirmar se é intencional.
- Limites de automações por plano são tratados por outra área.

## Bugs e textos errados na tela

- Template sem variáveis é enviado no clique, sem confirmação.
- Rótulos do seletor de template "Header {{1}}", "Body {{n}}" e "URL button ... value for" em inglês fixo.
- Recusa da Meta fora da janela chega como "Meta API error" em inglês.
