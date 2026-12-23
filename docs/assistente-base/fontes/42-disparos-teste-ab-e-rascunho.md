# Fontes: 42-disparos-teste-ab-e-rascunho

Etiquetas sugeridas: disparos, teste A/B, rascunho, editar campanha

## Evidência

- Divisão, sorteio exato, mínimo de 300 por braço, teste z e p abaixo de 0,05, vencedor pela leitura: src/lib/broadcasts/ab-test.ts.
- Tabela de poder estatístico (11 pontos com 300 por braço): docs/teste-ab-disparos.md, seção 4.
- Recusas (mesmo template, categoria diferente, audiência pequena): messages/pt-BR.json (Broadcasts.audience.sendError).
- Teste A/B sem checagem de números: src/app/api/contacts/check-queue/route.ts (loadBroadcastCandidates).
- Rascunho criado ao analisar a audiência, com o nome do template: src/lib/audience/stage.ts (criação do broadcast com status draft).
- Edição e telas de "não editável": src/app/(dashboard)/broadcasts/[id]/edit/page.tsx e src/lib/broadcasts/draft.ts.
- Botões "Rever triagem" e "Trocar audiência": src/components/broadcasts/step2-select-audience.tsx.
- Sem duplicar nem recorrência: nenhuma ação desse tipo nas telas de disparo.

## Pendências do mantenedor

- Decidir se haverá botão de duplicar e de cancelar agendamento (as telas já prometem os dois).

## Bugs e textos errados na tela

- "Uma campanha enviada não pode ser editada — duplique-a se quiser enviá-la novamente.": não existe duplicar.
- "Cancele-a na lista de disparos para fazer alterações.": não existe cancelar.
- docs/teste-ab-disparos.md diz que a divisão do teste agendado usa quem entrar na etiqueta depois; pela tela, a audiência agendada é a selecionada na triagem.
