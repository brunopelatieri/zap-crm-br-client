# Caixa de entrada: conversas, abas e filtros

## O que é a Caixa de entrada e onde fica

A Caixa de entrada é a tela de atendimento do ZAP CRM BR, onde a equipe lê e responde as conversas de WhatsApp. Ela fica no menu lateral, item "Caixa de entrada". A tela tem três partes no computador: a lista de conversas à esquerda, a conversa aberta no meio e o painel do contato à direita. No celular aparece uma parte de cada vez, e a seta de voltar leva de volta à lista.

Para receber e enviar mensagens é preciso ter um número conectado em "Configurações". Sem número conectado, a tela mostra o aviso "O WhatsApp® não está conectado. Vá em Configurações para conectar sua conta."

## Abas Chat, Fila, Time e Contatos

No topo da Caixa de entrada ficam as abas. A tela abre na aba "Fila".

- "Chat": conversas atribuídas a você.
- "Fila": conversas sem responsável, que ainda esperam alguém assumir.
- "Time": quadro que mostra as conversas de cada pessoa da equipe. Só aparece para Proprietário e Admin.
- "Contatos": lista de contatos, sem precisar sair da Caixa de entrada.

Quando alguém assume uma conversa da Fila, ela sai da aba "Fila" e passa para a aba "Chat" de quem assumiu. Quando a atribuição é removida, a conversa volta para a "Fila".

## O que cada papel vê na Caixa de entrada

O que aparece na Caixa de entrada depende do papel de cada pessoa na equipe.

- Proprietário e Admin: veem a fila, as próprias conversas e as conversas de todos os colegas.
- Atendente: vê as conversas sem responsável e as conversas atribuídas a ele. Não vê as conversas atribuídas a outro atendente.
- Visualizador: só consegue ler. Vê apenas as conversas da "Fila", não assume, não responde e não recebe atribuições.

Essa proteção vale no sistema inteiro, não é apenas um filtro de tela. Se um Atendente precisar acompanhar uma conversa de um colega, peça a um Admin para atribuí-la a ele.

## Uma conversa sumiu da lista

Sintoma: uma conversa que estava na Caixa de entrada não aparece mais.

Causas mais comuns:

1. O filtro da lista está em "Abertas" (é o padrão) e a conversa foi marcada como "Pendente" ou "Encerrada".
2. Outra pessoa assumiu a conversa: ela saiu da "Fila" e está no "Chat" dessa pessoa.
3. Há um filtro de etiqueta, empresa, canal ou busca ativo.

Como resolver:

1. Clique em "Todas" no filtro da lista.
2. Use "Limpar tudo" nos filtros e apague o texto da busca.
3. Se você é Proprietário ou Admin, procure na aba "Time".

## Status da conversa: Aberta, Pendente e Encerrada

Cada conversa tem um status, escolhido no botão de status no topo da conversa aberta. As opções são:

- "Aberta": atendimento em andamento.
- "Pendente": esperando algo, por exemplo uma informação ou retorno.
- "Encerrada": atendimento terminado.

O status é uma organização interna da equipe: o contato não recebe nenhum aviso quando ele muda. Proprietário, Admin e Atendente podem alterar. O Visualizador não pode, e a tela mostra "Falha ao atualizar o status". Uma automação com o passo de encerrar conversa também pode mudar o status para "Encerrada".

## Cliente respondeu e a conversa encerrada não aparece

Sintoma: o contato mandou mensagem, mas a conversa não aparece na lista.

Causa: a mensagem nova não reabre sozinha uma conversa "Encerrada" ou "Pendente". A conversa continua com o mesmo status, e a lista vem filtrada em "Abertas", que esconde as demais.

Como resolver:

1. Na lista, clique em "Não lidas" (mostra mensagens ainda não lidas em qualquer status) ou em "Todas".
2. Abra a conversa.
3. No botão de status, escolha "Aberta".

Para não perder respostas, confira de tempos em tempos o filtro "Não lidas" nas abas "Chat" e "Fila".

## Filtros da lista: Todas, Não lidas, Abertas, Pendentes, Encerradas

Acima da lista de conversas há botões de filtro, cada um com a quantidade de conversas entre parênteses.

