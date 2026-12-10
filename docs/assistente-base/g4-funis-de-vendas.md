# Funis de vendas: etapas e negócios

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

- Proprietário e Admin: criam, renomeiam, ordenam e excluem funis e etapas, e mudam a moeda padrão em Configurações → Negócios e moeda.
- Atendente: cria, edita, move, marca como Ganho ou Perdido e exclui negócios.
- Visualizador: só consulta. Os botões de criar ficam desativados.

## O que é um funil e uma etapa

Um funil é um quadro com colunas. Cada coluna é uma etapa e cada cartão é um negócio (uma oportunidade de venda ligada a um contato). Uma conta pode ter vários funis; escolha no seletor no alto da tela (Selecionar funil).

Se a conta ainda não tem funil, quem abre Funis com perfil de Proprietário ou Admin recebe o funil "Funil de Vendas", com as etapas Novo Lead, Qualificado, Proposta Enviada, Negociação e Ganho. O Atendente vê "Ainda sem funis" até um Admin criar um.

No topo do quadro aparecem totais como Total de negócios, Valor do funil e Valor ponderado. Negócios Perdidos ficam fora deles.

## Criar um funil

1. No menu lateral, abra Funis.
2. Clique em Adicionar funil.
3. Em Nome do funil, digite o nome (por exemplo, Vendas Corporativas).
4. Clique em Criar funil. As etapas padrão (Novo Lead até Ganho) são criadas sozinhas.

O botão fica desativado para quem não é Proprietário nem Admin.

## Criar, renomear, ordenar e excluir etapas

1. Em Funis, abra o seletor de funil e clique em Gerenciar funis. Abre a janela Gerenciar funil.
2. Para renomear uma etapa, edite o nome dela. Para mudar a cor, use Mudar cor.
3. Para reordenar, arraste a etapa pela alça (Arraste para reordenar).
4. Para criar uma etapa, digite em Nome da nova etapa e clique em Adicionar. Ela entra no fim da lista.
5. Clique em Salvar alterações para gravar nomes, cores e ordem. Aparece "Funil salvo".

Só dá para excluir uma etapa vazia; senão a tela avisa "Mova ou exclua os negócios desta etapa primeiro". A exclusão da etapa vale na hora, sem esperar o Salvar alterações.

Para apagar o funil inteiro, use o botão Excluir funil e confirme. Não dá para desfazer. Trate como exclusão definitiva dos negócios do funil. [VERIFICAR: a tela diz "arquivar" os negócios, mas o banco apaga os negócios junto com o funil — messages/pt-BR.json (Pipelines.settings.deletePipelineDesc) e supabase/migrations/001_initial_schema.sql]

## Criar um negócio

Pelo funil:

1. Em Funis, clique em Adicionar negócio (no topo, ou dentro da coluna da etapa desejada).
2. No painel Novo negócio, preencha Título, Contato e Etapa. Valor, Moeda, Data prevista de fechamento, Atribuído a e Notas são opcionais.
3. Clique em Criar negócio.

Título, contato e etapa são obrigatórios ("Título, contato e etapa são obrigatórios").

Pela Caixa de entrada: no painel lateral do contato, na seção Negócios, clique no botão Novo negócio. Escolha Funil, Etapa e Título; Valor, Moeda e Atribuído a ficam em Mais opções. Esse painel lateral só aparece em telas largas (computador); no celular, crie o negócio em Funis. Sem funil, a janela mostra "Nenhum funil configurado nesta conta." e o link Configurar funis.

## Mover, editar, marcar Ganho ou Perdido e excluir

- Mover: arraste o cartão para outra coluna.
- Editar: clique no cartão para abrir Editar negócio e use Salvar alterações.
- Ganho ou Perdido: no painel do negócio, na seção Status, clique em Ganho ou Perdido. Para voltar atrás, use Reabrir negócio. Isso só muda o selo do cartão; o cartão não muda de coluna. Ter uma etapa chamada "Ganho" é outra coisa.
- Excluir: Excluir negócio e depois Confirmar.

## Valor, moeda e responsável do negócio

Valor e Moeda ficam no cartão. A moeda padrão da conta é definida em Configurações → Negócios e moeda (campo Moeda padrão, só Proprietário e Admin alteram). Negócios já criados mantêm a moeda em que foram salvos. O total de cada coluna soma os valores sem converter moedas; misturar moedas no mesmo funil gera um total sem sentido.

