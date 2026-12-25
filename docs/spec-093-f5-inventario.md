# SPEC 093 F5: inventário de fatos por tela

Primeira entrega da F5 da [SPEC 093](./spec-093-evolucao-assistente-ui-rag-finetune.md) (E-11, E-12, §5.6). É só análise: nenhum código mudou.

| Campo           | Valor                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------- |
| Data            | 2026-12-25                                                                                        |
| Código lido     | `main` em `542e13d`. Os números de linha valem para esse commit                                   |
| Banco           | Não consultado. As colunas vêm das migrações e dos tipos                                          |
| O que ele fecha | Quais fatos cada tela pode declarar, o catálogo proposto (§9) e o que o mantenedor decide (§10)   |
| Regra usada     | Só enumeração, inteiro com teto ou booleano. Nome, telefone, mensagem e campo livre ficam de fora |

**Atalhos de caminho usados nas tabelas**

| Atalho   | Pasta                                      |
| -------- | ------------------------------------------ |
| `app/`   | `src/app/(dashboard)/`                     |
| `set/`   | `src/components/settings/`                 |
| `assist/`| `src/lib/platform/assistant/`              |
| `diag/`  | `src/lib/platform/assistant/diagnostics/`  |
| `mig/`   | `supabase/migrations/`                     |

## 1. Resumo

1. **Os cinco contextos são viáveis sem dado pessoal.** Quase todo fato previsto já está no estado da tela.
2. **Quatro suposições do §5.6 não se confirmam no código:** não há código do último erro do canal, não há código do motivo de rejeição do template, não há "template selecionado" e a tela de edição da automação não conhece a última execução.
3. **Nenhum diagnóstico aceita referência hoje, e não existe diagnóstico de fluxos.** Esta é a maior parte do trabalho de servidor da F5.
4. **Das ações, só `navigate` está quase pronta.** Dos três filtros citados na SPEC, um existe na URL (`inbox.unassigned`). Das três predefinições, uma existe (`automation.welcome`). Não há nenhuma âncora `data-assistant-anchor`.
5. **Risco de ligar antes da hora.** As sete chaves estão em `on` na stack de produção. O deploy da F5 ligaria `screen_context` e `actions` para todas as contas, antes da revisão de segurança que o §6 exige (decisão D-1).

## 2. O que a F5 encontra pronto

| Peça                                | Estado hoje                                                                                                                                                    | O que falta                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Registro de tela                    | `src/components/assistant/assistant-provider.tsx:33-78` guarda só a disponibilidade. O provedor envolve todas as páginas do painel (`app/dashboard-shell.tsx:78-88`) | `useScreenContext` e o estado do registro                                                           |
| Catálogos                           | `screen/catalog.ts` e `screen/actions.ts` não existem                                                                                                           | Criar os dois                                                                                       |
| Corpo da requisição                 | A rota de mensagens não lê `screen`                                                                                                                             | Ler, validar e descartar em silêncio                                                                |
| Bloco no prompt                     | `contextBlock` (`assist/compose.ts:97-107`) monta plano, papel e idioma                                                                                         | A linha da tela, na mesma posição                                                                   |
| Referências nos diagnósticos        | `DiagnosticContext` tem `db`, `accountId` e `now` (`diag/types.ts:18-24`)                                                                                       | `refs`. Pode entrar pelas opções de `diagnosticTool` (`assist/tools.ts:137-178`), sem tocar no `ToolContext` que o agente das contas também usa |
| Marcador `[[ACTION:…]]` em terceiro | `neutralizeUntrusted` (`src/lib/ai/untrusted.ts`) desarma só o sinal de encaminhamento, as tags e os cabeçalhos                                                  | Desarmar o marcador de ação                                                                         |
| Ações na resposta                   | `actions: []` fixo em `assist/stream-response.ts:49`. O protocolo já tem o campo                                                                                | Preencher                                                                                           |
| Banco                               | A migração 128 já tem `messages.actions`, `usage.screen_module` (`mig/128…:101`) e `p_actions` (`:276`)                                                         | Nada. O `CHECK` de `screen_module` aceita `^[a-z][a-z0-9_-]{0,39}$`, então o nome do módulo não pode ter ponto |
| Telemetria                          | `assist/telemetry.ts` não preenche `screen_module`                                                                                                              | Preencher só com o módulo validado                                                                  |
| Chaves                              | `screen_context` e `actions` existem; só `streaming` está em `IMPLEMENTED_ASSISTANT_FEATURES` (`assist/features.ts:46-48`)                                       | Acrescentar as duas e rever os textos do console                                                    |

Três limites que condicionam o desenho:

- **Três passos e três ferramentas por turno** (`assist/limits.ts:75,78`). Diagnóstico com referência tem de responder numa chamada só.
- **Diagnóstico precisa estar ligado pelo proprietário** em `platform_assistant_tools`; ausente é desligado (`assist/tools.ts:41-67`). Com ele desligado, a referência não serve para nada e restam os fatos.
- **O painel cobre a tela.** É um `Sheet` com fundo escurecido, de largura total no celular (`src/components/assistant/assistant-panel.tsx:191-192`). `highlight` só faz sentido fechando o painel.

