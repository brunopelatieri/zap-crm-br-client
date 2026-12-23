# Funis de vendas e negócios (Kanban)

## O que são funis, etapas e negócios

O menu "Funis" mostra o quadro Kanban de vendas. Um funil é o processo de venda; as etapas são as colunas; um negócio é o cartão de uma oportunidade, sempre ligado a um contato. Você pode ter vários funis, por exemplo um para vendas e outro para renovação. Para trocar de funil, use o seletor no topo da tela. Ao abrir a página, o funil mais antigo aparece primeiro. O plano não limita a quantidade de funis nem de negócios.

## Quem pode mexer em funis e negócios

Todos os membros da conta veem os funis e os negócios. Criar, mover, editar, ganhar, perder e excluir negócios exige Atendente, Admin ou Proprietário. Criar funil, renomear, mexer nas etapas e excluir funil exige Admin ou Proprietário. O Visualizador só consulta. Atenção: se alguém sem permissão tentar alterar, a tela pode mostrar a mudança ou um aviso de sucesso sem ter gravado nada; ao recarregar a página, volta como era.

## Como criar um funil

1. Abra "Funis".
2. Clique em "Adicionar funil".
3. Digite o "Nome do funil".
4. Clique em "Criar funil".

O funil novo nasce com as etapas Novo Lead, Qualificado, Proposta Enviada, Negociação e Ganho, que você pode renomear depois. Se a conta ainda não tem nenhum funil, o sistema cria o "Funil de Vendas" com essas etapas quando um Admin abre a página.

## Como editar as etapas do funil

1. No seletor de funil, escolha o funil e clique em "Gerenciar funis".
2. Na janela "Gerenciar funil", altere o nome, a cor ou a ordem das etapas (arraste pela alça).
3. Para criar etapa, escolha a cor, digite o nome em "Nome da nova etapa" e clique em "Adicionar".
4. Clique em "Salvar alterações".

A nova etapa é gravada na hora, mesmo que você cancele a janela. A última etapa da lista é considerada a de fechamento no "Valor ponderado".

## Como excluir uma etapa do funil

Na janela "Gerenciar funil", clique no ícone de lixeira da etapa. Se houver negócios nela, aparece "Mova ou exclua os negócios desta etapa primeiro". Arraste os cartões para outra etapa no quadro e tente de novo. A etapa vazia é excluída na hora, sem confirmação. Se um formulário, uma automação ou o Agente de IA usava essa etapa para criar negócios, revise essa configuração.

## Excluir um funil apaga os negócios

Excluir um funil apaga definitivamente o funil, as etapas e todos os negócios dele, inclusive os ganhos e perdidos. A janela diz "arquivar", mas não há arquivo nem como recuperar. Antes de excluir, confira se quer mesmo perder esses registros; não há exportação de negócios pela tela.

1. Em "Gerenciar funil", clique em "Excluir funil".
2. Confirme em "Excluir funil".

Depois, revise formulários, automações e o Agente de IA que criavam negócios nesse funil.

## Como criar um negócio pelo quadro

1. Em "Funis", clique em "Adicionar negócio" no topo, ou no botão de adicionar no rodapé da coluna.
2. Preencha "Título", "Contato" e "Etapa", que são obrigatórios.
3. Opcionalmente, "Valor", "Moeda", "Data prevista de fechamento", "Atribuído a" e "Notas".
4. Clique em "Criar negócio".

O contato precisa existir antes, em "Contatos". O campo "Contato" é uma lista sem busca; se o contato não aparecer, crie o negócio pela conversa.

## Como criar um negócio a partir da conversa

Na Caixa de entrada, abra a conversa e, no painel de informações do contato, na parte "Negócios", clique em "Novo negócio". O negócio já fica ligado ao contato. Escolha o "Funil" e a etapa, informe o título e, se quiser, abra "Mais opções" para valor, moeda e responsável. Se aparecer "Nenhum funil configurado nesta conta.", um Admin precisa criar o funil em "Funis".

