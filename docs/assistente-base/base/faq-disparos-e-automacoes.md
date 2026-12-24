# Perguntas sobre disparos, automações e fluxos

## Como faço para mandar mensagem para todos os meus clientes de uma vez?

Para mandar mensagem em massa, abra o menu "Disparos" e clique em "Novo disparo". Escolha um template aprovado, depois em "Público" marque "Todos os contatos" (ou uma etiqueta ou planilha), revise a triagem, preencha as variáveis e clique em "Enviar disparo". É preciso um número conectado pela API oficial da Meta. Por número QRCode não dá para disparar. Quem pediu para não receber marketing fica de fora.
Outras formas de perguntar: como enviar campanha, envio em massa, lista de transmissão.

## Posso disparar usando o meu número do QRCode?

Não. Disparo em massa só funciona com número conectado pela API oficial da Meta. Número conectado por QRCode não envia campanhas, para proteger o número contra banimento. A tela mostra "Disparo em massa não disponível". Para disparar, conecte um número oficial em "Configurações" → "WhatsApp". O número por QRCode continua servindo para atendimento na "Caixa de entrada", para automações e para fluxos com menu numerado.

## Posso escrever o texto do disparo na hora, sem template?

Não dá. Todo disparo usa um template (modelo de mensagem) aprovado pela Meta. Texto livre só pode ser enviado em conversa individual, dentro de 24 horas desde a última mensagem do cliente. Para criar um template, vá em "Configurações" → "Templates" e clique em "Novo template". Depois de aprovado, ele aparece no passo "Template" do disparo. Partes que mudam de pessoa para pessoa, como o nome, entram como variáveis.

## Meu template não aparece na hora de disparar, o que faço?

Só aparecem templates com aprovação da Meta para o número que vai enviar. Verifique em "Configurações" → "Templates" se o modelo está aprovado e sincronize a lista. Se a conta tem mais de um número oficial, confira em "Enviar por" se escolheu o número dono do template. Template em análise, recusado ou pausado não aparece.
Outras formas de perguntar: sumiu meu modelo, nenhum template disponível.

## Como coloco o nome do cliente na mensagem do disparo?

No template, deixe uma variável no lugar do nome antes de enviar para aprovação. No disparo, no passo "Personalizar", escolha para essa variável o "Tipo" "Campo do contato" e depois "Nome". Contatos sem nome, ou com o próprio telefone no lugar do nome, recebem o texto de "Se o campo estiver vazio, usar", por exemplo "cliente"; sem esse texto, a mensagem não é enviada a eles. Preencher os nomes antes ou usar uma planilha com a coluna de nome também resolve. Use "Enviar teste" para conferir o resultado com um contato seu.

## Como faço para disparar para uma planilha de Excel?

No disparo, no passo "Público", escolha "Arquivo CSV ou Excel" e envie o arquivo. A primeira linha é o cabeçalho e é obrigatória uma coluna de telefone com DDD. Nome, e-mail, empresa e etiquetas são opcionais. Limite de 10 MB e 50.000 linhas. Depois clique em "Analisar audiência" e revise. Também dá para colar o link de um Google Planilhas compartilhado para quem tiver o link.

## Deu erro que não achou a coluna de telefone na planilha

O erro aparece quando a planilha não tem uma coluna reconhecida de telefone. Coloque na primeira linha o título telefone na coluna dos números, com DDD, e envie o arquivo de novo. Confira também se o cabeçalho está mesmo na primeira linha, sem títulos ou linhas em branco acima, e se você escolheu a aba certa em "Aba". Use o botão de baixar o modelo no quadro "Modelo de planilha" para comparar.

## Por que o disparo foi para menos gente do que a lista?

Alguns contatos são retirados: quem pediu para não receber marketing, números marcados como "Número morto", telefones inválidos, repetidos e quem você desmarcou na triagem, inclusive quem recebeu envio há pouco tempo (cooldown, padrão de 7 dias). Abra a campanha e compare "Total de destinatários", "Enviadas" e "Falharam". A coluna "Erro" explica as falhas.

## Quantas pessoas posso mandar de uma vez?

