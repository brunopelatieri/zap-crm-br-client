# Painel inicial e tela de Atividades

## O que é o Painel e quem vê

O "Painel" é a primeira tela do ZAP CRM BR depois do login, no menu lateral. Mostra quatro cartões de números, atalhos, o gráfico de mensagens por dia, o valor do funil por etapa, o tempo médio de primeira resposta e a atividade recente. Os números são da conta inteira para todos os papéis: um Atendente vê o mesmo total de conversas que o Admin, ainda que só abra as dele. Os dias são contados pelo horário do seu aparelho. O Painel não tem filtro por atendente, canal ou período, a não ser o seletor de dias do gráfico de mensagens. Não há botão para baixar relatório.

## Cartão Conversas ativas

O cartão "Conversas ativas" do Painel conta todas as conversas da conta que estão com status "Aberta" agora. Conversas "Pendente" ou "Encerrada" ficam fora, mesmo que o cliente tenha escrito hoje. A linha pequena embaixo, "novos hoje vs. ontem", compara quantas conversas abertas foram criadas hoje com quantas foram criadas ontem. Essa linha fala de conversas novas, não da variação do total. Seta para cima é aumento, seta para baixo é queda, e "Sem alteração" indica empate.

## Cartão Novos contatos hoje

O cartão "Novos contatos hoje" do Painel conta os contatos cadastrados desde a meia-noite, no horário do seu aparelho. Entram os criados à mão, importados, recebidos por mensagem, por formulário ou por integração. A comparação "vs. ontem" usa o dia de ontem inteiro, então de manhã é normal aparecer uma queda. Uma importação grande faz o número do dia disparar, mesmo sem clientes novos de verdade.

## Cartão Valor em negócios abertos

O cartão "Valor em negócios abertos" do Painel soma o valor de todos os negócios ainda abertos, de todos os funis, e mostra embaixo quantos são. Negócios marcados como ganhos ou perdidos não entram. A soma é exibida na moeda padrão da conta, sem conversão: se há negócios gravados em moedas diferentes, os valores são somados como números. Se o total aparece em dólar, troque a moeda em "Configurações" → "Negócios e moeda"; os negócios já salvos mantêm a moeda deles.

## Cartão Mensagens enviadas hoje

O cartão "Mensagens enviadas hoje" do Painel conta as mensagens enviadas pela equipe desde a meia-noite: respostas na Caixa de entrada, envios por integração e, no QRCode, o que foi digitado no celular conectado. Não entram as respostas automáticas de automações, fluxos e agente de IA. As mensagens de disparo em massa também não entram nessa conta no momento do envio. Por isso o número pode ser bem menor que o total que saiu do seu número no dia. Para o resultado de uma campanha, abra "Disparos".

## Atalhos do Painel

Abaixo dos cartões, o Painel do ZAP CRM BR tem quatro atalhos:

- "Novo contato": leva à tela "Contatos".
- "Novo negócio": leva a "Funis".
- "Novo disparo": abre a criação de um disparo.
- "Nova automação": abre a criação de uma automação.

Os dois primeiros só levam à tela; lá, use o botão de criar. Os atalhos aparecem para todos, mas quem é Visualizador não consegue criar nada.

## Gráfico Conversas ao longo do tempo

O gráfico "Conversas ao longo do tempo" do Painel mostra, apesar do nome, a quantidade de mensagens por dia: "Recebidas" (dos clientes) e "Enviadas" (da equipe e das respostas automáticas). Você escolhe 7, 30 ou 90 dias; o padrão é 30. Passe o mouse sobre um dia para ver os números. Mensagens apagadas pela limpeza de retenção deixam de ser contadas. Em contas com volume muito grande, confira os números com cuidado e fale com o suporte se parecerem incompletos.

## Valor do funil por etapa

O gráfico "Valor do funil" do Painel divide os negócios abertos por etapa, com o valor e a quantidade de cada uma e o total no meio. Entram as etapas de todos os funis; etapas sem negócio aberto ficam escondidas. Se você tem vários funis com etapas de mesmo nome, elas aparecem separadas. Se aparece "Nenhum negócio aberto ainda", crie negócios em "Funis". Negócios ganhos ou perdidos não são mostrados nesse gráfico.

## Tempo médio de primeira resposta

