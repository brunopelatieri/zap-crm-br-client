# Fontes: 11-caixa-de-entrada-mensagens

Etiquetas sugeridas: caixa de entrada, mensagens, anexos, áudio, apagar, exportar, IA

## Evidência das afirmações não óbvias

- Enter envia, Shift+Enter quebra linha; menus de anexo e "Mais"; áudio só gravado; um anexo por vez; sem colar nem arrastar (sem onPaste/onDrop): src/components/inbox/message-composer.tsx.
- Limites de anexo (5 MB foto, 16 MB vídeo/áudio/documento): src/lib/storage/upload-media.ts (MEDIA_MAX_BYTES_BY_KIND); legenda 1024: message-composer.tsx:68 e src/lib/whatsapp/send-message.ts:235-244.
- 60 envios por minuto; "quem responde assume" só quando sem dono: src/app/api/whatsapp/send/route.ts (RATE_LIMITS.send em src/lib/rate-limit.ts:127).
- Capacidades por canal: src/lib/channels/capabilities.ts.
- Respostas rápidas: criação agent+ (src/app/api/quick-replies/route.ts:34); interativas escondidas no QRCode: quick-reply-picker.tsx.
- Seis reações e remoção ao repetir: message-actions.tsx e message-reactions.tsx.
- Favoritar protege da retenção: Inbox.bubble.favorited.
- Limites de interativas: src/lib/whatsapp/meta-api.ts:885-895.
- Apagar: src/lib/messages/delete.ts (planDeletion) e rota; 30/min (msgDelete); excluir do sistema só admin+.
- Reenviar (template abre o seletor, texto no campo, mídia reaproveitada; sem localização e interativa): message-thread.tsx:1209-1249.
- Ícones de status: message-bubble.tsx:75-100.
- Rascunho de IA: src/app/api/ai/draft/route.ts (requireRole agent, plano, config, mensagens; 20/min por usuário, 60/min por conta); toasts em message-composer.tsx:430-471.
- Exportação: src/app/api/inbox/conversations/[id]/export/route.ts (agent+, 3 por 10 min, 10.000 mensagens, 500 arquivos, 100 MB, 50 MB por arquivo).
- Sem encaminhar, agendar, editar mensagem: busca sem resultado; capabilities editMessage=false.

## Pendências do mantenedor

- Confirmação de leitura para o contato: o app não envia "visto" ao abrir a conversa (nenhuma chamada encontrada); no QRCode há a opção avançada readMessages da instância. Decidir como explicar ao cliente.
- Prazo da Meta/WhatsApp para revogar mensagem no QRCode: a base cita só o aviso de 48 h da tela.
- Traduzir os avisos em inglês; enquanto isso a base os cita em inglês (atualizar quando mudarem).
- Comportamento de cobrança das mensagens da Meta (preço) não é tratado aqui.

## Bugs e textos errados na tela

- Toasts em inglês fixo: "Failed to send", "Failed to send template", "Reaction failed", tamanho/upload/microfone/gravação e rascunho de IA.
- Aviso de IA não configurada aponta "Settings → AI Assistant"; o menu real é "Agentes de IA".
- Botão de IA aparece mesmo sem plano ou configuração.
- Autor na citação em rascunho mostra "You"/"Customer" (message-thread.tsx:1002-1012).
- Balões da equipe mostram o nome do responsável ATUAL, não de quem enviou (message-thread.tsx:1019-1028).
- Erros de validação da mensagem interativa em inglês.