Há dois limites. A tela aceita planilha com até 50.000 linhas. E a Meta define quantos contatos cada número pode alcançar por disparo: 50, 250, 1.000, 2.000, 10.000, 100.000 ou sem limite. Veja o seu no quadro "Contatos por disparo" e clique em "Checar limite". O nível é definido pela Meta, não pelo plano. Além disso, criar contatos novos consome o limite de contatos do plano, que aparece em "Plano e uso".

## Como agendo um disparo para amanhã de manhã?

No último passo do disparo, em "Quando enviar", escolha "Agendar", informe data e hora e clique em "Agendar disparo". O horário precisa cair em dia útil, das 9h às 20h, ou você marca a caixa assumindo o risco. Pode agendar com até 90 dias de antecedência. Depois de agendado, o envio sai pelo servidor e você pode desligar o computador.

## Dá para mandar disparo no sábado ou à noite?

Por padrão, não: a janela de disparos é de segunda a sexta, das 9h até antes das 20h. Fora dela, o botão fica bloqueado. Você pode clicar em "Mover para" o próximo horário permitido ou marcar "Enviar mesmo assim — assumo o risco de reputação.". Enviar fora de hora costuma gerar bloqueios e denúncias, o que prejudica o número na Meta. Feriado não é tratado como exceção.

## Como cancelo um disparo que agendei?

Não há botão de cancelar. Abra o menu "Disparos", clique na campanha "Agendado", depois em "Excluir" e "Confirmar". Isso remove o agendamento antes de sair. Para mudar data, público ou texto, exclua e crie um disparo novo. Faça antes da hora marcada: com o status "Enviando" não dá mais para excluir nem parar.

## Cliquei em enviar e quero parar o disparo, dá?

Não dá. Depois que a campanha está em "Enviando", não existe botão para pausar ou cancelar, e a exclusão fica bloqueada até terminar. As mensagens já enviadas não podem ser recolhidas. Se o problema for o conteúdo, avise os clientes depois ou responda individualmente na "Caixa de entrada". Antes de disparar para muita gente, use "Enviar teste" e confira o resumo na confirmação.

## Meu disparo ficou como Falhou, por quê?

"Falhou" significa que nenhuma mensagem saiu. Abra a campanha e veja a coluna "Erro". Motivos comuns: número desconectado, token da Meta vencido, problema de pagamento na Meta, template pausado ou recusado, arquivo do cabeçalho que não abre. Corrija, teste a conexão em "Configurações" → "WhatsApp" e crie um disparo novo. A campanha que falhou não é reenviada.

## O que quer dizer erro 131026 no disparo?

O código 131026 aparece como "Mensagem não foi entregue": o número não tem WhatsApp ou não pode receber mensagens da empresa, por exemplo por usar um aplicativo muito antigo ou não ter aceitado os termos. O contato é marcado como "Número morto" e fica fora dos próximos envios. Confira se o número está certo, com DDD e nono dígito. Se foi engano, use "Marcar como válido de novo" no cadastro do contato.

## O que quer dizer erro 131049 no disparo?

O código 131049 aparece como "Mensagem bloqueada para preservar a integridade do sistema": o filtro antispam da Meta segurou o envio para aquele contato. A decisão é da Meta, não do ZAP CRM BR. Aguarde 24 horas antes de tentar de novo e reduza o volume dos disparos. Ajuda também parar campanhas para contatos frios, enviar só a quem aceitou receber e revisar a lista e o texto do template. O código 131048, parecido, é limite de spam: muitos destinatários bloquearam o número ou o limite diário foi excedido.

Outras formas de perguntar: parte do disparo não chegou com erro 131049; a Meta não entregou a mensagem.

## Deu erro de pagamento no disparo, o que é?

O erro de pagamento no disparo é o código 131042, "Problema de pagamento": a conta do WhatsApp Business na Meta está sem forma de pagamento válida ou com pendência. A Meta cobra pelas mensagens de template. Regularize no Gerenciador de Negócios da Meta, aguarde a atualização e crie um novo disparo. Esse pagamento é feito à Meta e é separado da assinatura do ZAP CRM BR.

## Como sei quem leu e quem respondeu o disparo?

Abra a campanha no menu "Disparos". Os quadros mostram "Entregues", "Lidas", "Respondidas" e "Falharam", e a tabela "Destinatários" mostra cada pessoa. Dá para filtrar por status e clicar em "Exportar CSV". "Respondido" quer dizer que a pessoa mandou alguma mensagem depois do envio. Quem desativou a confirmação de leitura pode não aparecer como lida.

