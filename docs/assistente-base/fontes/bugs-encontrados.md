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

## Disparos, automações e fluxos

1. Os gatilhos de automação "Etiqueta adicionada" e "Conversa atribuída" nunca disparam.
2. A distribuição "Rodízio" não alterna.
3. Fluxo "Somente manual" nunca inicia (não há botão nem rota).
4. A condição de etiqueta em automação pede o ID cru; a de campo sugere nomes em português, mas espera em inglês.
5. "Aguardar" dentro de uma condição não segura os passos seguintes.
6. Editor de fluxo, validações e modelos em inglês; um rótulo expõe nome interno de tabela.
7. O Atendente vê a opção de verificar números no disparo, mas a rota exige Admin; disparo agendado pode sair sem verificação.
8. Mensagens citam "Ajustes" em vez de "Configurações".
9. "Excluir" disparo aparece para o Visualizador.
10. Telas citam cancelar e duplicar disparo, que não existem.
11. Possível corte em 1.000 linhas na tabela e no CSV de destinatários (não verificado).
