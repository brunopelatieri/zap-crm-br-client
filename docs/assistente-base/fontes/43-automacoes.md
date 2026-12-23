# Fontes: 43-automacoes

Etiquetas sugeridas: automações, gatilhos, condições, janela de 24h, registros

## Evidência

- Papéis: rotas com requireRole('agent') (src/app/api/automations/**) e políticas em supabase/migrations/017, linhas 489-491.
- Gatilhos realmente disparados: src/lib/channels/ingest.ts:545-600 (primeira mensagem, novo contato, nova mensagem, palavra-chave, resposta de botão), schedule-scan.ts (horário), window-scan.ts (janela). Não há nenhum chamador para tag_added nem conversation_assigned além da rota manual src/app/api/automations/engine/route.ts.
- Palavra-chave: engine.ts (triggerMatches), sem diferenciar maiúsculas; acentos não são removidos.
- Horário: intervalo mínimo 15 min e janela de dias úteis 9h-20h (schema.ts e schedule.ts); 100 contatos por rodada e opt-out (schedule-scan.ts).
- Janela de 24h: margem 15 a 1440 min, padrão 240 (window-trigger.ts); só conversas abertas com última mensagem nossa, sem opt-out e sem fluxo ativo (window-scan.ts).
- Aguardar dentro de condição não segura os passos seguintes: engine.ts, executeStepsFrom (a recursão retorna e o laço pai continua).
- Desativar não cancela esperas: src/app/api/automations/cron/route.ts e resumePendingExecution não conferem is_active.
- Rodízio atribui sempre ao primeiro membro elegível (limit 1): engine.ts, caso assign_conversation.
- Template na automação sem variáveis: automation-builder.tsx, caso send_template (só nome e idioma).
- Interpolação só de texto da mensagem e vars: engine.ts, interpolate.
- Condições: engine.ts, evaluateCondition; operando obrigatório: validate.ts, caso condition; campos do contato pelo nome da coluna.
- "Horário do dia" usa new Date() do servidor, sem fuso: engine.ts, caso time_of_day.
- Webhook: 10 s, sem redirecionamento, endereço público: engine.ts, caso send_webhook.
- Registros: limite de 100 em automations/[id]/logs/page.tsx:53-57.
- Duplicar cria cópia inativa: src/lib/automations/service.ts:718-760.
- IA cede quando há automação ativa de nova mensagem ou palavra-chave no escopo do número: src/lib/ai/auto-reply.ts:107-138.

## Pendências do mantenedor

- Decidir se os gatilhos "Etiqueta adicionada" e "Conversa atribuída" serão ligados ou retirados do editor.
- Confirmar o fuso do servidor de produção para a condição de horário.
- Atendimento para quem precisa da condição de etiqueta (identificador não aparece).

## Bugs e textos errados na tela

- Gatilhos "Etiqueta adicionada" e "Conversa atribuída" nunca disparam.
- "Rodízio" não faz rodízio.
- Condição de etiqueta pede o identificador digitado à mão.
- Dica "nome / e-mail / empresa" leva a preencher valores que o motor não reconhece (só name, email, company).
- Condição de conteúdo exige "Operando" que não é usado.
- "Aguardar" dentro de condição não atrasa os passos seguintes.
- Passo de template não permite variáveis.
- Mensagens de validação e detalhes dos registros em inglês.
- Exemplo do corpo do webhook sugere variável de contato que sai vazia.