## Como reenvio o disparo só para quem não recebeu?

Não existe botão de reenvio. Abra a campanha, clique em "Exportar CSV", abra o arquivo, deixe só quem tem status failed (falhou), tire os números inexistentes e quem pediu para sair, e crie um novo disparo com essa lista em "Arquivo CSV ou Excel". Antes, resolva a causa da falha que aparece na coluna de erro.

## Como duplico uma campanha antiga?

Não há botão de duplicar. Crie um disparo novo com "Novo disparo", escolha o mesmo template e o mesmo público. Para reaproveitar a mesma lista, exporte o CSV da campanha antiga e envie o arquivo no passo "Público". Se você repete muito para o mesmo grupo, marque os contatos com uma etiqueta e filtre por ela. Disparo recorrente automático não existe.

## Apareceu um rascunho que eu não salvei na lista de disparos

É normal. Ao clicar em "Analisar audiência", o sistema já grava um rascunho para guardar a triagem, com o nome do template. Se você sair antes de terminar, ele fica na lista com status "Rascunho". Para continuar, clique em "Editar". Para descartar, abra-o e use "Excluir". Rascunho não envia nada sozinho.

## Como faço teste A/B de mensagem?

No disparo, no passo "Template", marque "Testar dois templates (A/B)", escolha o template B (da mesma categoria) e a divisão da audiência. Preencha as variáveis de cada aba e envie ou agende. Depois abra uma das duas campanhas para comparar. O sistema só aponta vencedor com pelo menos 300 mensagens enviadas em cada lado. Teste A/B não pode ser salvo como rascunho.

## Como faço uma mensagem automática de boas-vindas?

Abra o menu "Automações", escolha o modelo "Mensagem de boas-vindas" em "Templates rápidos" (ou clique em "Criar automação" com o gatilho "Primeira mensagem do contato"), escreva o texto no passo "Enviar mensagem", escolha ou exclua o passo de etiqueta, ligue "Ativo" e salve. Para um menu com botões, use o menu "Fluxos".

## Como faço resposta automática fora do horário?

Crie uma automação com o gatilho "Nova mensagem recebida", adicione "Condição (Se/Senão)" com "Horário do dia" e o intervalo, como 18:00-09:00, e no lado "Sim" um "Enviar mensagem". O modelo "Fora do expediente" já vem assim. O horário é o do relógio do servidor, que pode não ser o de Brasília: teste antes. A condição não separa fim de semana. Uma automação dessas deixa a resposta automática por IA desligada naquele número.

## Minha automação não está funcionando

Confira em ordem:

1. A chave "Ativo" está ligada?
2. O gatilho é um que dispara? "Etiqueta adicionada" e "Conversa atribuída" hoje não disparam.
3. A palavra-chave bate, inclusive acentos?
4. Um fluxo pode ter consumido a mensagem.
5. "Vale para o número" aponta outro número?
6. Veja "Ver registros" e leia o erro.
7. Texto livre fora das 24 horas é pulado.

Outras formas de perguntar: a automação não tá indo, não responde.

## Coloquei etiqueta no contato e a automação não rodou

O gatilho "Etiqueta adicionada" aparece no editor, mas hoje o sistema não o dispara ao colocar uma etiqueta, nem manualmente nem por outra automação. O mesmo vale para "Conversa atribuída". Alternativas: usar palavra-chave ou primeira mensagem como gatilho, colocar as ações dentro da automação que adiciona a etiqueta, ou usar "Baseado em horário" para agir periodicamente sobre quem tem a etiqueta.

## Cadastrei um contato na mão e a automação de novo contato não disparou

O gatilho "Novo contato criado" só dispara quando o contato é criado automaticamente por uma mensagem que ele mandou. Cadastro manual, importação de planilha, API e formulários não disparam. Se a intenção é saudar quando a pessoa escrever pela primeira vez, use "Primeira mensagem do contato". Para falar com contatos que ainda não escreveram, use um disparo com template.

## A automação manda a mensagem mais de uma vez, como evito?

