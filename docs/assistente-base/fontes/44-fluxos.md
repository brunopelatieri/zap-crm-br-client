# Fontes: 44-fluxos

Etiquetas sugeridas: fluxos, chatbot, botões, menu, transferência

## Evidência

- Só dois gatilhos iniciam: src/lib/flows/engine.ts (findEntryFlow: keyword e first_inbound_message; só mensagem de texto). Nenhum caminho inicia o gatilho manual.
- Palavra-chave "contém", sem diferenciar maiúsculas: engine.ts:103-120.
- Uma execução ativa por conversa, respostas consumidas, 64 nós por avanço: engine.ts (dispatchInboundToFlows, advanceFromNodeKey).
- Reenvio 2 vezes, depois transferência; expira em 24 h: src/lib/flows/types.ts:304-309 e src/app/api/flows/cron/route.ts:62. Não há tela para fallback_policy.
- Atendente respondendo pausa o fluxo: src/lib/whatsapp/send-message.ts:733-745.
- Limites de botões e listas: src/lib/flows/validate.ts e INTERACTIVE_LIMITS; mídia 16 MB: src/lib/storage/upload-media.ts:18.
- Menu numerado no QRCode: src/lib/flows/degraded-menu.ts.
- Variáveis e condições: engine.ts (interpolateVars, evaluateConditionNode, evaluateConditionPredicate).
- Botões em inglês no editor: src/components/flows/header.tsx:60-250; confirmação de excluir em inglês: flow-editor-state.tsx:417.
- Modelos com texto em inglês: src/lib/flows/templates.ts.
- Papéis: requireRole('agent') em src/app/api/flows/**.
- Número perdido volta o fluxo para rascunho: docs/context/flows.md, regra 4.
- Plano: docs/context/flows.md (não há bloqueio no painel).

## Pendências do mantenedor

- Decidir se o gatilho manual sai do editor ou ganha botão de iniciar.
- Traduzir os modelos de fluxo e o editor.
- Confirmar se o fluxo está incluído em todos os planos.

## Bugs e textos errados na tela

- Cabeçalho do editor inteiro em inglês (Save, Activate, Pause, Delete, Runs, Edited, Flow name, Draft, Active, Archived) e confirmação de exclusão em inglês.
- Mensagens de validação em inglês.
- Gatilho "Somente manual" nunca inicia.
- Modelos de fluxo com textos em inglês e preço de exemplo em dólar.
- "Nota interna" da transferência não substitui variáveis e não aparece na conversa.
