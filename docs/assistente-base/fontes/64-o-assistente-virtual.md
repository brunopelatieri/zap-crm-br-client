# Fontes de 64-o-assistente-virtual

Etiquetas sugeridas: assistente, ajuda, suporte, privacidade, limites

## Evidências

- Botão e painel: `components/assistant/assistant-button.tsx`, `assistant-panel.tsx` (2000 caracteres, Enter/Shift+Enter, retoma a conversa mais recente não fechada, sem lista de conversas); header em `components/layout/header.tsx`.
- Quem vê: `lib/platform/assistant/session.ts` (admin+, disponível, plano, bloqueio → 404); `plan.ts` (`planIncludesAssistant`, quota ausente = 0).
- Ferramentas só leitura: `diagnostic-tools.ts`, `diagnostics/index.ts`, `tools.ts` (só as habilitadas no console); escopo "nunca altera" em `compose.ts`.
- Limites: `limits.ts` (10/min, 40/dia, fio de 8 mensagens de histórico); `thread-store.ts:26` (40 mensagens); `115_platform_assistant.sql:631-654` (dia e mês em America/Sao_Paulo).
- Falha do provedor devolve a vaga: `turn.ts` (`release`).
- Escalada: `escalate.ts` (5 por hora, resumo mascarado: 1ª pergunta + 4 últimas); escalada automática em `turn.ts` (`judgeReply`).
- Trava de links: `link-guard.ts` (aceita o endereço digitado pela pessoa e nome de arquivo cuja extensão não é domínio; separa frase colada). Mascaramento: `mask.ts` deixa passar data ISO e código de erro da Meta anunciado ou seguido de quantidade.
- Retenção: 90 dias (aviso `Assistant.privacyNotice`); resumo aberto até 180, resolvido +90 (`121_...sql`); uso 13 meses.
- Exclusão: `api/assistant/threads/[id]/route.ts` (mantém a escalada).

## Atualização de 2026-12-25 (SPEC 093 F7)

- Painel novo (`assistant-panel-v2.tsx`): lista "Conversas", "Copiar", "Parar", "Ver resposta completa", "Tentar de novo", resposta formatada e `[n]`. Os itens acima sobre "sem lista de conversas" valem só para o painel antigo, com `ui_v2` desligada.
- Voto, contexto da tela e botões: publicados com as chaves em `off`; o documento os cita como "conforme o que a plataforma habilitar".
- Aviso de privacidade: `Assistant.privacyNotice`, `privacyNoticeFeedback` e `privacyNoticeScreen`, pendentes de revisão jurídica (PD-3).

## Pendências do mantenedor

- Prazo/horário de resposta do suporte após encaminhamento; canal fora do assistente.
- Texto legal de privacidade; prazo de guarda do resumo enviado ao suporte (a base não cita 180/90).
- Quais ferramentas de diagnóstico estão habilitadas no console (a base diz "conforme o que a plataforma habilitar").

## Bugs e textos errados na tela

- Widget só retoma a conversa mais recente: conversas anteriores não são vistas nem apagáveis pelo usuário (só por retenção).
- O aviso de privacidade diz que as conversas ficam 90 dias; o resumo de escalada aberta pode durar 180.
- `Assistant.privacyNotice` não cita o nome do usuário, que também é mascarado.
