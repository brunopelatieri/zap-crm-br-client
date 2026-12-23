# Bugs e textos errados achados ao escrever a base (2026-12-23)

**Não carregar na base.** Nada aqui foi corrigido (a tarefa era só documentação). Tudo foi **lido no código**, sem exercitar a tela.

## Segurança

- **Rotas de template sem checagem de papel** (`src/app/api/whatsapp/templates/submit/route.ts`, `sync/route.ts`, `[id]/route.ts`): só exigem sessão e conta. A credencial do número é lida com `service_role` (`src/lib/whatsapp/cloud-channels.ts`), e a chamada à Meta acontece antes da gravação local, que a RLS limita a Admin. Um Atendente ou Visualizador conseguiria criar, editar ou excluir template na Meta chamando a rota. Conferido por leitura nesta sessão.

## Canais e templates

1. A lista de templates filtra por `user_id`: colega de conta não vê os templates do outro, e sincronizar troca o dono das linhas.
2. Salvar o número oficial com o campo do token de verificação vazio (ele sempre vem vazio) apaga o token gravado.
3. "wacrm" aparece em textos da tela e da API.
4. A tela do canal oficial mostra avisos em inglês, chaves internas no diagnóstico e nome de variável de ambiente no erro de token; a do canal QRCode não configurado também mostra nomes de variável.
5. "Novo template" e "Salvar configuração" aparecem para papéis sem permissão.
6. Template em "Rascunho" não tem botão de reenviar.
7. As instruções de webhook na tela não pedem os campos de template.
