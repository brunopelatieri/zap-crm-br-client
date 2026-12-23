# Fontes: 41-disparos-agendar-status-e-erros

Etiquetas sugeridas: disparos, agendamento, status, erros Meta, relatório

## Evidência

- Janela permitida (seg a sex, 9h às 19h59, sem feriados, fuso de quem dispara): src/lib/broadcasts/send-window.ts.
- Agendamento: mínimo 1 minuto, máximo 90 dias: src/lib/broadcasts/limits.ts e textos Broadcasts.audience.sendError.
- Execução do agendamento (adia fora da janela, tenta de novo quando a cota não cabe, falha quando o canal sumiu): src/app/api/broadcasts/cron/route.ts:1-55, :206-240, :492-520.
- Lista do disparo agendado pela tela vem da triagem (audiência do tipo staged): src/components/broadcasts/broadcast-wizard.tsx (handleSend) e src/lib/audience/resolve.ts (resolveStagedAudience: só linhas selecionadas e válidas).
- Níveis de limite por disparo e padrão 250: src/lib/whatsapp/messaging-limit.ts:35-60.
- Rótulos de status: messages/pt-BR.json (Broadcasts.status). Enviado se ao menos um saiu; senão Falhou: src/lib/whatsapp/broadcast-dispatch.ts.
- "Respondido" = qualquer mensagem recebida do contato depois do disparo (ingestão de canais).
- Exportação: src/app/(dashboard)/broadcasts/[id]/page.tsx:239-264 (status crus em inglês; exporta todos, ignora o filtro).
- Excluir: mesma página (desabilitado em sending e funil); política de exclusão: supabase/migrations/017, linha 484 (Atendente ou superior).
- Códigos da Meta: messages/pt-BR.json (Broadcasts.detail.metaErrors).
- Colunas em português reconhecidas na importação: src/lib/spreadsheet/parse-csv.ts.
- A frase sobre o volume da Meta em 24 horas é política da Meta, não regra do código.

## Pendências do mantenedor

- Texto de atendimento para campanha parada em "Enviando" (não há retomada nem exclusão pela tela): quem destrava e em quanto tempo.
- Texto para agendamento atrasado sem motivo aparente.
- Política de custo por mensagem de template da Meta (não documentada no produto).
- Confirmar o texto sobre o limite da Meta em 24 horas.

## Bugs e textos errados na tela

- A tabela de destinatários é lida sem paginação (src/app/(dashboard)/broadcasts/[id]/page.tsx:152-156): provável corte em 1.000 linhas na tela e no CSV em campanhas grandes. Não verificado em execução.
- O botão "Excluir" aparece para Visualizador; o banco deve barrar sem avisar.
- "Agendado" na tela da campanha está fixo no código e o nome ausente aparece como "Unknown".
- CSV exporta status em inglês.
- A tela de edição diz "Cancele-a na lista de disparos", mas não existe botão de cancelar.
