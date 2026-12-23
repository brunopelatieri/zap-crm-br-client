# Fontes: 45-agendamentos-que-nao-disparam

Etiquetas sugeridas: agendamento, não disparou, automação, aguardar, janela de 24h

## Evidência

- Disparo agendado: src/app/api/broadcasts/cron/route.ts (janela, cota, canal indisponível, público inválido).
- Automação por horário: src/lib/automations/schedule-scan.ts (janela, opt-out, 100 por rodada; TICK_WINDOW_MINUTES).
- Aguardar e cancelamento por edição: src/lib/automations/engine.ts (resumePendingExecution, checkResumePoint).
- Janela de 24h: src/lib/automations/window-scan.ts (conversa aberta, última mensagem nossa, sem opt-out e sem fluxo ativo, um envio por janela).
- Expiração de fluxo: src/app/api/flows/cron/route.ts:62.
- O agendador interno é descrito em docs/context/automacoes-cron.md; o documento da base não o menciona como algo do cliente.

## Pendências do mantenedor

- Monitorar o agendador de produção; definir prazo de resposta do suporte para agendamentos parados.
- Confirmar se disparos atrasados devem mesmo sair quando o processamento volta (risco de envio em dobro).

## Bugs e textos errados na tela

- Disparo agendado que não cabe na cota continua "Agendado" sem aviso na tela.