**Papel.** O Assistente é só de `owner` e `admin` (E-22). Em todos os cinco contextos esses dois papéis veem e editam tudo. A coluna "papel" das seções abaixo registra quem mais vê a tela, e não muda o catálogo.

## 3. Contexto 1: `shell` (todas as telas)

**Fatos**

| Fato               | Valores                      | Origem                                                                                                                                  |
| ------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `route`            | As 24 rotas abaixo           | `usePathname`, já usado em `src/components/layout/sidebar.tsx:134`. Devolve o caminho **com o uuid**: precisa de um mapa para a rota padrão |
| `settings_section` | 16 seções, só em `/settings` | `?tab=` resolvido em `app/settings/page.tsx:42`; lista fechada em `set/settings-sections.ts:30-47`                                        |

**Rotas padrão (lista fechada).** `/dashboard`, `/inbox`, `/notifications`, `/contacts`, `/pipelines`, `/broadcasts`, `/broadcasts/new`, `/broadcasts/new/[draftId]/triage`, `/broadcasts/[id]`, `/broadcasts/[id]/edit`, `/automations`, `/automations/new`, `/automations/[id]/edit`, `/automations/[id]/logs`, `/flows`, `/flows/[id]`, `/flows/[id]/runs`, `/forms`, `/forms/[id]`, `/forms/[id]/respostas`, `/agents`, `/activity`, `/plan`, `/settings`.

**Seções de Configurações.** `overview`, `profile`, `security`, `appearance`, `whatsapp`, `whatsapp-qrcode`, `templates`, `quick-replies`, `fields`, `deals`, `members`, `contact-portal`, `forms`, `api`, `webhook-log`, `danger`.

**Referência:** nenhuma. **Diagnóstico:** nenhum específico; `get_plan_and_usage` atende `/plan` como está.

**Cuidado.** `/inbox?c=`, `/contacts?contact=`, `/forms/[id]/respostas?r=` e `viewAs` levam uuid de cliente final ou de colega. O cliente envia só a rota padrão e nunca a URL. O servidor confere contra a lista, não por expressão regular.

**Papel.** O menu é comum a todos (`sidebar.tsx:94-107`). `/activity` é de admin para cima. `/plan` só aparece no menu com quotas ligadas. Nas Configurações, `contact-portal` e `forms` pedem admin e `danger` pede owner (`set/settings-sections.ts:144,152,166`); isso só esconde o item do menu, a URL continua abrindo o painel. A única diferença entre `owner` e `admin` que importa às ações é a zona de perigo.

O console `/admin` e o portal do contato não têm o Assistente.

## 4. Contexto 2: `channels` (Configurações)

São **duas abas**, não uma: `whatsapp` (oficial, `set/whatsapp-config.tsx`) e `whatsapp-qrcode` (`set/whatsapp-qrcode-config.tsx`).

**Fatos**

| Fato                 | Valores                                                                                           | Origem                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `channel_type`       | `whatsapp_cloud`, `whatsapp_qr`                                                                   | A própria aba; coluna `channels.type` (`mig/055_channels_foundation.sql:42`)                                              |
| `view`               | `list`, `detail`, `new`, `connect`                                                                | Oficial: estado `view` (`whatsapp-config.tsx:124`). QRCode: `createOpen`, `connectTarget`, `editTarget` (`whatsapp-qrcode-config.tsx:132-136`) |
| `channel_count`      | Inteiro                                                                                           | Tamanho da lista carregada                                                                                                |
| `not_connected`      | Inteiro                                                                                           | Contagem de `status` diferente de `connected`                                                                             |
| `connection_status`  | `disconnected`, `connecting`, `connected`, `error`, `disabled`                                    | `channels.status` (`mig/055…:52-56`); `CloudNumber.status` (`whatsapp-config.tsx:83`), `InstanceSummary.status` (`whatsapp-qrcode-config.tsx:69`) |
| `is_default`         | Booleano                                                                                          | `channels.is_default`                                                                                                     |
| `registered`         | Booleano, só oficial                                                                              | `registered_at` preenchido (`whatsapp-config.tsx:88`)                                                                     |
| `webhook_subscribed` | Booleano, só oficial                                                                              | `subscribed_apps_at` preenchido (`whatsapp-config.tsx:90`)                                                                |
| `check_reason`       | `no_config`, `disabled`, `db_error`, `token_corrupted`, `meta_api_error`                          | `reason` de `GET /api/whatsapp/config` (`src/app/api/whatsapp/config/route.ts:166-272`)                                   |
| `send_state`         | `ok`, `limited`, `blocked`, `payment_blocked`, `auth_error`, `no_credentials`, `unknown`          | `SendState` (`src/lib/whatsapp/billing-monitor.ts:533-540`), já na tela em `billingByChannel` (`whatsapp-config.tsx:130,433-435`) |
| `qr_configured`      | Booleano, só QRCode                                                                               | `ListResponse.configured` (`whatsapp-qrcode-config.tsx:99-103`)                                                           |
| `qr_limit`           | `account_limit`, `deployment_limit`                                                               | `LimitStatus.reason` (`whatsapp-qrcode-config.tsx:92`)                                                                    |

