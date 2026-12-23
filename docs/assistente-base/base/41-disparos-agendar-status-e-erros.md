# Disparos: agendar, status, relatório e erros

## Como agendar um disparo para depois

Para agendar um disparo, chegue ao passo "Enviar" do assistente de disparo e, em "Quando enviar", escolha "Agendar". Informe a data e a hora e clique em "Agendar disparo". O horário vale no fuso do seu computador, mostrado na tela em "Horário no seu fuso".

Regras do agendamento:

- Pelo menos um minuto no futuro.
- No máximo 90 dias à frente.
- Dentro do horário permitido, ou com a confirmação para ignorá-lo.

O número escolhido fica gravado. Não é preciso deixar o computador ligado; o envio pode começar alguns minutos depois do horário marcado.

## Horário permitido para disparos

O ZAP CRM BR tem uma janela de horário para disparos: dias úteis, de segunda a sexta, a partir das 9h e antes das 20h. A regra vale para envio imediato e agendado, no fuso de quem dispara. Feriados não são considerados. Enviar fora desse horário aumenta o risco de bloqueios e de queda na reputação do número na Meta.

Se o horário estiver fora da janela, a tela oferece "Mover para" o próximo horário permitido ou a caixa "Enviar mesmo assim — assumo o risco de reputação.", que fica registrada.

## Botão de enviar disparo desativado por causa do horário

Sintoma: o botão "Enviar disparo" ou "Agendar disparo" está apagado e aparece "Este horário está fora da janela permitida".

Causa: é fim de semana, antes das 9h ou depois das 20h no seu fuso.

Como resolver:

1. Clique no botão "Mover para" que sugere o próximo horário permitido.
2. Ou escolha "Agendar" e marque outro dia e hora.
3. Se precisar mesmo enviar agora, marque "Enviar mesmo assim — assumo o risco de reputação.".

O botão também fica desativado sem "Nome do disparo" ou quando a audiência passa do limite por disparo.

## Como cancelar ou alterar um disparo agendado

Não existe botão de cancelar nem de editar um disparo já agendado. Para cancelar, abra o menu "Disparos", clique na campanha com status "Agendado", clique em "Excluir" e em "Confirmar". Para mudar a data, o texto ou o público, exclua a campanha e crie um disparo novo.

Faça isso com antecedência: depois que o status muda para "Enviando", não dá mais para excluir nem parar o envio. Excluir um agendamento apaga também a preparação da audiência. Só Proprietário, Admin e Atendente conseguem excluir.

## Quem recebe um disparo agendado

No disparo agendado pela tela, a lista de destinatários é a que você deixou selecionada na triagem. Quem ganhar a etiqueta ou for cadastrado depois não entra. Quem pedir para não receber mais mensagens até a hora do envio é retirado, se o template for de Marketing, e contatos marcados como "Número morto" também ficam de fora.

O limite da Meta e a janela de horário são conferidos de novo na hora do envio. Se o número escolhido estiver desconectado ou removido nesse momento, a campanha passa a "Falhou".

## Agendamento adiado ou que continua como Agendado

Um disparo agendado pode continuar como "Agendado" depois da hora por dois motivos previstos. Primeiro: venceu fora do horário permitido e a confirmação de risco não foi marcada; a data é empurrada para a próxima abertura da janela. Segundo: a lista não cabe no limite da Meta naquele momento; o sistema tenta de novo mais tarde.

Confira a data atual da campanha no menu "Disparos". Se o horário passou há bastante tempo, está dentro da janela e nada mudou, fale com o suporte.

## Limite de contatos por disparo definido pela Meta

A Meta define quantos contatos cada número pode receber de iniciativa da empresa, em níveis: 50, 250, 1.000, 2.000, 10.000, 100.000 ou sem limite. O ZAP CRM BR mostra esse valor no quadro "Contatos por disparo" e aplica o limite a cada campanha. O botão "Checar limite" consulta a Meta na hora.

Se a consulta falhar, aparece "Desatualizado" e vale o último nível conhecido; sem nenhum dado, o sistema usa 250. Esse limite não é do seu plano do ZAP CRM BR, e quem aumenta o nível é a Meta.

## Audiência maior que o limite de um disparo

Sintoma: aparece "acima do limite de um único disparo." ou "Esta audiência é maior do que o seu tier de mensageria na Meta permite em um único disparo." e o botão de continuar fica desativado.

Causa: há mais contatos selecionados do que o nível do número na Meta permite.

Como resolver:

1. Clique em "Checar limite" para atualizar o nível.
2. Na triagem, desmarque contatos até caber.
3. Ou divida a lista em campanhas menores, em dias diferentes.

Dividir em vários disparos no mesmo dia pode gerar falhas, porque a Meta também considera o volume das últimas 24 horas.

