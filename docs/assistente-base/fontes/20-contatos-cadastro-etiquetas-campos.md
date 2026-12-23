# Evidências de base/20-contatos-cadastro-etiquetas-campos.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: contatos, etiquetas, campos personalizados, consentimento, excluir contato

## Evidências

- Abas, botões e papéis da tela: `src/app/(dashboard)/contacts/page.tsx:84-85,425-463` (Campos personalizados só `edit-settings`; Importar e Adicionar `send-messages`; Exportar `edit-settings`), abas `:1097-1108`.
- Paginação de 25: `src/lib/contacts/contact-filter-query.ts:23`. Ordem por `created_at` desc: `page.tsx:193`.
- Busca só em nome, telefone e e-mail, sem sanitizar vírgula/parênteses: `page.tsx:196-200` (string interpolada no `.or()`).
- Filtro por etiqueta é OU: `page.tsx:92`; por canal: `:94-97` e `:581`.
- Formulário só exige telefone: `src/components/contacts/contact-form.tsx:264-283` (nome vira null); mensagens de telefone `:174-189`; aviso de 8 dígitos `:521-526`; duplicado exato bloqueia `:290-293,642`; parecido = últimos 8 dígitos (`src/lib/contacts/dedupe.ts:35-58`).
- Ficha: abas e botões em `src/components/contacts/contact-detail-view.tsx` (abas detalhes, etiquetas, notas, campos, negócios, formulários; botões Editar e Enviar template; não há botão Excluir nem Mensagem).
- Enviar template exige canal Cloud conectado: `contact-detail-view.tsx:130-138`; `src/lib/channels/capabilities.ts:38,66`.
- Etiquetas: RLS admin+ (`supabase/migrations/017_account_sharing.sql:425-428`), aplicar é agent+ (`:520-527`), nome único sem diferenciar maiúsculas (`038_tags_unique_name.sql:111`), tela `src/components/settings/tag-manager.tsx`, `fields-and-tags-panel.tsx`.
- Campos personalizados: RLS admin+ (`017:432-435`), tipo sempre `text` (`custom-fields-manager.tsx` handleCreate), exclusão apaga valores (`001_initial_schema.sql:110`, cascata).
- Notas: visibilidade por atendente `039_conversation_assignment.sql:205-234,368-394`. Excluir nota não pede confirmação (`contact-detail-view.tsx` deleteNote).
- Exclusão: cascata em conversas/mensagens, notas, etiquetas, campos (`001_initial_schema.sql:75,110,127,143,165`), respostas de formulário (`097_forms_core.sql:169`), acesso à área (`093_contact_portal.sql:122,144`); negócios e destinatários de disparo ficam com contato nulo (`004_contact_delete_set_null.sql`). Exclusão é agent+ (`017:421`).
- Consentimento: rota agent+ (`src/app/api/contacts/[id]/consent/route.ts:27`); marketing pula opted_out, utility/authentication não (`src/lib/contacts/consent-rules.ts`).
- Opt-out por mensagem inteira, até 60 caracteres: `src/lib/contacts/opt-out.ts:42-121`; sem resposta automática `src/lib/channels/ingest.ts:430-452`.
- Automações: agendamento e reengajamento pulam opted_out (`src/lib/automations/schedule-scan.ts:287`, `window-scan.ts:315-337`); `send_template` manual não confere (`engine.ts:1236-1247`); não há condição por consentimento (`automations/schema.ts:430-446`).
- Limite de contatos: `067_plans_and_quotas.sql:383-409` (inbound conta mas não bloqueia); formulário indisponível com contatos cheios (`098_forms_plan_quotas.sql:352`).

## Pendências do mantenedor

1. Quem deve poder excluir contatos: hoje o Atendente apaga contato e, por cascata, conversas inclusive de outros atendentes. A base só descreve o comportamento.
2. Política de recuperação de contato excluído (backup): a base diz apenas que não há como desfazer na tela.
3. Status "Suspenso": o texto de Plano e uso diz que a criação de registros é bloqueada, mas o gatilho de cota de contatos não lê o status. A base não afirma nada sobre suspensão.
4. A base não informa o número de contatos por plano (manda ver em "Plano e uso").

## Bugs e textos errados na tela

- `Contacts.form.addDesc` diz "O nome é obrigatório", mas o nome é opcional e o telefone é o obrigatório.
- Busca de contatos com vírgula ou parênteses quebra o filtro `.or()` do PostgREST (lido no código, não reproduzido).
- Data "Criado em" da lista e data das notas fixas em inglês (`en-US`): `page.tsx:856`, `contact-detail-view.tsx` (aba Notas).
- Aba "Negócios" da ficha mostra o status cru "won"/"lost".
- Tooltip de botão sem permissão em inglês ("Read-only — your role can't ...").
- `detailView.noCustomFields` manda criar em "Configurações" (correto, mas há também o botão em Contatos).
- Toast de falha ao enviar template pela ficha em inglês quando há erro de rede ("Failed to send template").
