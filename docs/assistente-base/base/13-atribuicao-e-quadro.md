# Atribuição de conversas e quadro do time

## Como funciona a atribuição de conversas

Cada conversa da Caixa de entrada pode ter um responsável. Sem responsável, ela fica na aba "Fila", visível para quem atende. Com responsável, ela aparece na aba "Chat" dessa pessoa. Proprietário e Admin continuam vendo todas; um Atendente deixa de ver as conversas atribuídas a outros.

A atribuição vale por conversa, e o mesmo contato pode ter conversas em canais diferentes com responsáveis diferentes. Atribuir uma conversa não muda o responsável de um negócio no funil.

## Como assumir uma conversa da fila

1. Abra a aba "Fila".
2. Clique em "Assumir conversa" no item da lista (no computador, o atalho aparece ao passar o mouse).
3. A conversa vai para a sua aba "Chat" e abre.

Outra forma é abrir a conversa e responder: a primeira resposta enviada também atribui a conversa a você. Proprietário, Admin e Atendente podem assumir; o Visualizador não. Também dá para usar o botão "Atribuir" no topo da conversa e escolher o seu nome.

## Esta conversa acabou de ser atendida por outro agente

Sintoma: ao assumir ou responder aparece "Esta conversa acabou de ser atendida por outro agente" ou "Outro agente acabou de assumir esta conversa".

Causa: duas pessoas tentaram pegar a mesma conversa ao mesmo tempo, e a primeira venceu. O sistema não deixa dois responsáveis.

Como resolver:

1. Escolha outra conversa na "Fila".
2. Se for preciso transferir para você, peça a um Proprietário ou Admin.
3. Se o texto que você ia enviar ficou no campo, avise o colega responsável antes de responder.

## Como atribuir ou transferir uma conversa para um colega

1. Abra a conversa.
2. No topo, clique em "Atribuir" (ou no botão que mostra o responsável atual).
3. Escolha o nome da pessoa. O seu aparece marcado com "(eu)".

Só Proprietário e Admin podem atribuir a outra pessoa, inclusive passar a conversa de um atendente para outro. Um Atendente vê apenas o próprio nome nessa lista, para assumir. Visualizadores nunca aparecem, porque não podem receber conversas. Quem é atribuído por outra pessoa recebe uma notificação.

## Como devolver uma conversa para a fila

1. Abra a conversa atribuída.
2. Clique no botão de atribuição no topo.
3. Escolha "Remover atribuição".

A conversa volta para a aba "Fila" e qualquer pessoa que atende pode assumir. O próprio responsável, um Proprietário ou um Admin podem fazer isso. Um Atendente que quer passar a conversa para um colega deve devolvê-la à fila e avisar o colega, ou pedir a um Admin que transfira.

## Aviso quando atribuem uma conversa a você

Quando outra pessoa, ou uma automação, atribui uma conversa a você, aparece a notificação "Nova conversa atribuída" no menu "Notificações", com o nome do contato. Clicar nela abre a conversa. Se você mesmo assumir, não há aviso.

A tela "Notificações" também tem a opção "Marcar todas como lidas". O número ao lado do menu mostra quantas notificações não foram lidas. Essas notificações são vistas dentro do sistema; não são mensagens no seu WhatsApp pessoal.

## A bolinha de presença ao lado dos nomes

Nas listas de atribuição, no quadro "Time" e na tela de membros há uma bolinha de presença:

- Verde: a pessoa está online, com o sistema aberto e em uso.
- Âmbar: ausente, sem atividade por cerca de 5 minutos ou com a aba escondida.
- Cinza: offline, sem sinal há mais de um minuto.

A presença é só informativa: ela não impede atribuir uma conversa a quem está offline nem distribui atendimentos. Os textos que aparecem ao passar o mouse estão em inglês.

## O que é a aba Time, o quadro de atribuição

A aba "Time" é um quadro em colunas que mostra quem está com cada conversa. Só Proprietário e Admin veem a aba.

A primeira coluna é "Não atribuídos" (a fila) e depois vem uma coluna para cada pessoa que pode atender: Proprietário, Admin e Atendente. Entram no quadro apenas conversas com status "Aberta" ou "Pendente". Conversas encerradas não aparecem. O número no alto de cada coluna é o total de conversas dela.

## O que cada cartão do quadro mostra

Cada cartão da aba "Time" é uma conversa e mostra o nome do contato, o horário da última mensagem, o número de mensagens não lidas, o trecho da nota interna mais recente, até três etiquetas e um selo do funil no formato nome do funil e etapa. O selo do funil é apenas informativo e fica esmaecido quando o negócio já foi encerrado.

Clicar no cartão abre a conversa. No botão de três pontos há "Abrir conversa", "Editar contato" e "Mover para".

## Como mover conversas no quadro

