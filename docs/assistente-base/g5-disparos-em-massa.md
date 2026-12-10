# Disparos em massa: como criar, enviar e acompanhar

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

- Proprietário, Admin e Atendente: criam, agendam, editam rascunhos, enviam, excluem e acompanham disparos.
- Visualizador: só consulta; os botões ficam desativados.
- Só Proprietário e Admin criam etiquetas na importação, mudam o cooldown e reincluem em massa quem está em espera.

## Antes de disparar: o que precisa estar pronto

1. Um número oficial do WhatsApp conectado. Disparo em massa só existe no WhatsApp Oficial; instâncias WhatsApp QRCode não enviam campanhas.
2. Um template aprovado pela Meta, do número que vai enviar (Configurações → Templates).
3. Contatos com telefone válido. Quem pediu para sair de marketing é excluído sozinho dos templates de marketing.
4. Seu plano incluir "Disparos em massa". A lista de recursos aparece em Plano e uso. [VERIFICAR: se o painel de Disparos é bloqueado quando o plano não inclui "Disparos em massa"; hoje só a API pública confere — src/lib/api/v1/plan-feature.ts]

## Criar um disparo passo a passo

1. Em Disparos, clique em Novo disparo.
2. Enviar por: aparece só com mais de um número oficial. Escolha o número.
3. Template: escolha um template aprovado.
4. Público: escolha a fonte e clique em Analisar audiência. As fontes são Google Planilhas, Arquivo CSV ou Excel, Todos os contatos, Filtrar por etiquetas e Campo personalizado. Revise a Triagem de audiência e clique em Continuar.
5. Personalizar: associe cada variável do template a um Valor fixo, um Campo do contato ou um Campo personalizado. Use Enviar teste para mandar a mensagem a até 5 contatos reais antes do envio.
6. Enviar (Revisar e enviar): dê um Nome do disparo, confira o Resumo, escolha Enviar agora ou Agendar e clique em Enviar disparo (ou Agendar disparo). Depois de Confirmar disparo, o envio roda no servidor e você pode fechar a aba.

Para guardar sem enviar, use Salvar como rascunho.

## Montar o público e usar a triagem

Para planilha, baixe o Modelo de planilha (.csv): só o telefone é obrigatório. O DDI 55 é acrescentado sozinho. A Triagem de audiência tem filtros como Válidos, Inválidos, Engajados, Adormecidos, Pediram para sair e Em espera; desmarque quem não deve receber. Contatos importados são salvos na sua base ao disparar.

## Checar antes de disparar

Na etapa Público existe a opção "Verificar estes números no WhatsApp". Ela pergunta ao WhatsApp se cada número existe, sem enviar mensagem, e marca como inválidos os que não existem. Exige uma instância WhatsApp QRCode conectada com a verificação ligada (Configurações → WhatsApp QRCode); sem ela, a opção fica desativada.

Com a opção ligada, o disparo entra em "Em espera — disparo parcial" e sai em lotes, conforme os números são verificados. A lista mostra o progresso "{checados}/{total} checados". Não funciona com teste A/B e o disparo não pode ser editado enquanto está sendo checado. Checar em massa não é livre de risco para a instância; mantenha o volume baixo.

## Horário permitido e agendamento

O ZAP CRM BR bloqueia, por padrão, envios fora de dias úteis, das 9h às 20h, no fuso do seu navegador. Vale para Enviar agora e para Agendar. Para enviar mesmo assim, marque "Enviar mesmo assim — assumo o risco de reputação."; o override fica registrado. Agende com pelo menos um minuto e no máximo 90 dias de antecedência. Se um disparo agendado nunca sair, fale com o suporte.

## Limite da Meta e cooldown

A Meta limita quantos contatos cabem em um único disparo (tier). A tela mostra "{selecionados} selecionados de {limite} permitidos por disparo". Se a Meta não responde, o sistema assume um limite conservador de 250 contatos por disparo (e a tela avisa que o valor está "Desatualizado"); clique em Checar limite para consultar de novo.

O cooldown evita reenviar marketing ao mesmo contato em poucos dias. Ajuste em Configurações → WhatsApp → Cooldown / anti-fadiga (Dias sem reenviar marketing ao mesmo contato; 0 desativa; vai de 0 a 90; o padrão original é 7). Contatos em cooldown chegam desmarcados na triagem.

## Acompanhar o resultado

Abra o disparo na lista. O quadro mostra Enviadas, Entregues, Lidas, Respondidas e Falharam. A tabela de destinatários mostra status, datas e o Erro de cada contato; use Exportar CSV para baixar. O status na lista pode ser Rascunho, Agendado, Enviando, Enviado, Falhou ou Em espera — disparo parcial.