O gráfico "Tempo médio de primeira resposta" do Painel mede os minutos entre a primeira mensagem do cliente ainda sem resposta e a resposta seguinte, seja de uma pessoa ou automática. Considera os últimos 14 dias, separados por dia da semana em que o cliente escreveu, e mostra a média de "Esta semana:" e de "Semana passada:". A marca "meta de 5min" é uma referência fixa, que não dá para mudar. Mensagens de noite e fim de semana também contam, por isso a média pode subir.

## Atividade recente no Painel

O bloco "Atividade recente" do Painel lista os acontecimentos da conta nos últimos 90 dias, como contatos criados, negócios movidos, campanhas disparadas e automações que falharam. Começa mostrando 5 itens e permite ver 10, 20 ou 50. O link "Ver tudo →" abre a tela "Atividades". Proprietário e Admin veem tudo da conta; o Atendente vê apenas o que ele mesmo fez; o Visualizador não vê registros. Mensagens comuns de conversa não aparecem nessa lista.

## O que é a tela Atividades e quem acessa

A tela "Atividades", no menu lateral, é o registro de auditoria da conta: quem fez o quê e quando. O título da tela é "Atividade da conta". Só Proprietário e Admin têm acesso; o Atendente e o Visualizador não veem o item no menu e, se abrirem o endereço, recebem "É preciso ter o papel de administrador ou superior para ver o registro de atividade da conta.". Cada linha mostra o que aconteceu, data e hora, o papel de quem fez e o canal, quando houver.

## Filtros da tela Atividades

A tela "Atividades" tem os filtros:

1. "Período": "Hoje", "Últimos 7 dias", "Últimos 30 dias" (padrão) ou "Últimos 90 dias".
2. "Usuário": "Todos", "Sistema" ou um membro da equipe.
3. "Tipo": mensagens, conversas, contatos, negócios, campanhas, automações, fluxos, canais, equipe, plano, webhooks, formulários ou agente de IA.
4. "Canal": aparece quando há canais.
5. "Buscar por nome…": procura pelo nome do item.

"Limpar filtros" volta ao padrão, e "Carregar mais" traz os próximos 50.

## O que a tela Atividades registra

A tela "Atividades" do ZAP CRM BR registra, entre outros:

- mensagens apagadas, conversas atribuídas, transferidas e exportadas;
- contatos criados, editados, excluídos, importados, exportados e pedidos de descadastro;
- negócios criados, movidos e excluídos;
- campanhas criadas, disparadas, agendadas, bloqueadas e excluídas;
- automações e fluxos criados, ativados, desativados e com falha;
- canais conectados e desconectados, convites, mudança de papel e remoção de membros;
- mudanças de plano, formulários e ações do agente de IA.

Não guarda o histórico de logins.

## Por que um evento não aparece em Atividades

Se algo não aparece na tela "Atividades" do ZAP CRM BR, verifique:

- o "Período": o padrão mostra só os últimos 30 dias;
- o filtro "Canal": contatos, negócios e plano não têm canal e ficam ocultos, com um aviso de quantos eventos foram escondidos;
- a data: o registro começou quando o recurso foi instalado, então nada anterior aparece;
- o tipo de ação: nem toda edição feita na tela é registrada.

A própria tela avisa que o registro pode ter falhas. Ele também não pode ser editado nem apagado por você, e não há botão para exportar a lista.

## Nomes que aparecem como autor em Atividades

Na tela "Atividades" do ZAP CRM BR, o autor de um evento pode ser:

- o nome de um membro da equipe;
- "Sistema": rotinas automáticas, como disparos agendados e automações;
- "API": uma integração usando chave de API;
- "Agente de IA": ação feita pela inteligência artificial no atendimento;
- "Suporte da plataforma": ajuste feito pela equipe que administra o sistema;
- "O contato": ação do próprio cliente, como responder um formulário.

O texto "Detalhes:" no fim da linha é só uma referência interna e não abre nada.

## Os números do Painel parecem errados

Sintoma: o número do Painel não bate com o que você contou.

Causas comuns:

1. Cartão de enviadas não inclui respostas automáticas nem disparos.
2. "Conversas ativas" conta só as abertas, não as pendentes.
3. A comparação "vs. ontem" usa o dia inteiro de ontem.
4. O Painel mostra a conta toda, não só as suas conversas.
5. Valores de negócios em moedas diferentes são somados sem conversão.

Como resolver: recarregue a página, confira as regras acima e, se ainda houver diferença, fale com o suporte dizendo qual cartão e qual número esperava.