O gatilho "Nova mensagem recebida" roda a cada mensagem que o cliente manda, por isso a resposta se repete. Troque para "Primeira mensagem do contato" se quiser uma vez só, ou "Correspondência de palavra-chave" para agir apenas em certos pedidos. Também confira se há duas automações ativas com o mesmo gatilho, pois as duas executam. Desative a repetida pela chave do cartão, ou use "Excluir" no menu do cartão.

## Como faço o robô com menu de botões?

Use o menu "Fluxos" e clique em "Novo fluxo". Comece pelo modelo "Menu de boas-vindas" ou em branco: defina a palavra-chave ou a primeira mensagem, adicione "Enviar botões" (até 3 opções) ou "Enviar lista" (até 10), ligue cada opção a um próximo passo e termine com "Transferir para atendente" ou "Fim". Salve com "Save" e ative com "Activate". Os modelos vêm em inglês, traduza antes.

## O robô não responde quando o cliente manda oi

Verifique se o fluxo está ativo (selo "Active" no editor), se o gatilho é por palavra-chave com oi ou primeira mensagem, e se "Vale para o número" inclui o número usado. Gatilho "Somente manual (sem gatilho automático)" nunca começa sozinho. Se já houver uma execução ativa naquela conversa, o cliente continua no passo atual. Veja em "Runs" o que aconteceu.

## O cliente quer falar com atendente, como faço no fluxo?

No fluxo, adicione o nó "Transferir para atendente" e ligue a ele a opção de botão ou lista "Falar com atendente". Ao chegar nele, o fluxo termina e a conversa fica como pendente para a equipe. Além disso, se um atendente mandar mensagem na conversa, o fluxo para sozinho. Se o cliente responder algo fora das opções 3 vezes, o fluxo também passa a conversa para a equipe.

## A IA não responde mais, o que aconteceu?

A resposta automática por inteligência artificial fica quieta quando: um fluxo está conduzindo a conversa, há um atendente atribuído, ou existe qualquer automação ativa de "Nova mensagem recebida" ou "Correspondência de palavra-chave" valendo para o número, mesmo que a palavra não tenha batido. Desative ou restrinja essas automações a outro número e confira a atribuição da conversa.

## Como disparo para quem está no funil em uma etapa?

O disparo não tem filtro direto por etapa do funil (Kanban). As origens são planilha, todos os contatos, etiquetas e campo personalizado. Para atingir quem está numa etapa, marque esses contatos com uma etiqueta e use "Filtrar por etiquetas", ou monte uma planilha com eles. Automação e fluxo também não disparam quando o cartão muda de etapa.

## Posso mandar imagem ou PDF no disparo?

Sim, se o template aprovado tiver cabeçalho de imagem, vídeo ou documento. No passo "Personalizar" informe o endereço público do arquivo na internet, sem login. Não há envio de arquivo direto nesse passo. Se o template não tem esse cabeçalho, o disparo vai só com o texto. Automações não enviam mídia; fluxos enviam com o nó "Enviar mídia".

## Cliente pediu para não receber mais, o que faço?

Se ele escreveu um comando como sair, parar ou descadastrar, o sistema já marca "Pediu para sair" e os disparos de marketing passam a pulá-lo. Atenção: o passo "Enviar template" de uma automação não confere essa marca e pode enviar mesmo assim. Se pediu de outra forma, abra o contato no menu "Contatos" e use "Marcar como pediu para sair". Templates de utilidade e autenticação continuam chegando. Para voltar a enviar, só com autorização da pessoa, use "Marcar como aceitou".

## Quanto custa cada mensagem de disparo?

A Meta cobra pelas mensagens de template enviadas pela API oficial, conforme a categoria e o país, direto na conta do WhatsApp Business. Os valores não aparecem no ZAP CRM BR: consulte a tabela de preços da Meta no Gerenciador de Negócios. A assinatura do ZAP CRM BR e os limites do seu plano são outra coisa e ficam em "Plano e uso".

## O Atendente pode fazer disparo?

Pode: Proprietário, Admin e Atendente criam, agendam e enviam disparos, e também criam automações e fluxos. O Visualizador só acompanha. Algumas ações são só de Proprietário e Admin, como criar etiquetas novas vindas de planilha, mudar o prazo de cooldown, recolocar quem está em espera e usar a verificação de números antes do disparo. Os papéis são definidos em "Configurações" → "Membros da equipe".