**Nunca declarar:** nome do canal, `identifier`, `phone_number_id`, `waba_id`, `app_id`, `connectedPhone`, `connectedJid`, `statusDetail`, `last_registration_error`.

**Referência:** `channel_id`, com duas ressalvas.

- **Só há canal "atual" no detalhe ou num diálogo.** Com dois ou mais números, a tela oficial abre na lista. Com zero ou um, abre direto no detalhe (`whatsapp-config.tsx:375-399`).
- **No QRCode, a `id` da instância não é o canal.** A referência é `channelId` (`whatsapp-qrcode-config.tsx:66-67`).

**Diagnóstico:** `get_channels_status` (`diag/channels.ts:27-34`). Hoje lista até 20 canais por data de criação, numerados, sem ler `id`. Falta ler o `id` e marcar o canal da tela com `current: true`, sem devolver o uuid. Também falta garantir o canal da tela no resultado quando ele passa do 20º.

**Lacuna: "código do último erro" não existe.** O erro mora em `status_detail` e `last_registration_error`, texto livre que às vezes traz telefone (`src/lib/evolution/instances.ts:875`) e mensagem da Meta ou da Evolution. Há três fontes fechadas para usar no lugar: `check_reason`, `send_state` e o código que `matchMetaError` (`src/lib/meta-errors.ts:236`) reconhece no texto. As duas primeiras bastam para a primeira versão.

**Papel:** qualquer membro vê; escrever é de admin para cima.

## 5. Contexto 3: `broadcast` (detalhe e criação)

**Fatos do detalhe** (`app/broadcasts/[id]/page.tsx`)

| Fato                                 | Valores                                                                              | Origem                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `status`                             | `draft`, `scheduled`, `sending`, `sent`, `failed`, `streaming`, `awaiting_check`      | `BroadcastStatus` (`src/types/index.ts:707`)                                                           |
| `source`                             | `dashboard`, `api`, `webhook` (ausente vale `dashboard`)                             | `BroadcastSource` (`src/types/index.ts:732,769`)                                                       |
| `total`, `sent`, `delivered`, `failed` | Inteiros                                                                           | `total_recipients`, `sent_count`, `delivered_count`, `failed_count` (`src/types/index.ts:807-812`)     |
| `has_schedule`                       | Booleano                                                                             | `scheduled_at` preenchido (`src/types/index.ts:744`)                                                   |
| `top_error`                          | Os 24 códigos do catálogo, `empty_variable`, `other`                                  | `getMetaErrorTranslationKey` (`src/lib/meta-errors.ts:261`) sobre os destinatários já carregados (`page.tsx:152-159`) |

- `has_schedule` não é o mesmo que `status = scheduled`: a data continua preenchida depois do envio.
- `top_error` **não está na SPEC** e é o fato mais útil para "por que este disparo falhou?". Códigos: 131026, 131047, 131049, 131050, 130472, 130497, 131021, 131060, 130429, 131048, 131056, 80007, 131008, 131051, 131053, 131052, 132000, 100, 190, 131005, 131042, 131031, 130403, 131000. A consulta de destinatários não pagina, então em disparo grande o valor é o mais comum **entre as linhas carregadas**.
- `streaming` é exclusivo de funil por webhook, que nunca termina. O roteiro precisa dizer isso para o modelo não chamar de "travado".

**Fatos da criação e da edição** (`src/components/broadcasts/broadcast-wizard.tsx`)

| Fato               | Valores                                                              | Origem                                                                                     |
| ------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `mode`             | `create`, `edit`                                                     | `WizardMode` (`:64`)                                                                       |
| `step`             | `sendFrom`, `template`, `audience`, `personalize`, `send`, `triage`  | `StepKey` (`:48-56`) e `currentStepKey` (`:155`). `triage` é a página própria de triagem    |
| `blocked_qr_only`  | Booleano                                                             | `broadcastBlocked` (`:119`): a conta só tem canal QRCode                                   |
| `template_missing` | Booleano                                                             | `showTemplateMissingWarning` (`:325`)                                                                 |
| `not_editable`     | `not_found`, `webhook_funnel`, `ab_variant`, `not_a_draft`           | `app/broadcasts/[id]/edit/page.tsx:84-112`                                                 |

**Nunca declarar:** nome da campanha, `template_name`, `webhook_id`, `webhook_name`, contato, `error_message`, variáveis de personalização.

