# Fontes: 13-atribuicao-e-quadro

Etiquetas sugeridas: atribuição, fila, quadro, transferência, IA, supervisão

## Evidência das afirmações não óbvias

- Reivindicar atômico e reatribuir só admin+: supabase/migrations/039_conversation_assignment.sql (claim_conversation, reassign_conversation); src/app/api/inbox (rotas claim/assign).
- Atendente vê só o próprio nome na lista: message-thread.tsx:1337 e 1525-1580.
- Aviso de atribuição ignora autoatribuição: supabase/migrations/057_notification_text_ptbr.sql.
- Presença: src/lib/presence.ts (away 5 min/aba escondida; offline 75 s); cores: presence-dot.tsx:8-10.
- Quadro: colunas e status open/pending, 50 por coluna: src/lib/inbox/assignment-board.ts; cartão: assignment-board/conversation-card.tsx; menu "Mover para".
- "Rodízio" não alterna (pega o primeiro perfil elegível, sem ordem): src/lib/automations/engine.ts:759-772.
- Fluxo "Transferir para atendente" põe status pending: src/lib/flows/engine.ts:596-650.
- IA: ai-thread-banner.tsx; src/app/api/ai/autoreply/[conversationId]/route.ts (retomar zera contagem e desatribui); src/lib/ai/auto-reply.ts:120-160 e 205-260 (handoff não muda status).
- Resposta humana pausa o fluxo ativo: src/lib/whatsapp/send-message.ts.

## Pendências do mantenedor

- "Rodízio" não é rodízio: decidir se corrige ou remove a opção (a base avisa que não alterna).
- Distribuição automática por presença/carga: não existe; confirmar se há planos antes de o suporte prometer.
- Banner de IA é carregado por conta até recarregar a página: mudar configuração exige recarregar.

## Bugs e textos errados na tela

- "Rodízio" sempre atribui à mesma pessoa.
- Depois do "Transferir para atendente" do fluxo, a conversa some do filtro padrão "Abertas".
- Textos de presença em inglês ("Online — active now", "Away — idle", "Offline — last seen").
- "Settings → AI Assistant" não existe no menu; a descrição de "Configuração do agente" ainda diz "wacrm" (Settings.aiConfig.description).
