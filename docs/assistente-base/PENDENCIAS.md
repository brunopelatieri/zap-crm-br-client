# Pendências da base do assistente (G-1 a G-9)

Rascunho de 2026-12-10. Reúne o que **não foi possível confirmar** no código, nos `docs/` ou nos dicionários de mensagens, o que o código contradiz no F0, e as decisões que só o mantenedor toma. Regra aplicada: nenhum guia inventa comportamento, número de limite, preço ou prazo. O que ficou sem lastro está marcado `[VERIFICAR]` no guia e listado aqui, com o arquivo onde conferir.

Como usar: resolva cada item, **apague a marca no guia** (ou apague o trecho) e só então carregue o guia na base (veja o [`README.md`](./README.md)). Atualize a linha correspondente da [avaliação](./avaliacao-30-perguntas.md) quando a resolução mudar a resposta.

## 1. Marcações `[VERIFICAR]` (21 no total)

### G-1 Conectar o número (1)

1. **Painel "Status de envio e consumo" ligado neste ambiente?** O passo 2 da seção de pagamento pendente (erro 131042) manda clicar em **Já regularizei**, que só existe se o monitor de cobrança estiver ligado. O valor é por ambiente e fica no banco (`vn`), que não foi consultado. Se estiver desligado, remova o passo e o trecho "Pagamento pendente". Conferir: `src/components/settings/whatsapp-billing-card.tsx` e o interruptor `whatsapp_billing_monitor_enabled` nas configurações da plataforma.

### G-2 Templates (3)

1. **Qual categoria escolher (Marketing, Utility ou Authentication) e o efeito no custo.** É política da Meta e decisão do mantenedor; a tela não ajuda. Conferir: `src/components/settings/template-manager.tsx`.
2. **Como recuperar um template Desativado.** O código só mostra o selo, sem ação (a tela só oferece **Reenviar** para Rejeitado e Pausado). Hoje o guia manda falar com o suporte. Conferir: `src/lib/template-status.ts`, `template-manager.tsx`.
3. **Orientação de redação por motivo de rejeição.** O motivo vem da Meta e aparece como veio; não há texto próprio no repositório. Decisão: escrever uma lista curta de motivos comuns e correções, com base na documentação atual da Meta.

### G-3 Agendamentos (3)

1. **Onde cancelar um disparo agendado.** A tela diz "Cancele-a na lista de disparos", mas só existe **Excluir** na página do disparo. Conferir: `messages/pt-BR.json` (`Broadcasts.edit.notEditable.status.scheduled.body`), `src/app/(dashboard)/broadcasts/[id]/page.tsx`, `src/app/(dashboard)/broadcasts/page.tsx`. Existe ação de cancelar que gera o evento "cancelou a campanha" em Atividades?
2. **Plano sem "Disparos em massa" bloqueia o agendamento pela tela?** Só se achou a checagem na API pública. Conferir: `src/lib/plans/types.ts`, `src/app/api/broadcasts/send/route.ts`, `src/lib/api/v1/plan-feature.ts`.
3. **"Plano suspenso" e "Acesso suspenso" são o mesmo estado? "Pagamento pendente" bloqueia envio sozinho?** Conferir: `src/components/plan/plan-panel.tsx`, `src/lib/platform/blocked.ts`. Decisão do dono: política de inadimplência (veja o item 3 do G-7, nesta mesma seção).

### G-4 Funis (3)

1. **Excluir funil: "arquivar" ou apagar?** A janela de confirmação diz "Isso vai arquivar todos os negócios deste funil. Não pode ser desfeito.", mas o banco apaga os negócios junto com o funil (cascata). O guia manda tratar como exclusão definitiva. Conferir: `messages/pt-BR.json` (`Pipelines.settings.deletePipelineDesc`), `supabase/migrations/001_initial_schema.sql` (`deals.pipeline_id ... ON DELETE CASCADE`; ver se migração posterior mudou), `src/components/pipelines/pipeline-settings.tsx`.
2. **O Atendente enxerga todos os contatos da conta?** O guia diz que qualquer membro vê todos os negócios e deixa o escopo de contatos em aberto. Conferir: `docs/spec-042-supervisao-e-escopo-de-contatos.md` (D2), políticas de `contacts` em `supabase/migrations/017_account_sharing.sql`, `src/components/inbox/contacts-directory.tsx`.
3. **Conta suspensa bloqueia criar negócio?** O aviso de Plano e uso fala em "criação de novos registros", mas não há guarda específica para negócios. Conferir: `Plan.suspendedNotice`, `src/lib/plans/gate.ts`, `src/lib/platform/blocked.ts`, política `deals_insert` em `017_account_sharing.sql`.