## Status da campanha: Rascunho, Agendado, Enviando, Enviado, Falhou

Na lista do menu "Disparos", a coluna "Status" mostra:

- "Rascunho": salva, ainda não enviada. Pode ser editada ou excluída.
- "Agendado": vai sair na data marcada.
- "Enviando": o envio está em andamento; não pode ser excluída nem pausada.
- "Enviado": o envio terminou e pelo menos uma mensagem saiu. Alguns destinatários podem ter falhado.
- "Falhou": nenhuma mensagem saiu, ou a campanha não pôde ser iniciada.

"Enviado" não significa que todos receberam: confira "Entregues" e "Falharam" dentro da campanha.

## Status Em espera (disparo parcial) e Em fluxo

"Em espera — disparo parcial" aparece quando o disparo usa "Verificar estes números no WhatsApp": a campanha sai em partes conforme os números são verificados. A tela mostra quantos já foram checados e pode indicar "Próximo lote quando a cota de checagem renovar" ou "Esperando a janela de envio permitida". Não é erro.

"Em fluxo" é o status de um funil de webhook, aberto por um sistema externo pela API, que vai recebendo destinatários aos poucos. Esses aparecem na aba "Funis de webhook".

## Como ver o resultado de um disparo

Para ver o relatório de um disparo, abra o menu "Disparos" e clique na campanha. A tela mostra "Total de destinatários", "Enviadas", "Entregues", "Lidas", "Respondidas", "Falharam" e o "Funil". Enquanto está enviando, os números se atualizam sozinhos. A seta no alto volta para a lista.

Na lista também há os filtros "Canal", "Template" e "Data", e colunas de envios, entrega e leitura. Não há campo de busca por nome de campanha.

## Status de cada destinatário do disparo

Na tabela "Destinatários" do disparo, cada pessoa tem um status:

- "Pendente": ainda não foi enviada.
- "Enviado": a Meta aceitou a mensagem.
- "Entregue": chegou ao aparelho.
- "Lida": foi aberta. Quem desligou a confirmação de leitura pode nunca aparecer como lida.
- "Respondido": a pessoa mandou alguma mensagem depois do disparo.
- "Falhou": não saiu ou não foi entregue; a coluna "Erro" explica.

Use "Todos os status" para filtrar. "Enviado" parado por muito tempo pode ser aparelho desligado ou sem internet.

## Exportar os destinatários do disparo

O botão "Exportar CSV", na tela do disparo, baixa um arquivo com contato, telefone, status, datas de envio, entrega e leitura e a mensagem de erro. O arquivo sai com os destinatários carregados na tela, mesmo que um filtro de status esteja ativo; filtre depois na planilha. Em campanhas grandes, confira se o número de linhas bate com o "Total de destinatários".

Na coluna de status do arquivo os valores aparecem em inglês: pending é pendente, sent é enviado, delivered é entregue, read é lida, replied é respondido e failed é falhou.

## Reenviar o disparo só para quem falhou

Não existe botão para reenviar um disparo nem só para os que falharam. Para tentar de novo:

1. Abra a campanha e clique em "Exportar CSV".
2. No Excel ou Google Planilhas, deixe só as linhas com status failed.
3. Retire quem falhou por número inexistente ou por ter pedido para sair.
4. Crie um disparo novo com essa lista na opção "Arquivo CSV ou Excel"; a coluna de telefone é reconhecida.

Antes, corrija a causa do erro. Insistir em números ruins prejudica a reputação do seu número.

## Disparo com status Falhou: o que fazer

Sintoma: a campanha aparece como "Falhou".

Causa: nenhuma mensagem saiu. Motivos comuns: número oficial desconectado, token vencido, problema de pagamento na Meta, template pausado ou recusado, telefones inválidos ou problema no arquivo do cabeçalho.

Como resolver:

1. Abra a campanha e leia a coluna "Erro" de um destinatário.
2. Teste a conexão em "Configurações" → "WhatsApp" → "Testar conexão com a API".
3. Confira o template em "Configurações" → "Templates".
4. Crie um novo disparo; a campanha que falhou não é reenviada.

## Disparo parado em Enviando

Sintoma: a campanha fica em "Enviando" e os números não mudam.

Causa: listas grandes saem em lotes e levam mais tempo. Se ficar parada por muito tempo sem nenhuma mudança, o envio pode ter sido interrompido no servidor.

Como resolver:

1. Abra a campanha e observe se a contagem de "Enviadas" ou "Falharam" aumenta por alguns minutos.
2. Atualize a página.
3. Não crie outro disparo para a mesma lista sem conferir quem já recebeu, para não enviar em dobro.
4. Sem avanço, fale com o suporte. Enquanto está em "Enviando" não dá para excluir.

