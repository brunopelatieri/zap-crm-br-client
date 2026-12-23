# Fontes: 32-templates

Etiquetas sugeridas: templates, modelo de mensagem, aprovacao meta, categorias, variaveis

## Evidências

- Tela, formulário, limites de caracteres e botões, ações por status, exclusão: src/components/settings/template-manager.tsx (chaves Settings.templates).
- Lista filtrada por user_id: template-manager.tsx (perto da linha 343) e settings-overview.tsx (linhas 95 a 110). Seletores de envio usam toda a conta: src/hooks/use-channel-templates.ts e src/components/inbox/template-picker.tsx.
- Sync grava user_id de quem sincronizou e não apaga linhas locais: src/app/api/whatsapp/templates/sync/route.ts (perto da linha 255).
- Validações do servidor: src/lib/whatsapp/template-validators.ts. Estados editáveis: src/app/api/whatsapp/templates/[id]/route.ts.
- Status da Meta: src/lib/whatsapp/template-status-normalize.ts; webhook: src/lib/whatsapp/template-webhook.ts.
- AUTHENTICATION bloqueado na criação: template-manager.tsx e rota submit.

## Pendências do mantenedor

- Orientação oficial sobre escolher Marketing x Utility e efeito no custo (o texto dá só a orientação geral e remete à Meta).
- Como recuperar template Desativado e como reescrever rejeitado (regra da Meta).
- Prazo a partir do qual "Pendente" deve virar chamado.

## Bugs e textos errados na tela

- A lista de templates e a contagem da visão geral filtram pelo usuário atual: colega não vê os templates da conta, e sincronizar muda o dono das linhas.
- Rotas de template (enviar, editar, excluir, sincronizar) não checam o papel; a credencial é lida por service_role. Atendente ou Visualizador conseguem criar, editar ou excluir template na Meta (a gravação local falha por RLS).
- "Novo template" aparece para todos os papéis.
- Rascunho não tem botão de editar ou reenviar.
- O aviso de exclusão local cita "wacrm".
- As instruções de webhook não pedem os campos de template.
