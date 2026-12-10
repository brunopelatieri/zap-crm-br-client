# Automações e Fluxos: respostas automáticas e menus no WhatsApp

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

- Proprietário, Admin e Atendente: criam, editam, ativam, duplicam e excluem automações e fluxos, e veem os registros de execução.
- Visualizador: só consulta.

## Automação ou Fluxo: qual usar

Automação é uma receita "quando acontecer X, faça Y": um gatilho (mensagem recebida, palavra-chave, etiqueta, horário, janela de 24 horas) seguido de passos como enviar mensagem, aguardar, etiquetar e criar negócio. Serve para boas-vindas, aviso fora do expediente e lembretes.

Fluxo (menu Fluxos, marcado como Beta) é uma conversa guiada por botões e listas: o cliente toca numa opção e o fluxo segue por outro caminho, pode coletar respostas e transfere para um atendente. Serve para menu de boas-vindas, FAQ e triagem.

## Criar uma automação

1. Em Automações, clique em Criar automação, ou escolha um dos Templates rápidos (Mensagem de boas-vindas, Fora do expediente, Qualificador de leads, Lembrete de follow-up, Reengajar antes da janela de 24h fechar).
2. Dê um nome e, em Gatilho, escolha o Tipo de gatilho.
3. Em Vale para o número, escolha um número ou Todos os números.
4. Clique em Adicionar etapa e monte os passos, na ordem.
5. Clique em Salvar rascunho. A automação nasce desligada.
6. Para ligar, use a chave Ativo (no editor ou na lista, com Ativar e Desativar). Quem já está editando usa Salvar.

## Gatilhos disponíveis

- Nova mensagem recebida: qualquer mensagem do cliente.
- Primeira mensagem do contato: primeira vez que o contato escreve, inclusive contato adicionado manualmente.
- Correspondência de palavra-chave: lista separada por vírgulas, com Contém ou Exato.
- Resposta de botão / lista: o cliente toca num botão ou item cujo ID combine.
- Novo contato criado, Conversa atribuída e Etiqueta adicionada.
- Baseado em horário: repete numa programação (Intervalo, Diário, Semanal ou Mensal) para cada contato que tenha a etiqueta escolhida. O intervalo mínimo é de 15 minutos e o envio só acontece em dias úteis, das 09h às 20h.
- Janela de 24h fechando: dispara uma vez por conversa parada, antes de a janela de 24 horas acabar (padrão: 4 horas antes). Só vale para números oficiais.

## Passos disponíveis

Enviar mensagem, Enviar botões, Enviar lista, Enviar template, Adicionar etiqueta, Remover etiqueta, Atribuir conversa (Rodízio ou Atendente específico), Atualizar campo do contato, Criar negócio, Aguardar (minutos, horas ou dias), Condição (Se/Senão, com ramos Sim e Não), Enviar webhook e Encerrar conversa. Não existe passo para mudar a etapa de um negócio nem para chamar a IA. Botões, listas e template só funcionam em número oficial.

## Canal alternativo quando a janela de 24 horas fechou

No passo Enviar mensagem, a opção "Quando a janela de sessão de 24h já tiver fechado" oferece: Pular esta etapa, Falhar esta etapa, Enviar um template — cobrado pela Meta, ou Enviar por outro canal — grátis, sem template. A última exige escolher em Canal de envio uma instância QRCode conectada. O contato recebe de um número diferente do que ele escreveu, com risco real de banimento; use só para retomar conversa legítima. Contato que pediu para sair não recebe por esse caminho.

## A automação ativa tem prioridade sobre a resposta da IA

A resposta automática da IA (Agentes de IA) só roda se a conta não tiver nenhuma automação ativa com gatilho Nova mensagem recebida ou Correspondência de palavra-chave, e se nenhum Fluxo tiver tratado a mensagem. Basta existir uma dessas automações ativas para a IA ficar quieta na conta toda, mesmo que a mensagem não case com a palavra-chave. Gatilhos de primeira mensagem não contam.

## Testar e acompanhar execuções

Não existe botão de teste. Crie a automação ainda desligada, confira os passos, ligue e acione com um contato seu. Depois, na lista, clique em Ver registros (Registros de execução): cada execução mostra sucesso, parcial ou falhou e o resultado de cada etapa. Na automação de janela de 24 horas, o registro mostra os Resultados do reengajamento.

## Criar e ativar um Fluxo