## Negócios criados automaticamente

Além do cadastro manual, um negócio pode ser criado:

1. Por uma automação com o passo "Criar negócio".
2. Por um formulário de captação, conforme a faixa de pontuação.
3. Pelo Agente de IA, quando a ferramenta de criar negócios está liberada, limitada aos funis e etapas permitidos.

Não existe gatilho de automação para quando um negócio muda de etapa, é ganho ou perdido.

## Como mover, editar e excluir negócios

Arraste o cartão para outra etapa; a mudança é salva na hora. Se falhar, aparece "Falha ao mover negócio". Para editar, clique no cartão, altere os campos e clique em "Salvar alterações". Para excluir, abra o negócio, clique em "Excluir negócio" e em "Confirmar". A exclusão é definitiva. Não é possível mover um negócio para outro funil: crie um novo negócio no funil desejado e exclua o antigo.

## Marcar negócio como ganho ou perdido

Abra o negócio e use os botões "Ganho" ou "Perdido" na parte "Status". Para desfazer, "Reabrir negócio". Arrastar o cartão para a etapa chamada Ganho não muda o status: são coisas separadas. Para o negócio contar como ganho nos indicadores, use o botão. O cartão continua na mesma etapa, com o selo "Ganho" ou "Perdido". Não há campo de motivo da perda.

## Os indicadores no topo do funil

Acima do quadro aparecem:

- "Total de negócios": todos os não perdidos, incluindo os ganhos.
- "Valor do funil": soma dos valores dos não perdidos.
- "Tamanho médio do negócio": valor dividido pelo total.
- "Valor ponderado": valor dos abertos multiplicado pela chance da etapa, da primeira (cerca de 10%) à última (100%).
- "Ganhos este mês" e "Perdidos este mês": contam pela última alteração no negócio.

Já o total no topo de cada coluna soma todos os cartões da etapa, inclusive perdidos.

## Qual moeda o funil usa

A moeda padrão da conta define os novos negócios e os totais. Para usar reais:

1. Abra "Configurações" → "Negócios e moeda".
2. Em "Moeda padrão", escolha BRL.
3. Clique em "Salvar".

Só Admin e Proprietário alteram. Negócios antigos mantêm a moeda em que foram salvos, e os totais não convertem câmbio: somam os números como se fossem a mesma moeda. Edite os negócios antigos para corrigir a moeda. Negócios criados por formulário saem em BRL.

## Negócio sem contato ou contato excluído

Se o contato de um negócio for excluído, o negócio continua no funil com "Sem contato". Para editar e salvar, escolha outro contato. Na ficha do contato, a aba "Negócios" lista os negócios dele. Para abrir a conversa a partir do negócio, use "Vincular à conversa". Se aparecer "Nenhuma conversa disponível para vincular", o contato ainda não tem conversa que você possa ver.

## O negócio ou o funil sumiu

Confira, nesta ordem:

1. O funil certo está escolhido no seletor do topo; a página abre no mais antigo.
2. O negócio pode ter sido arrastado para outra etapa; role o quadro para os lados.
3. Alguém pode ter excluído o negócio ou o funil inteiro, o que não tem recuperação.
4. Se os valores ficaram estranhos, confira a moeda padrão e a moeda de cada negócio.

Se o quadro não carregar, aparece "Falha ao carregar funis"; recarregue a página.

## O que os funis não fazem

Hoje não há:

- filtro ou busca de negócios no quadro;
- exportação ou importação de negócios;
- motivo de perda, tarefas ou lembretes de acompanhamento;
- histórico de movimentações do negócio;
- campos personalizados no negócio;
- reordenação de funis;
- automação disparada por mudança de etapa.

Para lembrar de um retorno, anote em "Notas" do negócio e use "Data prevista de fechamento" como referência.