### G-5 Disparos (2)

1. **O painel de Disparos respeita o recurso "Disparos em massa" do plano?** Hoje só a API pública confere, em modo não estrito (chave ausente = liberado). Conferir: `src/lib/api/v1/plan-feature.ts`, `src/components/layout/sidebar.tsx`, `src/lib/whatsapp/broadcast-core.ts`, `docs/guia-operacao-planos-e-quotas.md` §12.5 (que diz que a aba some do menu, o que o código não faz).
2. **Excluir é o caminho oficial para cancelar um disparo agendado?** Mesmo ponto do item 1 do G-3. Conferir: `Broadcasts.edit.notEditable.status.scheduled`.

### G-6 Automações e Fluxos (2)

1. **O painel de Fluxos respeita o recurso "Flows" do plano?** Mesma situação de Disparos. `docs/context/flows.md` já avisa que não há guarda no código. Conferir: `src/lib/api/v1/plan-feature.ts`, `src/components/layout/sidebar.tsx`, `src/app/(dashboard)/flows/page.tsx`.
2. **Botões do editor de Fluxos em inglês** (Runs, Delete, Activate, Pause, Save, Edited, "Flow name"). Estão fixos no código, fora de `messages/`; o guia cita em inglês porque é o que aparece. Se forem traduzidos, atualizar o guia. Conferir: `src/components/flows/header.tsx`.

### G-7 Planos (4)

1. **Prazo de aprovação das solicitações de plano** (quando o autosserviço está desligado). É política do dono. Tela: Plano e uso, "Solicitado em {data} — aguardando o operador".
2. **O aviso de vencimento chega ao cliente?** O código gera o aviso 7 e 1 dia antes para a caixa de notificações do proprietário da plataforma e para o webhook de saída da conta (se houver); não se achou e-mail nem aviso na tela para o cliente. Conferir: `src/lib/mailer/render.ts`, `src/lib/notifications/emit.ts`, `src/lib/plans/lifecycle.ts`.
3. **Plano "Suspenso": bloqueia ou só avisa?** O aviso da tela diz que envio e criação de novos registros estão bloqueados, mas `docs/guia-operacao-planos-e-quotas.md` §6.4 diz que o status sozinho não bloqueia e não há guarda por esse status no código. Se não bloqueia, o texto da tela engana e conflita com o G-9. Decidir se se corrige o texto ou o comportamento. Conferir: `src/components/plan/plan-panel.tsx`, `Plan.suspendedNotice`.
4. **Recursos de um plano sob medida.** O catálogo só lista planos públicos; não se confirmou onde o cliente vê os recursos do plano atual quando ele é sob medida. Conferir: `src/components/plan/plan-catalog.tsx`, API `/api/account/plan`.

### G-8 Equipe (1)

1. **Transferir a titularidade pela interface.** Existe a rota de servidor, mas não botão nem tela (a lista de membros diz que a transferência "chega depois"). O guia manda falar com o suporte. Conferir: `src/components/settings/members-tab.tsx`, `src/app/api/account/transfer-ownership/route.ts`.

### G-9 Conta bloqueada (2)

1. **Contato oficial de suporte.** A tela mostra o e-mail configurado pelo operador; sem ele, diz "entre em contato com quem administra este servidor". É definição do dono. Conferir: o e-mail de suporte nas configurações da plataforma e `src/app/blocked/page.tsx`.
2. **A mensagem "Esta conta está temporariamente bloqueada. Fale com o suporte." do login e do cadastro é o mesmo bloqueio?** O bloqueio do painel não usa o banimento do serviço de login (`src/lib/platform/block.ts`), então a mensagem parece vir de outro mecanismo. Conferir: `LoginPage.errorUserBanned`, `src/lib/auth/error-messages.ts`.

## 2. Onde o código contradiz o F0 ou a interface contradiz o código

Os guias seguem o **código**. O mantenedor decide se corrige o produto, o texto da tela ou o F0.