1. Abra a aba "Time".
2. Arraste o cartão e solte na coluna da pessoa, ou na coluna "Não atribuídos" para devolver à fila.
3. Em celular ou teclado, use o botão de três pontos e escolha "Mover para".

Aparece "Conversa atribuída a" seguido do nome, ou "Conversa devolvida à fila". O quadro atualiza sozinho quando colegas assumem conversas. Quando uma coluna passa de 50 conversas, use "Carregar mais" para ver o restante.

## Erros ao mover um cartão no quadro

Sintoma: o cartão volta para o lugar e aparece um aviso.

- "Outro agente acabou de assumir esta conversa": alguém pegou antes.
- "Este membro não pode mais receber conversas": a pessoa saiu da equipe ou virou Visualizador.
- "Esta conversa não está mais disponível": foi removida ou deixou de estar acessível.
- "Você não tem permissão para esta ação": o seu papel não permite.
- "Muitas ações seguidas. Aguarde alguns segundos.": espere e repita.
- "Falha ao mover a conversa": recarregue a página e tente de novo.

## O quadro Time não é o funil de vendas

A aba "Time" organiza conversas por responsável. O funil de vendas (Kanban de negócios) fica no menu "Funis" e organiza negócios por etapa. São coisas separadas: mover um cartão no quadro "Time" não muda a etapa de um negócio, e mover um negócio no funil não muda quem atende a conversa.

No quadro "Time" não há como criar colunas, mudar nomes de colunas ou criar status extras. As colunas seguem a equipe.

## Atribuição automática por automações

Nas "Automações", o passo "Atribuir conversa" pode entregar a conversa sozinho. No campo "Modo" há "Atendente específico", que manda para a pessoa escolhida em "Atendente", e "Rodízio".

Atenção: hoje o "Rodízio" não alterna entre as pessoas, então prefira "Atendente específico". Se a pessoa escolhida saiu da equipe ou é Visualizador, a conversa não é atribuída e fica onde está. Não há distribuição automática por presença ou por carga de trabalho.

## Transferir para um humano em um fluxo

Nos "Fluxos", o nó "Transferir para atendente" encerra o fluxo e passa o atendimento para a equipe. No editor não há campo para escolher o atendente, só uma nota interna: a conversa fica para a equipe assumir.

Atenção: ao transferir, a conversa muda para o status "Pendente". A lista vem filtrada em "Abertas", então ela pode parecer que sumiu. Para encontrá-la, clique em "Pendentes" ou "Todas" e depois mude o status para "Aberta" ao atender. Quando um atendente responde uma conversa com fluxo ativo, o fluxo daquela conversa é pausado.

## A IA está respondendo nesta conversa: como assumir

Se a resposta automática da IA estiver ligada e a conversa não tiver responsável, o topo mostra "O assistente de IA está respondendo automaticamente" com o botão "Assumir".

1. Clique em "Assumir".
2. A IA é pausada nesta conversa e a conversa é atribuída a você.
3. Responda normalmente.

Aparece "Você assumiu esta conversa.". Proprietário, Admin e Atendente podem assumir. A pausa vale só para aquela conversa; as outras continuam com a IA.

## Como pausar ou reativar a IA em uma conversa

Para pausar a IA em uma conversa, clique em "Assumir" no aviso do topo, ou apenas atribua a conversa a alguém: com responsável, a IA não responde.

Para voltar a usar a IA, quando aparecer "O assistente de IA está pausado aqui", clique em "Retomar IA". Isso remove a atribuição, devolve a conversa à fila, apaga a nota de transferência e zera a contagem de respostas automáticas daquela conversa. O próprio responsável, um Proprietário ou um Admin podem reativar.

## Quando a IA transfere o atendimento para um humano

Quando a IA não consegue ajudar, ou o assistente decide passar para uma pessoa, ela para de responder naquela conversa, deixa uma nota curta sobre o que aconteceu e, se configurado, atribui a conversa à pessoa escolhida em "Transferir para", na tela "Agentes de IA". Sem escolha, ou se a pessoa não puder mais atender, a conversa fica na fila.

O aviso "O assistente de IA está pausado aqui" mostra a nota. O status da conversa não muda.

## Por que a IA não responde nesta conversa

Sintoma: a resposta automática está ligada, mas a IA não responde um contato.

Causas possíveis:

1. A conversa tem responsável.
2. A IA foi pausada ali ("Assumir" ou transferência).
3. Há uma automação ativa que responde mensagens novas ou palavra-chave naquele canal.
4. O limite de "Máximo de respostas automáticas por conversa" foi atingido.
5. O plano não inclui IA.

Como resolver: retire o responsável ou use "Retomar IA", revise as automações ativas, ajuste o limite em "Agentes de IA" e confira "Plano e uso".