- "Todas": todas as mensagens, em qualquer status.
- "Não lidas": só conversas com mensagens ainda não lidas.
- "Abertas": conversas com status aberto. É o filtro que vem selecionado.
- "Pendentes": conversas pendentes.
- "Encerradas": conversas encerradas.

Só um desses filtros fica ativo por vez. Cada aba ("Chat" e "Fila") guarda o próprio filtro enquanto a tela está aberta. Ao recarregar a página, o filtro volta para "Abertas". A lista é ordenada pela mensagem mais recente, com a mais nova em cima.

## Filtrar por etiquetas, empresa e canal

Além do status, a lista de conversas pode ser filtrada por:

- "Etiquetas": escolha uma ou mais. A lista mostra conversas cujo contato tenha qualquer uma das etiquetas marcadas, não todas ao mesmo tempo.
- "Empresa": escolha uma empresa cadastrada no contato, ou "Todas as empresas". A lista de empresas é montada a partir das conversas carregadas.
- Canal: o seletor com "Todos os canais" só aparece quando a conta tem mais de um número conectado.

Para voltar a ver tudo, use "Limpar tudo". Se nenhuma conversa combinar com os filtros, a tela mostra "Nenhuma conversa encontrada".

## Como buscar uma conversa

A busca "Buscar conversas..." da Caixa de entrada procura no nome do contato, no telefone e no texto da última mensagem de cada conversa. Ela não vasculha o histórico inteiro: uma palavra enviada há várias mensagens não é encontrada.

Para achar uma conversa antiga:

1. Clique em "Todas", para incluir conversas encerradas.
2. Busque pelo nome ou pelo telefone do contato.
3. Se não achar, abra a aba "Contatos" e procure por nome, telefone ou e-mail.

A busca vale apenas para a aba em que você está. Uma conversa atribuída a um colega não aparece na busca da sua aba "Chat".

## O que cada conversa mostra na lista

Cada item da lista de conversas mostra o nome do contato (ou "Desconhecido"), o começo da última mensagem, o horário, um ponto colorido do status, até três etiquetas e, se houver, o número de mensagens não lidas. O ponto colorido indica: cor principal do sistema para aberta, âmbar para pendente e cinza para encerrada.

Quando a última mensagem foi apagada, o trecho mostra "Mensagem apagada". Em contas com mais de um número, um selo indica por qual canal a conversa passa. Cada item tem também o atalho "Gerenciar etiquetas" e, na aba "Fila", o atalho "Assumir conversa".

## Conversas não lidas

Uma conversa fica como não lida quando o contato envia uma mensagem. O número ao lado dela mostra quantas mensagens chegaram. Quando Proprietário, Admin ou Atendente abre a conversa, o contador zera para a conta toda. O Visualizador pode ler, mas não zera o contador.

No menu lateral, um ponto ao lado de "Caixa de entrada" avisa que há conversas não lidas quando você está em outra tela.

Para ver só o que falta ler, clique em "Não lidas". Não existe a opção de marcar uma conversa como não lida de novo: para lembrar de um retorno, mude o status para "Pendente" ou crie uma etiqueta.

## Como colocar etiquetas em uma conversa

As etiquetas pertencem ao contato, então aparecem em todas as conversas dele.

1. Na lista, clique em "Gerenciar etiquetas" na conversa, ou abra o painel do contato e clique no botão de adicionar da seção "Etiquetas".
2. Na janela "Etiquetas de" (seguida do nome), marque ou desmarque.
3. Feche a janela.

Proprietário, Admin e Atendente marcam e desmarcam. Só Proprietário e Admin criam uma etiqueta nova, digitando o nome no campo "Buscar ou criar etiqueta..." e escolhendo a cor. O Atendente vê a mensagem "Só administradores podem criar novas etiquetas." O Visualizador só consulta.

## Painel do contato ao lado da conversa

No computador, o painel "Informações do contato" fica à direita da conversa. Ele pode ser escondido e mostrado pelo botão no topo da conversa. Em telas pequenas ele não aparece.

O painel mostra o nome, a empresa, o telefone (clique para copiar), o e-mail e o botão "Editar contato". Também traz as seções "Formulários" respondidos, "Etiquetas", "Negócios" e "Notas". Quando o mesmo contato tem conversa em mais de um número, aparece "Também neste contato", com o atalho para abrir a outra conversa ou "Falar por este canal". Se a área do contato estiver disponível na conta, o painel também mostra o acesso dele.