## Mensagens de erro ao iniciar um disparo

Erros que podem aparecer ao enviar ou agendar um disparo:

- "O WhatsApp não está conectado.": conecte em "Configurações" → "WhatsApp".
- "Nenhum contato com telefone válido corresponde a esta audiência.": revise telefones e filtros.
- "Todos os contatos desta audiência pediram para não receber marketing.": não há quem receba esse template.
- "Todos os contatos desta audiência estão com o número marcado como inválido no WhatsApp."
- "Criar esta audiência excederia o limite de contatos do seu plano.": veja "Plano e uso".
- "Esta audiência é grande demais para um único disparo.": divida a lista.
- "Muitos disparos iniciados seguidos.": aguarde um instante.

## Erros de template, horário e número ao disparar

Outros erros ao enviar ou agendar um disparo:

- "Este template está dessincronizado.": sincronize os templates em "Configurações" → "Templates".
- "Este template já não existe nesta conta. Escolha outro."
- "O horário agendado já passou. Escolha um horário no futuro."
- "É possível agendar um disparo com até 90 dias de antecedência."
- "Este horário está fora da janela de envio permitida."
- "O número do WhatsApp usado por este disparo não está disponível agora": reconecte o número ou escolha outro.
- "Algo neste disparo não está válido.": volte e revise a audiência e as variáveis.

## Erros da Meta sobre o número do destinatário

Na coluna "Erro" do disparo, passe o mouse sobre o título para ver o código e a ação recomendada:

- Código 131026, "Mensagem não foi entregue": o número não tem WhatsApp ou não pode receber. O contato é marcado como "Número morto".
- Código 131050, "Destinatário optou por sair": a pessoa bloqueou mensagens promocionais; não envie mais.
- Código 130472: a Meta deixou o número em um experimento; não há o que fazer.
- Código 130497, "País não permitido": revise a região no Gerenciador de Negócios da Meta.
- Código 131021: o destinatário é o próprio número que envia.
- Código 131047: janela de 24 horas fechada; use um template aprovado.

## Erros da Meta de limite e spam no disparo

Quando o disparo falha com erros de volume:

- Código 131048, "Limite de taxa de spam": pause campanhas para contatos frios e revise a qualidade da lista.
- Código 131049: a Meta segurou a mensagem para preservar o sistema; aguarde 24 horas e reduza o volume.
- Código 130429 ou 80007: excesso de chamadas; espere e envie em partes menores.
- Código 131056: muitas mensagens para a mesma pessoa em pouco tempo.
- Código 131000 ou 131060: falha temporária da Meta; tente de novo mais tarde.

Listas com pessoas que autorizaram o contato falham menos.

## Erros da Meta de conta, pagamento e token no disparo

Se o disparo falhar com estes códigos, o problema está na conta da Meta:

- Código 131042, "Problema de pagamento": regularize a forma de pagamento no Gerenciador de Negócios da Meta.
- Código 190, "Token de acesso expirado": gere um novo token permanente e atualize em "Configurações" → "WhatsApp".
- Código 131005, "Permissão negada": o token não tem as permissões necessárias.
- Código 131031, "Conta bloqueada": trate no Gerenciador do WhatsApp.
- Código 130403, "Empresa bloqueada": é preciso recorrer no painel da Meta.

Depois de corrigir, crie um disparo novo.

## Erros da Meta de template e mídia no disparo

Erros de conteúdo que aparecem na coluna "Erro" do disparo:

- Código 132000, "Erro no envio do template": template pausado ou recusado, variável faltando ou idioma errado. Sincronize em "Configurações" → "Templates" e revise as variáveis.
- Código 131052, "Erro de download de mídia": o endereço do arquivo do cabeçalho precisa ser público, sem login.
- Código 131053, "Erro de upload de mídia": confira o tipo e o tamanho do arquivo.
- Código 100 ou 131008: parâmetro inválido ou ausente; revise os valores das variáveis.
- "Variável do template vazia": o contato não tem o dado usado pelo template; preencha o cadastro ou informe um valor reserva no disparo.
- Código 131051: tipo de mensagem não suportado.

## Como excluir um disparo

Para excluir um disparo, abra a campanha no menu "Disparos", clique em "Excluir" e depois em "Confirmar" na pergunta "Excluir este disparo?". Só Proprietário, Admin e Atendente conseguem. A exclusão apaga a campanha e o relatório de destinatários e não pode ser desfeita. Mensagens já enviadas não são apagadas do WhatsApp de quem recebeu. Exporte o CSV antes se quiser guardar o resultado.

Não dá para excluir enquanto a campanha está em "Enviando", nem um funil "Em fluxo". Em teste A/B, apagar a variante A apaga o teste inteiro. Não existe arquivar campanha.