1. Em Fluxos, clique em Novo fluxo. Escolha um template (Menu de boas-vindas, Bot de FAQ, Captura de lead) ou Criar fluxo em branco.
2. Em Gatilho, escolha: uma mensagem contém uma palavra-chave, primeira mensagem recebida do cliente, ou somente manual.
3. Adicione nós: Início, Enviar mensagem, Enviar botões, Enviar lista, Enviar mídia, Coletar resposta, Se / senão, Etiquetar contato, Transferir para atendente e Fim. Botões: no máximo 3, título de até 20 caracteres. Listas: até 10 linhas, título de até 24 caracteres.
4. Confira o painel de validação. Só dá para ativar sem erros.
5. Clique em Activate para ligar, Pause para pausar e Save para salvar. [VERIFICAR: estes botões do editor aparecem em inglês (Runs, Delete, Activate, Pause, Save); confirmar se serão traduzidos — src/components/flows/header.tsx]

Se o cliente responder fora das opções, o fluxo repete a pergunta até 2 vezes e depois transfere para um atendente; uma execução parada por 24 horas é encerrada. Cada conversa tem uma execução ativa por vez. Quando um fluxo ativo trata a mensagem do cliente, as automações de Nova mensagem recebida e de palavra-chave e a resposta da IA não rodam para ela. Em número QRCode, que não tem botões, o menu vai numerado.

Para ver as execuções, use Runs: aparecem as 50 mais recentes, com status Ativa, Concluída, Transferida, Expirou, Pausada pelo atendente ou Falhou.

## Limites do plano que afetam este recurso

"Flows" aparece como recurso do plano em Plano e uso. O limite depende do seu plano; veja em Plano e uso. [VERIFICAR: se o painel de Fluxos é bloqueado quando o plano não inclui Flows; hoje só a API pública confere — src/lib/api/v1/plan-feature.ts] Automações não têm item próprio no plano.

## Erros comuns e como resolver

### "Esta automação foi alterada em outro lugar. Recarregue a página e tente de novo."

Outra pessoa editou ao mesmo tempo. Recarregue e refaça a mudança.

### "Este gatilho nunca dispara — nenhum canal desta conta tem janela de 24h para expirar."

A conta só tem número QRCode. Esse gatilho precisa de número oficial.

### "Nenhum canal desta conta tem suporte a isto — o passo vai falhar em toda execução."

Botão, lista ou template em conta sem número oficial. Troque o passo ou conecte um número oficial.

### "Este agendamento nunca vai rodar: disparos automáticos só acontecem em dias úteis, das 09h às 20h."

Escolha um dia útil e um horário nessa faixa.

### "Corrija os problemas abaixo antes de ativar."

O fluxo tem erros no painel de validação. Corrija e ative de novo.

### Automação parada em Aguardar, ou agendamento que nunca disparou

Depende do agendador do servidor, que o suporte confere.

## Quando falar com o suporte

Fale com o suporte se uma automação travou numa espera (Aguardar) sem seguir, se um gatilho Baseado em horário ou Janela de 24h fechando nunca disparou apesar de configurado, ou se um fluxo bloqueia novos gatilhos numa conversa. Informe: nome da automação ou fluxo, número (canal), contato e horário do teste, e o que aparece em Ver registros ou em Runs.

---

## Fontes (não carregar na base)

- src/app/(dashboard)/automations/page.tsx, new, [id]/edit, [id]/logs
- src/components/automations/automation-builder.tsx, visual-cron-builder.tsx
- src/lib/automations/schema.ts, engine.ts, window-fallback.ts, window-trigger.ts, schedule.ts
- src/app/(dashboard)/flows/page.tsx, [id]
- src/components/flows/header.tsx, flow-builder.tsx, flow-canvas.tsx
- src/lib/flows/engine.ts, fallback.ts, types.ts, validate.ts, degraded-menu.ts
- src/lib/channels/ingest.ts (ordem entre fluxos, automações e IA), src/lib/ai/auto-reply.ts
- src/app/api/automations/route.ts, src/app/api/flows/route.ts (papéis)
- src/types/index.ts (tipos de gatilho e passo)
- src/lib/api/v1/plan-feature.ts, src/components/layout/sidebar.tsx
- messages/pt-BR.json (Automations, Flows, Sidebar, Plan)
- docs/context/automacoes-cron.md, docs/context/flows.md, docs/spec-046-agendamento-visual.md, docs/spec-045-reengajamento-janela-24h.md, docs/spec-049-inbox-multicanal-e-motores.md
- docs/guia-operacao-planos-e-quotas.md