1. **Passos de Automação (F0 G-6 §3).** O F0 lista "mudar etapa do funil" e "chamar a IA". Não existem. Os 13 passos reais: Enviar mensagem, Enviar botões, Enviar lista, Enviar template, Adicionar etiqueta, Remover etiqueta, Atribuir conversa, Atualizar campo do contato, Criar negócio, Aguardar, Condição (Se/Senão), Enviar webhook e Encerrar conversa. O guia diz que os dois passos não existem. Fonte: `src/types/index.ts`.
2. **Prioridade da IA sobre automação (F0 G-6 §5).** O F0 diz que o agente só responde quando nenhuma automação ativa casa. O código é mais amplo: a IA da conta fica quieta se existir **qualquer** automação ativa de "Nova mensagem recebida" ou de palavra-chave, casando ou não; e também quando um Fluxo trata a mensagem. Fonte: `src/lib/ai/auto-reply.ts`, `src/lib/channels/ingest.ts`.
3. **Mover etapa não dispara nada (F0 G-4 §6).** Não há gatilho de automação por mudança de etapa. O negócio também não tem etiquetas nem campos personalizados próprios (só o contato). Decisão do dono: lacuna desejada?
4. **Status de template (F0 G-2).** A interface diz "Pendente" e "Exclusão pendente", não "em análise" e "em exclusão". Categorias no formulário aparecem em inglês (Marketing, Utility, Authentication); só o painel de consumo usa "Utilidade" e "Autenticação". Os guias usam os rótulos da interface.
5. **Cota de disparos (F0 G-3).** Não existe cota mensal de disparos em Plano e uso; existem o recurso "Disparos em massa", o limite de contatos e o limite por disparo da Meta (por disparo, não saldo diário).
6. **Disparo agendado fora do horário × automação por horário.** O disparo é adiado e segue **Agendado**; a automação "Baseado em horário" fora do horário não é adiada, espera a próxima ocorrência. Disparo acima do limite da Meta volta a **Agendado** e é tentado a cada hora; só falha de canal, template inexistente ou audiência vazia levam a **Falhou**.
7. **Tela de bloqueio.** O F0 fala em "conta bloqueada"; o título real é **Acesso suspenso**, que se confunde com o status **Suspenso** do plano. O G-9 explica a diferença.
8. **Plano e uso só aparece no menu com o interruptor de quotas ligado.** Os guias dizem "veja em Plano e uso" sem essa ressalva. Conferir `showPlanLink` em `src/components/layout/sidebar.tsx`.
9. **Textos da interface a corrigir (afetam o que o cliente lê):**
   - "wacrm" em `Settings.whatsapp.registered`, `Settings.templates.deleteLocalDesc`, `Settings.invite.whatsappMessage` e na mensagem 409 da API de configuração do WhatsApp.
   - Avisos fixos em inglês em `src/components/settings/whatsapp-config.tsx` (por exemplo "Saved, but Meta couldn't register the number"), sem tradução em `messages/`.
   - O erro "Member limit reached (x/y)" chega em inglês ao convidar membro.
   - `Inbox.page.viewerChatEmpty` diz "Leitor", mas o papel se chama **Visualizador**.
   - A tela de QRCode "não configurado" mostra nomes de variáveis de ambiente ao usuário final (`Settings.whatsappQrcode.notConfiguredDesc`). O guia manda falar com o suporte e não repete os nomes.
   - `Broadcasts.audience.triage.quotaBlockedHint` fala em "últimas 24 horas", mas a regra implementada é o limite por disparo.
   - A mensagem de erro de disparo `template_malformed` diz "Sincronizar com a Meta" em "Ajustes"; o botão é **Sincronizar da Meta** em Configurações → Templates.
10. **Atualização automática do status de template.** Só funciona se, na Meta, estiverem inscritos os campos de webhook de template (comentário em `src/lib/whatsapp/template-webhook.ts`). As "Instruções de configuração" da tela só mandam inscrever "messages". Decidir se a tela e o G-1 devem pedir também os campos de template.
11. **Atendente e Visualizador em Configurações → WhatsApp.** A tela não esconde **Salvar configuração** nem **Conectar outro número**; quem barra é o banco, e não se achou a mensagem que o usuário vê. O G-1 diz que "não conseguem salvar". Conferir `src/components/settings/whatsapp-config.tsx` e `017_account_sharing.sql`.
12. **Quem cria template.** O banco só permite Proprietário e Admin, mas a tela mostra **Novo template** a todos. O G-2 afirma "só Proprietário e Admin".
13. **Constantes que o guia cita e que mudam sem aviso.** Validade do QR (60 segundos), horário permitido de envio (dias úteis, 9h às 20h, no fuso do navegador), limite conservador de 250 contatos por disparo quando a Meta não informa o limite, 50.000 destinatários por disparo, cooldown padrão de 7 dias (migração 050), opções de validade do convite (1, 7 e 30 dias) e os limites do assistente por pessoa (10 mensagens por minuto e 40 por dia, `src/lib/platform/assistant/limits.ts`). Se o código mudar, o guia muda junto.