## Notas internas sobre o contato

As notas são observações da equipe sobre o contato. O contato nunca as vê. No painel do contato, escreva no campo "Adicionar uma nota..." da seção "Notas" e confirme. Adicionar nota exige papel de Atendente, Admin ou Proprietário.

A nota fica ligada ao contato, por isso aparece em qualquer conversa dele e no quadro da aba "Time", que mostra o trecho da nota mais recente. No painel da Caixa de entrada não há botão para editar ou apagar uma nota. Para excluir uma nota, abra o contato na tela "Contatos" ou na aba "Contatos" e use a área de notas.

## Criar um negócio no funil a partir da conversa

Para colocar um contato no funil (Kanban de vendas) sem sair da conversa:

1. Abra o painel do contato e, em "Negócios", clique em "Novo negócio".
2. Escolha o "Funil" e a "Etapa" e ajuste o "Título".
3. Em "Mais opções", informe valor, moeda e responsável, se quiser.
4. Clique em "Criar negócio".

Proprietário, Admin e Atendente podem criar. Se aparecer "Nenhum funil configurado nesta conta.", um Proprietário ou Admin precisa criar o funil em "Funis". O responsável do negócio é independente de quem atende a conversa.

## Como ver as conversas de um colega

Proprietário e Admin podem acompanhar o atendimento de outra pessoa.

1. Na aba "Chat", clique no seletor com o ícone de olho, que mostra "Minhas conversas".
2. Escolha o nome do colega.
3. A tela avisa "Vendo a carteira de" seguido do nome, e lista as conversas atribuídas a ele.
4. Para voltar, clique em "Voltar às minhas conversas" ou escolha "Minhas conversas".

Atendente e Visualizador não têm esse seletor. A aba "Time" também permite supervisionar, mostrando todos os atendentes lado a lado. Se você, como Proprietário ou Admin, responder uma conversa que já é de outra pessoa, ela continua atribuída a essa pessoa.

## Aba Contatos da Caixa de entrada

A aba "Contatos" da Caixa de entrada lista contatos sem sair do atendimento. Proprietário e Admin veem todos os contatos da conta, com o texto "Todos os contatos da conta". O Atendente vê primeiro os "Contatos das suas conversas", com o link "Ver todos os contatos da conta".

É possível buscar por nome, telefone ou e-mail, usar "Filtrar por etiquetas" e, com mais de um número, "Filtrar por canal". A lista é dividida em páginas. Clicar em um contato abre os detalhes, onde há o botão "Enviar template". Com filtro de etiqueta ou canal ativo, a lista considera todos os contatos da conta.

## A tela diz que a conversa não está mais disponível

Sintoma: ao abrir uma conversa, ou um link de notificação, aparece "Esta conversa não está mais disponível" ou "Conversa não encontrada".

Causas:

1. A conversa foi assumida ou atribuída a outra pessoa, e o seu papel de Atendente não permite vê-la.
2. A conversa ou o contato foi removido.

Como resolver:

1. Volte à lista e confira as abas "Chat" e "Fila".
2. Peça a um Proprietário ou Admin para verificar na aba "Time" quem está com a conversa, e reatribuir para você se for o caso.

## Mensagens novas não aparecem na tela

Sintoma: o contato já mandou mensagem, mas a tela da Caixa de entrada não atualiza.

A Caixa de entrada atualiza sozinha e volta a sincronizar quando a aba do navegador é aberta de novo ou a internet volta.

Como resolver:

1. No topo da conversa, clique em "Atualizar".
2. Recarregue a página do navegador.
3. Clique em "Todas" no filtro, caso a conversa esteja como "Encerrada" ou "Pendente".
4. Confira em "Configurações" se o número continua conectado. Se o problema for do número, a mensagem não chega ao sistema.

## O que a Caixa de entrada não faz

Na Caixa de entrada do ZAP CRM BR não existem estas funções:

- Arquivar ou fixar conversa.
- Marcar uma conversa como não lida.
- Excluir a conversa inteira. É possível apagar mensagens enviadas, uma a uma.
- Buscar palavras em todo o histórico das conversas pela lista.
- Criar ou administrar grupos de WhatsApp.

Para organizar o atendimento, use o status ("Aberta", "Pendente", "Encerrada"), as etiquetas e a atribuição a um responsável.