Em Atribuído a você escolhe um membro da equipe como responsável pelo negócio, ou Não atribuído. Ele é independente do atendente da conversa.

## Ligação com o contato e com a conversa

Todo negócio pertence a um contato. O cartão mostra o contato, ou "Sem contato" se ele foi excluído.

No painel do negócio, o link Vincular à conversa abre a conversa mais recente do contato na Caixa de entrada. O negócio em si não guarda a conversa; o link é só um atalho. A mensagem "Nenhuma conversa disponível para vincular" aparece quando o contato nunca conversou ou quando a conversa está com outro atendente. O Atendente só enxerga as conversas atribuídas a ele e a fila.

## Etiquetas, campos personalizados e quem vê o quê

O negócio não tem etiquetas nem campos personalizados próprios. Eles ficam no contato (Configurações → Campos e etiquetas): Admin e Proprietário criam etiquetas, e o Atendente aplica ou remove.

Qualquer membro da equipe vê todos os negócios do funil. A restrição por atendente vale para conversas, não para negócios. [VERIFICAR: se o Atendente também enxerga todos os contatos da conta — docs/spec-042-supervisao-e-escopo-de-contatos.md, seção D2]

## Mover de etapa dispara automação?

Não. Nenhum gatilho de Automações reage à mudança de etapa de um negócio. O contrário existe: uma Automação pode ter o passo Criar negócio, um Formulário pode criar negócio conforme a pontuação, e um Agente de IA pode criar ou mover negócios se o Admin ligar essas ferramentas em Agentes de IA. Veja o guia de Automações e Fluxos.

## Limites do plano que afetam este recurso

O plano não define limite de funis, etapas nem negócios. O limite que pesa aqui é o de contatos, porque todo negócio precisa de um contato: o limite depende do seu plano; veja em Plano e uso. Com a conta suspensa, a tela avisa que a criação de novos registros fica bloqueada. [VERIFICAR: se a suspensão bloqueia a criação de negócios — src/components/plan, supabase/migrations/067_plans_and_quotas.sql]

## Erros comuns e como resolver

### "Ainda sem funis" ou "Nenhum funil configurado nesta conta."

Nenhum funil foi criado. Peça a um Admin ou Proprietário para criar em Funis → Adicionar funil.

### Botão Adicionar funil desativado ou "Falha ao criar funil"

Só Proprietário e Admin criam funis.

### "Mova ou exclua os negócios desta etapa primeiro"

A etapa ainda tem negócios. Arraste os cartões para outra etapa e tente de novo.

### "Falha ao mover negócio"

A mudança não foi gravada. Recarregue e tente de novo.

### "Você não tem permissão para criar negócios."

O seu papel é Visualizador. Peça a um Admin para mudar o seu papel.

### "A etapa escolhida não existe mais. Selecione outra."

Um Admin excluiu a etapa enquanto você preenchia. Escolha outra.

## Quando falar com o suporte

Fale com o suporte se um cartão sumiu, se "Falha ao mover negócio" se repetir ou se aparecer "Seu perfil não está vinculado a uma conta." depois de sair e entrar de novo. Informe: nome do funil, título do negócio, o que você fez, o texto exato do erro, seu papel e o horário.

---

## Fontes (não carregar na base)

- src/app/(dashboard)/pipelines/page.tsx
- src/components/pipelines/pipeline-board.tsx, pipeline-settings.tsx, deal-form.tsx, deal-card.tsx, pipeline-analytics.tsx
- src/components/inbox/deal-picker/deal-picker-dialog.tsx, src/components/inbox/contact-sidebar.tsx
- src/lib/pipelines/deals.ts, src/lib/pipelines/default-stages.ts, src/lib/auth/roles.ts
- src/components/settings/deals-settings.tsx, src/lib/plans/types.ts
- supabase/migrations/001_initial_schema.sql, 017_account_sharing.sql (políticas de acesso), 004_contact_delete_set_null.sql
- messages/pt-BR.json (namespaces Pipelines, Inbox.dealPicker, Settings.deals, Plan, Sidebar)
- docs/context/inbox-atribuicao.md, docs/spec-043-quadro-de-atribuicao.md, docs/spec-inbox-kanban-integration.md, docs/spec-042-supervisao-e-escopo-de-contatos.md, docs/spec-inbox-tag-management.md
- src/lib/automations/schema.ts, src/lib/channels/ingest.ts (ausência de gatilho por etapa)
