# Notificações, avisos, e-mails e presença da equipe

## Onde ficam as notificações

As notificações do ZAP CRM BR ficam na tela "Notificações", pelo item de mesmo nome no menu lateral, com ícone de sino. Não há sino na barra do topo. Um número ao lado do item mostra quantas ainda não foram lidas (acima de 9, "9+"), e ele se atualiza sozinho, sem recarregar a página. Cada pessoa vê somente as próprias notificações: o Admin não vê as do Atendente. A tela lista as 100 mais recentes, da mais nova para a mais antiga. Se não há nada, aparece "Nenhuma notificação ainda".

## Quais avisos viram notificação

No ZAP CRM BR existem três tipos de notificação dentro do painel:

1. Conversa atribuída a você.
2. Envio bloqueado por pagamento no WhatsApp oficial (Proprietário e Admin).
3. Nova resposta de um formulário, para os membros escolhidos no formulário.

Mensagem nova de cliente, disparo terminado, automação que falhou, template aprovado ou recusado e vencimento de plano não criam notificação nessa tela. Para acompanhar esses assuntos, use a "Caixa de entrada", "Disparos", "Atividades", "Templates" e "Plano e uso".

## Notificação Nova conversa atribuída

No ZAP CRM BR, a notificação "Nova conversa atribuída" chega para a pessoa que recebeu uma conversa de outra pessoa ou de uma automação. O texto diz quem atribuiu e com qual contato é a conversa. Ao clicar, a conversa abre na "Caixa de entrada" e a notificação fica como lida. Quem assume uma conversa da fila por conta própria não recebe aviso. Se você esperava o aviso e não veio, confira se a conversa foi mesmo atribuída a você, e não apenas deixada na "Fila".

## Aviso Envio bloqueado por pagamento no WhatsApp

No ZAP CRM BR, a notificação "Envio bloqueado por pagamento no WhatsApp" avisa Proprietário e Admin que a Meta recusou envios de um número oficial por problema na forma de pagamento (erro 131042). Depende do monitor de cobrança estar ligado na plataforma. Ela cita o nome do número. Regularize em "Cobrança e pagamentos" no Meta Business Suite: o pagamento é entre a sua empresa e a Meta, não passa pelo ZAP CRM BR. Ao clicar, abre "Configurações" → "WhatsApp". Só existe um aviso não lido por número.

## Notificação Nova resposta de formulário

No ZAP CRM BR, a notificação "Nova resposta: nome do formulário" chega para os membros marcados em "Notificar membros" nas ações de pontuação do formulário. O texto informa quem respondeu e, quando houver, em qual faixa de pontuação caiu. Clique em "Ver resposta" para abrir a resposta. Se ninguém é avisado, abra o formulário, confira as faixas de pontuação e marque os membros que devem receber. Formulário sem essa ação não gera aviso, mas as respostas continuam salvas.

## Como marcar notificações como lidas

No ZAP CRM BR, uma notificação é marcada como lida quando você clica nela. O botão "Marcar todas como lidas", no alto da tela "Notificações", limpa o contador de uma vez; ele fica apagado quando não há nada novo. As não lidas aparecem destacadas, com uma bolinha. Não há botão para apagar notificações, para desmarcar uma como lida nem para escolher quais tipos você quer receber.

## O ZAP CRM BR toca som ou avisa no celular?

O ZAP CRM BR não toca som, não mostra aviso do navegador na área de trabalho, não envia notificação para o celular e não manda e-mail quando chega mensagem de cliente. Os sinais são visuais, com a tela aberta: a bolinha ao lado de "Caixa de entrada", o contador de não lidas nas conversas e o número em "Notificações". Para não perder atendimento, deixe o sistema aberto em uma aba e use respostas automáticas fora do horário, com automações.

## E-mails que o sistema envia para você

Os e-mails que o ZAP CRM BR envia ao cliente são os de acesso:

- confirmação do cadastro;
- redefinição de senha;
- confirmação de troca de e-mail;
- aviso ao endereço antigo quando o suporte altera o e-mail de acesso, se o envio de e-mail estiver configurado na plataforma.

Podem cair no spam ou lixo eletrônico. Não há e-mail de resumo diário, de mensagem nova, de disparo concluído nem de convite: o convite é um link que você copia e envia.

## O vencimento do plano é avisado?

No ZAP CRM BR, o vencimento do plano não gera notificação na tela "Notificações" e o sistema não garante um e-mail de aviso ao cliente. Acompanhe a data e o status em "Plano e uso", e combine a renovação com o suporte antes de vencer. Se a sua empresa usa integrações com webhook de saída, um sistema externo pode receber o evento de vencimento e avisar você pelos seus próprios meios.

## Online, ausente e offline: presença da equipe

O ZAP CRM BR mostra a presença de cada colega com uma bolinha em "Configurações" → "Membros da equipe", ao atribuir uma conversa e no quadro do "Time":

- verde: online, com o sistema aberto e em uso;
- âmbar: ausente, com a aba escondida ou sem mexer no computador por cerca de 5 minutos;
- cinza: offline, pouco mais de um minuto depois de fechar o sistema.

Não há como definir o status à mão, e a presença não bloqueia nem libera atendimento.

## Não estou recebendo notificações

Sintoma: nada aparece em "Notificações", mesmo com movimento na conta.

Causas e solução:

1. Mensagens novas não geram notificação; veja a "Caixa de entrada".
2. Atribuição só avisa quem recebeu, e não avisa quem assume sozinho.
3. Alerta de pagamento vai só para Proprietário e Admin.
4. Formulário só avisa os membros marcados nas ações dele.
5. Recarregue a página se o número não atualizar.
6. Se mesmo assim o aviso esperado não surgir, fale com o suporte.

## Avisos para outros sistemas (webhook)

Quem quer que outro sistema seja avisado de acontecimentos do ZAP CRM BR, como uma mensagem recebida, usa webhooks de saída, configurados pela API pública com uma chave de "Chaves de API". Não há tela própria para cadastrar webhooks de saída nas "Configurações". Quem faz essa integração costuma ser um desenvolvedor ou uma ferramenta de automação. A chave precisa da permissão do grupo "Webhooks", o endereço de destino tem de ser https e público, e o segredo de assinatura aparece uma única vez. O "Log de webhook" das "Configurações" é outra coisa: mostra falhas de envios que chegam ao ZAP CRM BR.
