# Fontes de 03-painel-inicial-e-atividades

Etiquetas sugeridas: painel, metricas, graficos, atividades, auditoria

## Evidências

- Quatro cartões, comparações, atalhos: `src/app/(dashboard)/dashboard/page.tsx:147-235,285-295`; `src/components/dashboard/quick-actions.tsx`.
- Definição das contagens (abertas; `sender_type='agent'`): `supabase/migrations/039_conversation_assignment.sql` (`dashboard_counts`); RPCs são da conta toda (`src/lib/dashboard/queries.ts:19-37`).
- Contatos novos e negócios abertos (soma sem conversão): `queries.ts:74-132`.
- Dia local do navegador: `src/lib/dashboard/date-utils.ts`.
- Disparo só vira linha em `messages` quando o cliente responde: `src/lib/broadcasts/hydrate-reply.ts:162-180`.
- Eco do celular no QRCode conta como `agent`: `src/lib/channels/ingest.ts:165-212`.
- Gráfico de mensagens (cliente × agent+bot; 7/30/90): `queries.ts:136-170`; `conversations-chart.tsx`.
- Rosca do funil: `queries.ts:174-214`. Tempo de resposta (14 dias, bot conta, meta fixa 5): `queries.ts:218-320`; `response-time-chart.tsx:28`.
- Feed: 90 dias, 50 itens, tamanhos 5/10/20/50: `queries.ts:350-380`; `activity-feed.tsx`.
- Quem vê: policy `account_activity_log_select` (`084_account_activity_log.sql:144-151`), `canViewAccountActivity`, `activity/page.tsx`.
- Filtros, 50 por página: `activity-filters.tsx`, `activity-view.tsx`.
- Catálogo do que é registrado: `src/lib/activity/types.ts`; autores em `messages/pt-BR.json` (`Activity.actors`).

## Pendências do mantenedor

- Prazo de retenção do registro de atividade em produção (variável do servidor; desligada por padrão). A base não cita número.
- Se o registro de atividade deve ser visível ao Atendente.

## Bugs e textos errados na tela

- Linhas de Atividades mostram "Detalhes: <nome da tabela interna>" (`activity-view.tsx`, `entry.source.table`).
- Papéis em Atividades aparecem como "administrador", "agente", "leitor" (`Activity.roles`), diferentes de "Admin", "Atendente", "Visualizador" do resto da interface.
- "Conversas ao longo do tempo" conta mensagens, não conversas.
- Possível corte em 1.000 linhas (limite padrão do PostgREST) em `dashboard_message_series`, `dashboard_response_samples` e na soma de negócios abertos; em conta grande os gráficos ficariam incompletos. Não verificado.
- Atalhos "Novo ..." aparecem para Visualizador; "Ver tudo →" leva o Atendente a uma tela sem acesso.