**Referência:** `broadcast_id`. No detalhe e na edição é o `id` da rota; na triagem é o `draftId`; na criação é `targetBroadcastId` (`:221`), nulo até o rascunho existir.

**Diagnóstico:** `get_recent_broadcast_failures` (`diag/broadcast-failures.ts:35-50`). Só olha disparos com falha dos últimos 30 dias, até 10. Um disparo mais antigo, sem falha, agendado ou parado não aparece. Faltam:

- consulta por `broadcast_id`, sem janela e sem exigir falha, com situação, contadores e causas agrupadas por código;
- apelido por item (`b1`, `b2`), para `open_record`. O `id` já é lido, só não é usado.

`get_scheduler_status` responde bem a "agendado e não saiu" sem receber referência.

**Papel:** qualquer membro vê; criar e editar é de agent para cima.

## 6. Contexto 4: `automation` e `flow`

São dois domínios com catálogos diferentes: gatilhos diferentes, situação booleana num e de três valores no outro, tabelas de execução diferentes. **Recomendo dois módulos.**

**Fatos de `automation`**

| Fato            | Valores                                                                                                                                                                                            | Origem                                                                                   | Onde existe              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------ |
| `trigger_type`  | `new_message_received`, `first_inbound_message`, `keyword_match`, `new_contact_created`, `conversation_assigned`, `tag_added`, `time_based`, `interactive_reply`, `session_window_expiring`           | `AutomationTriggerType` (`src/types/index.ts:911-928`)                                   | Criação, edição, registros |
| `active`        | Booleano                                                                                                                                                                                           | `is_active`                                                                              | Criação, edição, registros |
| `channel_scope` | `all`, `one`                                                                                                                                                                                       | `channel_id` nulo ou preenchido (`app/automations/[id]/edit/page.tsx:43`)                 | Criação, edição, registros |
| `step_count`    | Inteiro                                                                                                                                                                                            | `steps` carregados; máximo de 100 no esquema (`src/lib/automations/schema.ts:52`)         | Criação, edição           |
| `last_run`      | `success`, `partial`, `failed`, `none`                                                                                                                                                             | `logs[0].status` (`app/automations/[id]/logs/page.tsx:50-63`)                             | **Só registros**         |
| `failed_recent` | Inteiro                                                                                                                                                                                            | Contagem de `failed` e `partial` nos 100 registros carregados                            | **Só registros**         |

- **A tela de edição não carrega execuções.** A SPEC prevê "situação da última execução" ali. O caminho barato é deixar isso para o diagnóstico com referência, sem consulta nova na tela.
- **O editor tem alterações não salvas** (`src/components/automations/automation-builder.tsx:983`). Declarar o estado **salvo** (o `initial`), porque é ele que explica "não dispara".

**Fatos de `flow`**

| Fato            | Valores                                                                                  | Origem                                                                                              | Onde existe       |
| --------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------- |
| `trigger_type`  | `keyword`, `first_inbound_message`, `manual`                                             | `flows.trigger_type` (`mig/010_flows.sql:84-85`)                                                    | Editor            |
| `status`        | `draft`, `active`, `archived`                                                            | `flows.status` (`mig/010_flows.sql:82-83`)                                                          | Editor            |
| `node_count`    | Inteiro                                                                                  | `nodes` carregados (`app/flows/[id]/page.tsx:31,53`)                                                | Editor            |
| `last_run`      | `active`, `completed`, `handed_off`, `timed_out`, `paused_by_agent`, `failed`, `none`    | `flow_runs.status` (`mig/010_flows.sql:165-172`; `app/flows/[id]/runs/page.tsx:36-53`)              | **Só execuções**  |
| `failed_recent` | Inteiro                                                                                  | Contagem de `failed` nas 50 execuções carregadas                                                    | **Só execuções**  |

**Nunca declarar:** nome, descrição, palavras-chave do gatilho, contato, `error_message`, `steps_executed`, `vars`, `end_reason`, `current_node_key`.

**Referência:** `automation_id` e **`flow_id`, que a SPEC não prevê**.

**Diagnóstico**

- `get_recent_automation_failures` (`diag/automation-failures.ts:35-43`) lê só registros `failed` e `partial`. **"Não dispara" quase sempre não tem registro nenhum**, então ele responde "sem falhas". Falta a consulta por `automation_id`: ativa ou não, gatilho, canal, quantidade e data da última execução. E o apelido `a1`, `a2`.
- **Fluxos não têm diagnóstico.** É preciso um novo, por exemplo `get_flow_status`, que passa também pelo catálogo do console e pela lista de ferramentas do proprietário.
- `get_scheduler_status` cobre a automação `time_based`.

**Papel:** qualquer membro vê; criar e editar é de agent para cima. As execuções de fluxo seguem a RLS da migração 039, que deixa `owner` e `admin` verem todas.

## 7. Contexto 5: `templates` (Configurações)

