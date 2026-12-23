# Fontes de 05-notificacoes

Etiquetas sugeridas: notificacoes, avisos, email, presenca, webhook

## Evidências

- Tela, tipos, 100 itens, marcar como lida, links de destino: `src/app/(dashboard)/notifications/page.tsx`.
- Contador e "9+": `use-unread-notifications.ts`, `sidebar.tsx:265-309`.
- Atribuição (sem autoaviso; texto pt-BR fixo): `057_notification_text_ptbr.sql`.
- Pagamento (owner/admin, um não lido por canal, erro 131042, depende do monitor): `086_whatsapp_billing_monitor.sql:150-240`.
- Formulário (membros marcados): `src/lib/forms/apply-band.ts:175-205`, `scoring-editor.tsx:448-456`, rótulo `Forms...actionNotify`.
- Sem som nem push: ausência de `new Audio`/`Notification`/`PushManager` em `src/`.
- E-mails de sistema vão ao mantenedor (`SYSTEM_NOTIFICATION_EMAIL`, `mailer/config.ts:53`); exceção ao cliente: `mailer/send.ts:70-100` (troca de e-mail pelo suporte).
- Vencimento: `lifecycle.ts` emite webhook e evento sem e-mail do titular (`fontes/61`).
- Presença: `src/lib/presence.ts` (30 s, 75 s, 5 min), `presence-heartbeat.tsx`, `members-tab.tsx:300-330`.
- Webhooks de saída só pela API pública: `src/app/api/v1/webhooks`, `src/lib/webhooks/events.ts`; nenhum componente cria.

## Pendências do mantenedor

- O cliente recebe algum aviso de vencimento fora do sistema (WhatsApp, e-mail manual)?
- Se o monitor de cobrança está ligado em produção.
- Notificação de mensagem nova (som, push, e-mail): não existe; é pedido provável de cliente.

## Bugs e textos errados na tela

- A descrição da tela de Notificações cita só atribuição e pagamento, não formulários.
- Texto das notificações é gravado sempre em português, mesmo com a interface em inglês.
- "offline" e "online" aparecem sem tradução.