## 3. Perguntas de produto que dependem do mantenedor

Enquanto não forem respondidas, os guias mandam "falar com o suporte" e o assistente não afirma nada sobre elas.

1. **Política comercial:** preços e descontos (inclusive o anual), formas de pagamento e quem emite a cobrança, política de reembolso e de cancelamento. Alimenta o documento "Política comercial e suporte" do F0 §2.3 e §4 (pergunta 9). Sem ele, o assistente escala toda pergunta comercial (veja as perguntas 24 e 25 da avaliação).
2. **Suporte:** canal oficial (e-mail, WhatsApp), horário, e se há prazo de resposta a informar. Nenhum guia promete SLA.
3. **Inadimplência:** carência depois do vencimento e o que a plataforma faz ao fim dela; como o cliente é avisado do vencimento (item 2 do G-7, na seção 1).
4. **Prazo de aprovação** das solicitações de plano e de revisão de um bloqueio.
5. **Orientação de categoria e de rejeição de template** (G-2): o assistente deve orientar ou sempre remeter ao suporte?
6. **Titularidade:** como o cliente transfere a conta (suporte ou tela futura)?
7. **Papéis no assistente:** Atendente e Visualizador devem poder usar o assistente no futuro (hoje só Proprietário e Admin; R-2 da SPEC 091)?
8. **Janela de envio:** o cliente deveria poder mudar o horário padrão de envio de forma permanente? Hoje é constante de código, com liberação por disparo; o override não exige papel especial (Atendente ou superior).
9. **Limite de checagens da instância QRCode por dia e por hora:** o guia não cita números; decidir se o assistente deve citá-los.
10. **Limite de 50 contatos por rodada** nas automações por horário: omitido por ser detalhe interno; decidir se o assistente deve explicar atraso em audiências grandes.
11. **Atividades** é só para Proprietário e Admin: o Atendente não vê "A campanha foi bloqueada". Confirmar se é intencional.
12. **Moeda padrão:** a conta nasce com `USD` (migração 021); em conta brasileira o Admin troca para BRL em Configurações → Negócios e moeda. Vale uma frase no G-4 se o mantenedor quiser.
13. **Texto legal:** o aviso de privacidade do widget e a política de privacidade do SaaS (F0 §3.2 e §4, pergunta 13) não fazem parte desta entrega.

## 4. Limites desta entrega

- **As 30 perguntas não são reais.** O F0 não traz a lista; foram escritas a partir dos guias (veja a [avaliação](./avaliacao-30-perguntas.md)). Trocar por perguntas colhidas de clientes antes do aceite.
- **A nota de corte da avaliação é proposta**, não decisão: o F0 não a fixa.
- **O banco `vn` não foi consultado** (regra do `AGENTS.md`). Códigos de plano, interruptores por ambiente (monitor de cobrança, autosserviço de troca de plano, quotas aplicadas) e o e-mail de suporte vêm do código e dos docs, não do banco.
- **Nada foi carregado no console nem testado no widget.** Os guias são texto-fonte; a recuperação real só se mede no cartão **Testar recuperação**.
- **Contagem de palavras:** cada corpo fica entre 1.088 e 1.201 palavras, contando os trechos `[VERIFICAR]`, que somem na revisão. O G-1 passa de 1.200 por uma palavra antes dessa limpeza.
- **Rótulos:** os guias citam os rótulos exatamente como a interface os mostra hoje em pt-BR, inclusive os que estão em inglês fixo no código (veja o item 9 da seção 2 e o item 2 do G-6 na seção 1). Mudança de texto na interface exige revisar o guia.
- **Resto da base inicial do F0 §2.1:** revisão leve de `docs/teste-ab-disparos.md`, inclusão de `docs/mcp.md` (só o conjunto de conta, depois de commitado), resumo de `public-api.md` (~3 KB) e FAQ de formato de número brasileiro ainda **não foram feitos**. O G-5 remete ao guia de teste A/B, então esse guia precisa estar na base para a remissão fazer sentido.