Tela `set/template-manager.tsx`, em `/settings?tab=templates`.

**Fatos da lista**

| Fato                                                       | Valores  | Origem                                              |
| ---------------------------------------------------------- | -------- | --------------------------------------------------- |
| `total`, `approved`, `pending`, `rejected`, `paused`        | Inteiros | Contagem por `status` nas linhas já carregadas      |

**Fatos do template em foco (só com o diálogo aberto)**

| Fato            | Valores                                                                                                    | Origem                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `dialog`        | `create`, `edit`, `delete`                                                                                 | Diálogo de criação, `editingId` (`:236`) e `templateToDelete` (`:241`)       |
| `status`        | `DRAFT`, `PENDING`, `APPROVED`, `REJECTED`, `PAUSED`, `DISABLED`, `IN_APPEAL`, `PENDING_DELETION`           | `src/lib/template-status.ts:23-59`                                           |
| `category`      | `Marketing`, `Utility`, `Authentication`                                                                   | `message_templates.category`                                                 |
| `quality`       | `GREEN`, `YELLOW`, `RED`                                                                                   | `quality_score` (`src/types/index.ts:654`)                                   |

**Nunca declarar:** nome do template, corpo, cabeçalho, botões, amostras, `rejection_reason`, `submission_error`. O idioma é texto livre no tipo; só entraria com lista fechada, e não ajuda na resposta.

**Referência:** `template_id`, só com o diálogo de edição ou exclusão aberto.

**Diagnóstico:** `get_templates_status` (`diag/templates.ts:28-57`) já devolve situação, categoria e motivo (mascarado e cortado) dos não aprovados. **Atende "meu template foi rejeitado" sem referência**, quando há poucos. Falta consulta por `template_id` e, se quisermos, `submission_error`.

**Lacunas**

- **Não existe "template selecionado".** A tela é uma grade de cartões. Edição só é oferecida em aprovado, rejeitado e pausado (`:907,920`).
- **Não existe código do motivo de rejeição.** `rejection_reason` guarda o que vier em `value.reason` do webhook, ou o texto `Rejected by Meta` (`src/lib/whatsapp/template-webhook.ts:158-161`). Um código pediria uma lista fechada tirada de payload real, com `other` no resto. O repositório não tem captura real; o valor usado no teste do diagnóstico é inventado.

**Papel:** qualquer membro vê; editar é de admin para cima (`:210`).

## 8. As cinco ações

### 8.1 `navigate`

| Destino proposto                                                    | Rota                                                                  | Situação                                                                                                     |
| ------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `settings.whatsapp`, `settings.whatsapp_qrcode`                     | `/settings?tab=whatsapp`, `/settings?tab=whatsapp-qrcode`             | Pronto. **Substituem `settings.channels`**, que não tem endereço único                                       |
| `settings.templates`, `settings.quick_replies`, `settings.members`, `settings.fields`, `settings.api`, `settings.webhook_log`, `settings.contact_portal`, `settings.forms` | `/settings?tab=…`                                                     | Pronto                                                                                                       |
| `plan`, `broadcasts`, `automations`, `flows`, `agents`, `contacts`, `forms`, `pipelines`, `inbox`, `activity`, `notifications`, `dashboard` | A rota de mesmo nome                                                  | Pronto                                                                                                       |
| `contacts.harvested`                                                | `/contacts?tab=harvested`                                             | Pronto                                                                                                       |
| `agents.knowledge`                                                  | —                                                                     | **Sem endereço.** As abas de `/agents` são estado local, e a página ainda troca de aba ao carregar (`app/agents/page.tsx:28,34-53`). O conhecimento fica dentro de `setup` |
| `contacts.import`                                                   | —                                                                     | **Sem endereço.** `importOpen` é estado local (`app/contacts/page.tsx:121`)                                  |

`settings.danger` fica fora de propósito: o Assistente não deve conduzir ninguém à exclusão da conta.

### 8.2 `open_record`

Nenhum diagnóstico devolve apelido. É preciso um registro por turno que ligue `b1` ao uuid lido com a sessão do usuário, e que o servidor use ao montar o botão.

| Tipo      | Destino                                                                      | Situação                                       |
| --------- | ---------------------------------------------------------------------------- | ---------------------------------------------- |
| Disparo   | `/broadcasts/[id]`                                                           | Rota pronta, falta o apelido                   |
| Automação | `/automations/[id]/logs` para falha, `/automations/[id]/edit` para configurar | Rotas prontas, falta o apelido e a escolha     |
| Fluxo     | `/flows/[id]/runs` ou `/flows/[id]`                                          | Depende do diagnóstico novo                    |
| Canal, template | —                                                                      | **Sem endereço por registro**; usar `navigate` |

### 8.3 `apply_filter`

