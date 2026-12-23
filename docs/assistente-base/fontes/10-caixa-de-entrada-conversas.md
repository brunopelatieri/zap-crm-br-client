# Fontes: 10-caixa-de-entrada-conversas

Etiquetas sugeridas: caixa de entrada, conversas, atendimento, filtros, contatos

## Evidência das afirmações não óbvias

- Abas e padrão "Fila": src/lib/inbox/tabs.ts (DEFAULT_TAB='open'; board minRole admin).
- Visibilidade por papel: supabase/migrations/039_conversation_assignment.sql (RLS); src/app/(dashboard)/inbox/page.tsx:1301 (aviso do Leitor).
- Filtro de status padrão "Abertas" nas abas Chat e Fila, mantido só em memória: src/hooks/use-inbox-tabs.ts.
- Um filtro por vez (status é valor único): src/components/inbox/conversation-list.tsx:233-250.
- Mensagem recebida NÃO muda o status: src/lib/channels/ingest.ts:326-337 (update só de last_message, unread_count); nenhum gatilho em supabase/migrations altera status.
- Busca em nome, telefone e última mensagem: conversation-list.tsx:217-225.
- Etiquetas em OU; empresa só das conversas carregadas: src/lib/inbox/conversations.ts.
- Seletor de canal só com mais de um canal: conversation-list.tsx:386.
- Zera não lidas ao abrir: message-thread.tsx:527-551 (RLS exige agent para gravar).
- Ponto de não lidas no menu: src/components/layout/sidebar.tsx:258-295.
- Status da conversa e toast de recusa: message-thread.tsx:765-790.
- Etiquetas: criar admin+, atribuir agent+: tag-picker-dialog.tsx; 017_account_sharing.sql:520-526.
- Notas: inserir/editar/apagar agent+: 017_account_sharing.sql:440-442; exclusão existe na ficha do contato (Contacts.detailView.toastNoteDeleted).
- Negócio pela conversa (agent+): contact-sidebar.tsx:159-162; deal-picker-dialog.tsx.
- Ver como, admin+ e só na aba Chat: inbox/page.tsx:1205; view-as-selector.tsx.
- Responder como admin não toma a conversa: src/app/api/whatsapp/send/route.ts (só reivindica se sem dono).
- Aba Contatos (25 por página; recorte do atendente é só ergonomia): contacts-directory.tsx.
- Quadro e nota mais recente no card: assignment-board/conversation-card.tsx.
- Sem arquivar, fixar, marcar como não lida, excluir conversa: busca sem resultado em src/components/inbox e inbox/page.tsx.

## Pendências do mantenedor

- Grupos de WhatsApp no canal QRCode: existe a opção avançada "ignorar grupos" (src/lib/evolution/instances.ts:896). Definir se atendimento de grupo é suportado; a base só afirma que não se cria grupo.
- Reabrir automaticamente conversa encerrada quando o cliente responde: hoje não acontece. Confirmar se é intencional.
- O filtro de contatos do atendente não é isolamento (SPEC 042): a base não promete sigilo de contatos entre atendentes. Confirmar o texto comercial.

## Bugs e textos errados na tela

- Cliente que responde numa conversa "Encerrada" fica escondido pelo filtro padrão "Abertas" (possível perda de atendimento).
- Ponto colorido da lista tem dica em inglês cru ("open", "pending", "closed"): conversation-list.tsx.
- Papel chamado "Leitor" no aviso da aba Chat e no seletor de etiqueta, mas "Visualizador" no menu e em Membros.
- Aviso "Enviar uma mensagem vai atribuí-la a você" é falso quando a conversa já é de outro atendente (a rota de envio só reivindica conversa sem dono).
