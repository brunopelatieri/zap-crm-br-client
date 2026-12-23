# Fontes: 40-disparos-criar-e-audiencia

Etiquetas sugeridas: disparos, campanha, audiência, planilha, triagem

## Evidência

- Passos do assistente e passo "Enviar por" só com 2+ canais oficiais: src/components/broadcasts/broadcast-wizard.tsx:37-60 e textos em messages/pt-BR.json (Broadcasts.new).
- Botão "Novo disparo" desativado para Visualizador: src/app/(dashboard)/broadcasts/page.tsx:96 e :277.
- Envio e teste exigem Atendente ou superior: src/app/api/broadcasts/send/route.ts:260; src/app/api/broadcasts/test-send/route.ts:42.
- Etiquetas: basta uma das marcadas (in tag_id): src/lib/audience/estimate.ts:140. "Não é" só considera quem tem o campo preenchido; "Contém" ignora maiúsculas: estimate.ts:209-219.
- Exclusão por etiqueta não vale para lista importada: src/lib/audience/resolve.ts (cabeçalho do arquivo).
- Limite de 50.000 linhas: src/lib/broadcasts/limits.ts:17; 10 MB: mensagens Import.parseError e src/lib/spreadsheet.
- Contatos novos criados no disparo (só preenche e-mail e empresa vazios; etiqueta nova só Admin+): src/lib/audience/resolve.ts:200-440.
- Cooldown aplicado ao preparar a triagem: src/lib/audience/stage.ts:735-755; faixa 0 a 90: supabase/migrations/050_broadcast_cooldown.sql:70; "último envio" vem de qualquer campanha anterior (view de triagem, migrações 046/048).
- Palavras de opt-out (mensagem inteira): src/lib/contacts/opt-out.ts:39-121.
- Verificação de números exige Admin+: src/app/api/contacts/check-queue/route.ts:41; caixa na tela: src/components/broadcasts/step2-select-audience.tsx:924; campanha fica em fila e sai em lotes: broadcast-wizard.tsx:425-531.
- Teste para até 5 contatos já cadastrados: src/lib/whatsapp/broadcast-test-send.ts:62.
- Plano: a API pública confere o item de disparos (src/lib/api/v1/plan-feature.ts:16); o painel não confere. Por isso o documento só diz "pode depender do plano".
- Rótulos "Engajados", "Adormecidos" e "Problemáticos" existem na tela com um emoji na frente; no documento foram escritos sem o emoji.

## Pendências do mantenedor

- Dizer se disparos estão incluídos em todos os planos (o painel não bloqueia; a API pública bloqueia quando o item está desligado).
- Confirmar se Atendente deve mesmo ver a caixa "Verificar estes números no WhatsApp" (hoje ele recebe erro ao confirmar).

## Bugs e textos errados na tela

- Atendente consegue marcar a verificação de números, mas a rota exige Admin. A campanha é gravada antes (rascunho ou agendada) e a fila falha; uma campanha agendada pode sair sem checagem.
- Mensagens de erro do disparo citam "Ajustes", mas o menu se chama "Configurações".