## Editar rascunho, excluir e cancelar

Só rascunho é editável: use Editar na lista ou Continuar edição no detalhe; Trocar audiência descarta a triagem anterior. Disparo agendado, enviando ou enviado não é editável. Não há botão Cancelar: para desistir de um disparo agendado, use Excluir no detalhe, que fica desativado enquanto ele está Enviando. [VERIFICAR: se excluir é o caminho oficial para cancelar um agendado; a tela diz "Cancele-a na lista de disparos" — messages/pt-BR.json, Broadcasts.edit.notEditable]

## Teste A/B em resumo

Marque "Testar dois templates (A/B)" na etapa Template: a audiência é dividida entre dois templates aprovados da mesma categoria. Com poucas mensagens por variante o resultado é "Amostra pequena" e não indica vencedor. Detalhes no guia de teste A/B de disparos.

## Boas práticas para não ser bloqueado

- Respeite o horário permitido e o cooldown; eles protegem a reputação do número, que define o seu limite na Meta.
- Não reenvie marketing a quem pediu para sair. Quando o cliente responde "sair" ou "parar", o contato é marcado como opt-out.
- Leia os erros da Meta antes de repetir um disparo.

## Limites do plano que afetam este recurso

O recurso "Disparos em massa" faz parte do plano (veja Plano e uso). Contatos novos criados pela importação contam no limite de contatos: o limite depende do seu plano; veja em Plano e uso. Cada disparo aceita até 50.000 destinatários.

## Erros comuns e como resolver

### "Disparo em massa não disponível" / "Disparo em massa só está disponível no WhatsApp Oficial."

Conecte um número oficial em Configurações → WhatsApp.

### "Este horário está fora da janela de envio permitida."

Escolha um horário útil ou marque o override.

### "Esta audiência é maior do que o seu tier de mensageria na Meta permite em um único disparo."

Remova contatos ou divida em mais de um disparo.

### "Criar esta audiência excederia o limite de contatos do seu plano."

Reduza o público ou veja o plano em Plano e uso.

### "Todos os contatos desta audiência pediram para não receber marketing."

Escolha outro público.

### "O número do WhatsApp usado por este disparo não está disponível agora"

Reconecte o número ou escolha outro.

### Falhas por contato (coluna Erro)

131026: número fora do WhatsApp (não tente de novo); 131049: bloqueio antispam da Meta (espere 24 horas e reduza o volume); 131048: limite de spam (pause campanhas frias); 131050: contato optou por sair de marketing; 131042: problema de pagamento na Meta.

## Quando falar com o suporte

Fale com o suporte se o disparo ficar em Agendado depois do horário, em Enviando ou em Em espera — disparo parcial sem progresso, ou se aparecer "Não foi possível iniciar o disparo". Informe: nome do disparo, horário previsto, número (canal) usado, template e o texto exato do erro.

---

## Fontes (não carregar na base)

- src/components/broadcasts/broadcast-wizard.tsx, step0 a step4, step2-select-audience.tsx, quota-meter.tsx
- src/app/(dashboard)/broadcasts/page.tsx, [id]/page.tsx, new/page.tsx, [id]/edit
- src/app/api/broadcasts/send/route.ts, cron/route.ts
- src/lib/broadcasts/send-window.ts, limits.ts, partial-send.ts, ab-test.ts, service.ts
- src/lib/whatsapp/messaging-limit.ts, broadcast-core.ts, broadcast-test-send.ts, broadcast-dispatch.ts
- src/lib/contacts/opt-out.ts, consent-rules.ts, src/lib/spreadsheet/types.ts
- src/lib/api/v1/plan-feature.ts, src/lib/plans/types.ts, src/components/layout/sidebar.tsx
- supabase/migrations/050_broadcast_cooldown.sql
- messages/pt-BR.json (Broadcasts, Contacts.check, Settings.whatsapp.cooldown, Plan, Sidebar)
- docs/context/whatsapp-cloud.md (seção Disparos), docs/context/contatos-audiencia.md, docs/teste-ab-disparos.md
- docs/spec-069-checagem-captacao-e-cascata-de-limites.md, spec-070-editar-disparo-em-rascunho.md, spec-044-audiencia-multiformato-e-triagem.md, spec-057-audiencia-persistente-e-rastreabilidade.md, spec-045-reengajamento-janela-24h.md
- docs/guia-operacao-planos-e-quotas.md