| Filtro                | Situação                                                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inbox.unassigned`    | **Pronto:** `/inbox?tab=open`. A aba `open` é a fila sem responsável (`src/lib/inbox/tabs.ts`)                                                                                     |
| `inbox.mine`          | Pronto: `/inbox?tab=chat`                                                                                                                                                         |
| `inbox.board`         | Pronto: `/inbox?tab=board`, de admin para cima                                                                                                                                    |
| `broadcasts.failed`   | **Não existe.** A lista filtra por canal, template e data, em estado local (`app/broadcasts/page.tsx:98-104`). Não há filtro por situação, nem na tela                             |
| `activity.errors`     | **Não existe.** Os filtros são estado local (`src/components/activity/activity-view.tsx:84`) e nenhum deles é "erro"                                                              |

Os filtros do inbox por situação, busca e etiqueta ficam em memória de propósito (`src/hooks/use-inbox-tabs.ts:65-71`). `/settings?tab=webhook-log&webhook_id=` existe, mas o argumento é identificador e não cabe em enumeração.

### 8.4 `open_form_preset`

| Predefinição                                                                      | Situação                                                                                                                                                       |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `automation.welcome`                                                              | **Pronto:** `/automations/new?template=welcome_message` (`app/automations/new/page.tsx:22-50`). Abre desativada e sem salvar                                  |
| `automation.out_of_office`, `automation.lead_qualifier`, `automation.follow_up`, `automation.reengagement` | Prontos, pelos modelos de `src/lib/automations/templates.ts:8-13`                                                                      |
| `broadcast.new`                                                                   | É só navegação para `/broadcasts/new`; não há predefinição                                                                                                    |
| `quick_reply.new`                                                                 | **Não existe pela URL.** O formulário abre por estado local (`set/quick-replies-manager.tsx:57,75`)                                                           |
| Template novo                                                                     | Mesma situação: diálogo por estado local                                                                                                                      |
| Fluxo ou formulário por modelo                                                    | **Não oferecer.** O clique faz `POST` e já cria o registro (`app/flows/page.tsx:198-219`; `src/components/forms/form-list.tsx:124`), o que contraria a E-12     |

### 8.5 `highlight`

Não há nenhum `data-assistant-anchor` no código. Candidatos, por utilidade:

| Âncora                                       | Elemento                                                              |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `broadcasts.new`                             | Botão de novo disparo (`app/broadcasts/page.tsx:277`)                 |
| `automations.new`                            | Botão de nova automação (`app/automations/page.tsx:196`)              |
| `flows.new`                                  | Botão de novo fluxo (`app/flows/page.tsx:259`)                        |
| `templates.sync`, `templates.new`            | Sincronizar e novo template (`set/template-manager.tsx:729,740`)      |
| `channels.diagnose`                          | Diagnosticar número oficial (`set/whatsapp-config.tsx:463`)           |
| `channels.qr_new`                            | Nova instância QRCode (`set/whatsapp-qrcode-config.tsx:260`)          |
| `contacts.import`                            | Importar contatos (`app/contacts/page.tsx:439`)                       |

- `channels.diagnose` se repete por número na lista: a âncora teria de ficar só no canal em foco.
- Um elemento pode estar ausente (papel, lista vazia, painel não carregado). A ação precisa falhar sem erro.
- No celular o menu lateral fica fechado; âncora em item de menu não funciona ali.

### 8.6 Alterações não salvas

Uma ação que navega descarta o que estiver em edição. O disparo e o editor de fluxo sabem que há alteração pendente (`broadcast-wizard.tsx:294`; `src/components/flows/flow-editor-state.tsx:94`), mas o aviso não cobre navegação interna, e o próprio código registra essa lacuna (`broadcast-wizard.tsx:298-305`). O editor de automação não acompanha alterações. O registro de tela pode levar um sinal **local**, que não vai ao servidor, para o botão pedir confirmação.

## 9. Proposta do catálogo

**Regras gerais**

- Um módulo por envio: o mais específico registrado. Sem registro, vale `shell`. A rota vai sempre.
- Fato ausente é omitido. Nunca se envia `null` nem `unknown` inventado.
- Inteiro negativo, fracionário ou não finito é descartado. Acima do teto, o servidor grava o teto e escreve "ou mais" no bloco (D-8).
- Enumeração compara o valor exato. Boa parte das listas só existe hoje como tipo do TypeScript, sem valor em tempo de execução. O catálogo as declara presas ao tipo, para uma situação nova quebrar o `typecheck` em vez de ser descartada calada.

| Módulo       | Fato                                               | Tipo          | Teto ou valores                                                                                       | Na SPEC?                     |
| ------------ | -------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------- |
| `shell`      | `route`                                            | Enumeração    | 24 rotas (§3)                                                                                         | Sim                          |
| `shell`      | `settings_section`                                 | Enumeração    | 16 seções (§3)                                                                                        | Novo                         |
| `channels`   | `channel_type`                                     | Enumeração    | 2                                                                                                     | Sim                          |
| `channels`   | `view`                                             | Enumeração    | `list`, `detail`, `new`, `connect`                                                                    | Novo                         |
| `channels`   | `channel_count`, `not_connected`                   | Inteiro       | 50                                                                                                    | Novo                         |
| `channels`   | `connection_status`                                | Enumeração    | 5                                                                                                     | Sim                          |
| `channels`   | `is_default`, `registered`, `webhook_subscribed`, `qr_configured` | Booleano | —                                                                                           | Novo                         |
| `channels`   | `check_reason`                                     | Enumeração    | 5                                                                                                     | No lugar do código do erro   |
| `channels`   | `send_state`                                       | Enumeração    | 7                                                                                                     | No lugar do código do erro   |
| `channels`   | `qr_limit`                                         | Enumeração    | 2                                                                                                     | Novo                         |
| `broadcast`  | `status`                                           | Enumeração    | 7                                                                                                     | Sim                          |
| `broadcast`  | `source`                                           | Enumeração    | 3                                                                                                     | Novo                         |
| `broadcast`  | `total`, `sent`, `delivered`, `failed`             | Inteiro       | 1.000.000                                                                                             | Sim, menos `delivered`       |
| `broadcast`  | `has_schedule`                                     | Booleano      | —                                                                                                     | Sim                          |
| `broadcast`  | `top_error`                                        | Enumeração    | 26 (24 códigos, `empty_variable`, `other`)                                                            | Novo                         |
| `broadcast`  | `mode`                                             | Enumeração    | 2                                                                                                     | Novo                         |
| `broadcast`  | `step`                                             | Enumeração    | 6                                                                                                     | Sim                          |
| `broadcast`  | `blocked_qr_only`, `template_missing`              | Booleano      | —                                                                                                     | Novo                         |
| `broadcast`  | `not_editable`                                     | Enumeração    | 4                                                                                                     | Novo                         |
| `automation` | `trigger_type`                                     | Enumeração    | 9                                                                                                     | Sim                          |
| `automation` | `active`                                           | Booleano      | —                                                                                                     | Sim                          |
| `automation` | `channel_scope`                                    | Enumeração    | `all`, `one`                                                                                          | Novo                         |
| `automation` | `step_count`                                       | Inteiro       | 100                                                                                                   | Novo                         |
| `automation` | `last_run`                                         | Enumeração    | 4, só na tela de registros                                                                            | Sim                          |
| `automation` | `failed_recent`                                    | Inteiro       | 100                                                                                                   | Novo                         |
| `flow`       | `trigger_type`                                     | Enumeração    | 3                                                                                                     | Sim                          |
| `flow`       | `status`                                           | Enumeração    | 3                                                                                                     | A SPEC diz "ativo ou não"    |
| `flow`       | `node_count`                                       | Inteiro       | 200                                                                                                   | Novo                         |
| `flow`       | `last_run`                                         | Enumeração    | 7, só na tela de execuções                                                                            | Sim                          |
| `flow`       | `failed_recent`                                    | Inteiro       | 50                                                                                                    | Novo                         |
| `templates`  | `total`, `approved`, `pending`, `rejected`, `paused` | Inteiro     | 500                                                                                                   | Novo                         |
| `templates`  | `dialog`                                           | Enumeração    | `create`, `edit`, `delete`                                                                            | Novo                         |
| `templates`  | `status`                                           | Enumeração    | 8                                                                                                     | Sim, só com diálogo aberto   |
| `templates`  | `category`                                         | Enumeração    | 3                                                                                                     | Sim, só com diálogo aberto   |
| `templates`  | `quality`                                          | Enumeração    | 3                                                                                                     | Novo                         |

**Referências aceitas** (uuid; fora do prompt, do log e da telemetria)

| Módulo       | Chave           | Diagnóstico que a lê             | Mudança no diagnóstico                                   |
| ------------ | --------------- | -------------------------------- | -------------------------------------------------------- |
| `channels`   | `channel_id`    | `get_channels_status`            | Ler `id` e marcar `current`                              |
| `broadcast`  | `broadcast_id`  | `get_recent_broadcast_failures`  | Consulta por id, sem janela; apelido `b…`                |
| `automation` | `automation_id` | `get_recent_automation_failures` | Consulta por id, com e sem registro de falha; apelido `a…` |
| `flow`       | `flow_id`       | Novo, `get_flow_status`          | Criar; apelido `f…`                                      |
| `templates`  | `template_id`   | `get_templates_status`           | Consulta por id                                          |

Toda consulta por referência mantém o cliente da sessão **e** o filtro por `account_id`. Referência de outra conta devolve vazio, e o teste precisa provar isso.

**Ações da primeira versão:** `navigate` com os destinos prontos da §8.1; `open_record` para disparo e automação; `apply_filter` com `inbox.unassigned`, `inbox.mine` e `inbox.board`; `open_form_preset` com os cinco modelos de automação; `highlight` com as âncoras da §8.5.

## 10. Decisões para o mantenedor

| #    | Decisão                                                                                                       | Recomendação                                                                                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-1  | **Antes do deploy da F5:** `screen_context` e `actions` estão em `on` na stack. Continuam assim?              | Trocar as duas para `off` (`PLATFORM_ASSISTANT_FEATURE_SCREEN_CONTEXT` e `PLATFORM_ASSISTANT_FEATURE_ACTIONS`) antes do deploy, e religar depois da revisão de segurança da F7                                                                    |
| D-2  | O §7 pede ligar "primeiro numa conta piloto", mas as chaves valem para a plataforma inteira                   | Decidir entre criar uma lista de contas piloto ou aceitar ligar para todos depois da F7. Prefiro a segunda: menos código, e desligar é imediato                                                                                                   |
| D-3  | `automation` e `flow`: um módulo ou dois? A SPEC ainda alterna `broadcast` e `broadcasts`                     | Dois módulos, com `flow_id`. Nome no singular: `broadcast`                                                                                                                                                                                      |
| D-4  | Criar o diagnóstico de fluxos na F5?                                                                          | Sim. Sem ele, o contexto `flow` declara fatos que o Assistente não consegue investigar                                                                                                                                                          |
| D-5  | Código do último erro do canal, que não existe                                                                | Usar `check_reason` e `send_state`. Sem migração                                                                                                                                                                                                |
| D-6  | Código do motivo de rejeição do template, que não existe                                                      | Deixar fora do catálogo. O diagnóstico já lê o motivo mascarado. Rever quando houver payload real                                                                                                                                                |
| D-7  | "Template selecionado", que não existe                                                                        | Contagens na lista e referência só com o diálogo aberto. Não criar seleção só para o Assistente                                                                                                                                                  |
| D-8  | Inteiro acima do teto: descartar ou limitar?                                                                  | Limitar ao teto. Descartar apagaria o fato justamente nos disparos maiores                                                                                                                                                                       |
| D-9  | Filtros `broadcasts.failed` e `activity.errors`: criar na tela ou tirar da primeira versão?                   | Tirar da primeira versão. `open_record` já leva ao disparo que falhou. Um filtro por situação na lista de disparos seria melhoria do produto, à parte                                                                                             |
| D-10 | `agents.knowledge` e `contacts.import`: dar endereço por URL?                                                 | Sim, com `?tab=` em `/agents` e `?import=1` em `/contacts`. São mudanças pequenas e destinos frequentes                                                                                                                                          |
| D-11 | `quick_reply.new`: dar endereço ao formulário?                                                                | Fora da primeira versão. `navigate` para a seção resolve                                                                                                                                                                                        |
| D-12 | `highlight` com o painel cobrindo a tela                                                                      | O clique fecha o painel, rola até o elemento e destaca. Se isso ficar ruim no celular, deixar `highlight` só para telas largas                                                                                                                    |
| D-13 | O que gravar em `messages.actions` para `open_record`                                                         | O tipo e o uuid resolvido, nunca o apelido, que só vale no turno. O uuid não vai ao modelo, e a RLS decide se abre. Gravar o identificador é compatível com a E-11: "só o módulo é gravado" vale para o contexto de tela, e este uuid vem de um diagnóstico                                           |
| D-14 | Clique que navega com alteração não salva                                                                     | Pedir confirmação com um sinal local da tela. Incluir o editor de automação, que hoje não acompanha alterações                                                                                                                                    |
| D-15 | `top_error` no disparo, que não está na SPEC                                                                  | Incluir. É lista fechada e responde à pergunta central da tela, mesmo com o diagnóstico desligado                                                                                                                                               |

**Decididas pelo mantenedor em 2026-12-25, conforme a recomendação: D-3, D-4 e D-13.** Eram as que travavam o início da implementação:

- **D-3:** `automation` e `flow` são dois módulos, e `flow_id` entra como referência. Os nomes ficam no singular (`broadcast`).
- **D-4:** a F5 cria o diagnóstico de fluxos.
- **D-13:** `messages.actions` grava o tipo e o uuid resolvido, nunca o apelido.

A **D-1** continua aberta e trava o deploy. As outras podem seguir a recomendação e ser revistas na revisão de código.

## 11. Achados fora do escopo

Nada foi corrigido.

1. **A lista de templates filtra por usuário, não por conta** (`set/template-manager.tsx:349`, `.eq('user_id', userId)`). A RLS e o diagnóstico são por conta. Um admin pode não ver templates criados por outro membro, e o Assistente falaria de templates que a tela não mostra. Convém resolver antes do contexto `templates`.
2. **O detalhe do disparo carrega todos os destinatários com o contato inteiro, sem paginar** (`app/broadcasts/[id]/page.tsx:152-159`). Em disparo grande, a lista e o que se calcula dela podem ficar incompletos.
3. **`minRole` das seções de Configurações só esconde o item do menu.** A URL renderiza o painel. Não verifiquei se cada painel se protege sozinho.
