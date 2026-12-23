# Perguntas frequentes: WhatsApp e templates

## como conecto meu whatsapp aqui?

Há dois caminhos. No WhatsApp oficial ("Configurações" → "WhatsApp") você usa a API da Meta, com app, ID do número e token. No WhatsApp QRCode ("Configurações" → "WhatsApp QRCode") você clica em "Nova instância" e lê um QR Code com o celular. O oficial tem templates e disparo em massa; o QRCode não é homologado pela Meta e o número pode ser banido. Só Proprietário e Admin configuram. Qual dos dois você quer usar?

Outras formas de perguntar: quero ligar meu número; como faço pra conectar o zap.

## posso usar o mesmo numero nos dois canais?

Cada canal é conectado separadamente, e as conversas ficam no canal em que aconteceram. O número do WhatsApp oficial é registrado na API da Meta, e o do QRCode é conectado como um aparelho do WhatsApp do celular. Não há na tela uma opção para ligar o mesmo número nos dois ao mesmo tempo, e não recomendamos contar com isso. Se a dúvida é migrar um número de um para o outro, fale com o suporte antes de mexer.

## nao ta indo mensagem, o que faço?

Primeiro veja qual canal. No oficial: a janela de 24 horas pode ter fechado (use "Enviar template"), o pagamento na Meta pode estar pendente (código 131042) ou o token expirou (190). Veja o "Status de envio e consumo" em "Configurações" → "WhatsApp". No QRCode: confira se o cartão está "Conectado" e o "Envio frio". Em disparos, passe o mouse no código de erro na tabela de destinatários. Me diga o canal e o texto do erro.

Outras formas de perguntar: não tá enviando; mensagem falhou.

## nao estou recebendo as mensagens dos clientes

No WhatsApp oficial, confira se o aviso de registro começa com Registrado, se o webhook na Meta aponta para a URL da tela com o campo messages inscrito e, se você usa o seu app da Meta, se o "App Secret" está preenchido. No QRCode, o cartão precisa mostrar "Conectado" e o celular precisa estar com internet; grupos não entram. Depois envie uma mensagem de teste de outro celular. Se tudo estiver certo, fale com o suporte.

## o qr code expirou, e agora?

O QR Code vale 60 segundos. Quando aparecer "QR Code expirado", clique em "Gerar novo QR Code" e leia com o celular logo em seguida, em WhatsApp → Aparelhos conectados. Se a câmera não ajudar, use a aba "Código de pareamento": digite o telefone com 55 e DDD, clique em "Gerar código de pareamento" e digite o código no celular, em "Conectar com número de telefone".

Outras formas de perguntar: qr não lê; código sumiu.

## meu whatsapp desconectou sozinho

No WhatsApp QRCode, isso pode acontecer quando o celular fica sem internet, a sessão é encerrada em "Aparelhos conectados" ou o WhatsApp muda algo. Vá em "Configurações" → "WhatsApp QRCode" e, se o cartão mostrar "Desconectado", clique em "Reconectar". Se não voltar ou mostrar "Erro", clique em "Conectar" e leia um QR Code novo com o mesmo celular. Se o número foi banido pelo WhatsApp, não há como reconectar. No oficial, cai quando o token vence.

## qual a diferença de desconectar e deslogar?

"Desconectar" só pausa a sessão: depois, "Reconectar" volta sem novo QR Code. "Deslogar" desvincula o aparelho e exige novo QR Code ou código de pareamento. Nenhum dos dois apaga conversas nem libera vaga no limite de instâncias. Para liberar vaga é preciso "Excluir" a instância.

## se eu excluir a instancia perco as conversas?

Não. Ao excluir uma instância do QRCode, as conversas continuam, em modo somente leitura, com o selo "canal removido". Se depois você criar outra instância e conectar o mesmo número, o histórico volta a ficar ligado a ela. A exclusão pede o nome da instância para confirmar, e só Proprietário e Admin podem fazer.

Outras formas de perguntar: apaguei sem querer; o histórico some?

## apareceu canal removido, o que é?

No cartão de uma instância QRCode, "Canal removido" significa que uma exclusão parou no meio: sobra o botão "Excluir" para terminar. Nas conversas, o selo "canal removido" significa que o número foi excluído: elas ficam somente leitura. Para voltar a falar com o contato, use outro número conectado ou conecte o mesmo número de novo.

## bateu o limite de instancias, como faço?

A barra "instâncias usadas" mostra o quanto o seu plano permite, e o limite também aparece em "Plano e uso". Com "Limite da conta atingido", exclua uma instância que não usa ou mude de plano. Desconectar não libera vaga. Se aparecer "Limite do deployment atingido", o teto é do servidor e só o suporte resolve.

## posso fazer disparo em massa pelo qrcode?

Não. Disparo em massa só existe no WhatsApp oficial. No QRCode, a própria tela explica que essa é a regra que mais protege o número de banimento. Também não há templates, botões nem listas no QRCode. Para campanhas, conecte um número oficial em "Configurações" → "WhatsApp" e use templates aprovados.

Outras formas de perguntar: campanha no número normal; envio em massa pelo QR.

## tem limite de mensagem no qrcode?

Sim, para envio frio (quem não te escreveu nas últimas 24 horas). Por padrão: 60 por dia, 12 por hora e 45 segundos entre um e outro, com teto menor nos primeiros 14 dias. O cartão mostra "Envio frio" usado e o teto. Responder quem escreveu não conta. Quem escreve na Caixa de entrada não é bloqueado; automações e a API são. Os valores podem ser diferentes na sua conta.

## o que significa aquecendo no numero?

O selo "Aquecendo" indica que a instância do QRCode é nova e ainda tem teto de envio frio reduzido. O teto sobe aos poucos ao longo de 14 dias, até o limite normal. Durante esse período, envie pouco, para pessoas que esperam a sua mensagem, e evite textos iguais para muita gente. Isso reduz o risco de o número ser banido.

## grupo do whatsapp aparece aqui?

Não. Mensagens de grupo não entram na Caixa de entrada pelo canal QRCode, e não há envio para grupos. O ZAP CRM BR trabalha com conversas individuais, uma por contato. Se você precisa de grupos, continue usando o aplicativo do WhatsApp no celular.

Outras formas de perguntar: cadê meu grupo; posso mandar em grupo.

## como verifico se o numero do contato tem whatsapp?

Com uma instância QRCode conectada, ligue "Verificar números" no cartão dela, em "Configurações" → "WhatsApp QRCode". Depois, ao importar contatos, marque "Verificar estes números no WhatsApp". Nenhuma mensagem é enviada, e a verificação roda aos poucos. Número inexistente aparece como "Não encontrado no WhatsApp". Só Proprietário e Admin ligam a opção.

## da pra puxar os contatos do meu celular?

Sim, pelo QRCode. No cartão da instância conectada, ligue "Importar contatos deste telefone". Os contatos vão para uma fila em "Contatos", aba "Importados do telefone", e só entram depois que um Proprietário ou Admin clicar em "Adicionar como contato". Essas pessoas entram sem consentimento de marketing: não dispare campanha só por isso.

## a tela diz que o qrcode nao esta configurado

A mensagem "O WhatsApp QRCode não está configurado neste deployment" significa que o canal não foi habilitado no servidor desta instalação. Não é o seu celular nem a sua conta, e não se resolve pela tela. Peça a quem administra o servidor ou ao suporte. O WhatsApp oficial continua disponível.

## onde acho o ID do numero e o token?

No painel do seu app na Meta, em WhatsApp → Configuração da API, ficam o ID do número de telefone e o ID da conta do WhatsApp Business. O token permanente é gerado em Configurações da empresa → Usuários do sistema. O "App ID" e o "App Secret" ficam em Configurações → Básico do app. Não mande token nem segredo no chat.

## preciso do PIN de 6 digitos?

O "PIN de verificação em duas etapas" é necessário para um número de produção receber mensagens no WhatsApp oficial. Ele é definido no gerenciador do WhatsApp da Meta, no número, em Verificação em duas etapas. Números de teste da Meta não têm PIN: deixe em branco. Sem PIN, as credenciais são salvas, mas o recebimento pode não ser registrado.

## salvei e a meta nao verifica o webhook

Confira se o token de verificação digitado na Meta é igual ao salvo no ZAP CRM BR. Ao editar o número, o campo do token aparece vazio e, se salvar assim, o token é apagado. Digite de novo o token de acesso e o token de verificação, clique em "Salvar configuração" e repita a verificação na Meta, com a URL do quadro "Configuração do webhook".

## posso ter dois numeros oficiais?

Sim, se o plano permitir. Em "Configurações" → "WhatsApp", clique em "Conectar outro número". O uso e o limite aparecem em "Plano e uso", como "Números oficiais do WhatsApp". Com o botão apagado, a conta já usa todos. Um número pode ser marcado como "Padrão" com "Definir como padrão".

## removi o numero, da pra voltar?

Se o número tinha conversas, ele foi desativado e o histórico ficou guardado. Em "Configurações" → "WhatsApp", cadastre de novo o mesmo ID do número de telefone, com os tokens e, se usa app próprio, o "App Secret", e salve. Ele volta com as conversas se o plano tiver vaga: confira se apareceu. Se não tinha conversas, foi excluído e você cadastra como novo.

## como crio um modelo de mensagem?

Em "Configurações" → "Templates", clique em "Novo template". Preencha nome (letras minúsculas, números e sublinhado), "Categoria", "Idioma" e "Texto do corpo", com exemplos para variáveis como {{1}}. Clique em "Enviar para aprovação". A Meta costuma revisar em até 24 horas. Criar é tarefa de Proprietário ou Admin, e exige número oficial conectado.

Outras formas de perguntar: fazer template; mensagem aprovada.

## template foi rejeitado, por que?

O motivo é o que a Meta informa, no quadro vermelho do cartão, geralmente em inglês. O ZAP CRM BR não sabe mais do que isso. Clique em "Reenviar", ajuste o texto, os exemplos ou os botões e use "Salvar e reenviar". Se o motivo não for claro, consulte as políticas de templates da Meta. Se quiser, cole aqui o motivo que ajudo a entender.

## o template ta pendente faz tempo

A revisão costuma levar até 24 horas. Clique em "Sincronizar da Meta" para atualizar o status e confira o template no gerenciador do WhatsApp da Meta. Se o status só muda ao sincronizar, pode faltar o campo de webhook de status de template no seu app da Meta. Se passar muito do prazo, fale com o suporte.

## criei o template na meta e nao aparece

Abra "Configurações" → "Templates" e clique em "Sincronizar da Meta". Se você tem mais de uma conta do WhatsApp Business, escolha a certa antes. O template precisa estar na mesma conta do número conectado, e para enviar ele precisa estar "Aprovado". Só Proprietário e Admin sincronizam.

## meu colega criou template e eu nao vejo

A tela "Templates de mensagem" mostra os templates que o seu usuário criou ou sincronizou por último. Um template de outra pessoa pode não aparecer na lista, mas, se estiver aprovado, continua disponível no envio pela Caixa de entrada e nos disparos. Um Proprietário ou Admin pode clicar em "Sincronizar da Meta" para trazê-los para a própria lista; eles saem então da lista de quem os tinha.

Outras formas de perguntar: sumiram meus templates.

## posso editar um template aprovado?

Pode, pelo botão "Editar" no cartão. O nome e o idioma não mudam. Ao salvar, a Meta revisa de novo e o status volta para "Pendente"; enquanto isso, ele não pode ser enviado, nem em disparos agendados. Se precisar manter o atual funcionando, crie um template novo com outro nome.

## excluir template apaga da meta tambem?

Sim, quando o template já foi enviado à Meta: ele é excluído da Meta e do ZAP CRM BR, e disparos ativos que o usam passam a falhar. Não dá para desfazer. Um rascunho é apagado só no ZAP CRM BR. O modelo de exemplo hello_world não pode ser excluído.

## a meta cobra por mensagem?

Sim, no WhatsApp oficial. A cobrança é da Meta, na forma de pagamento da sua conta do WhatsApp Business, separada da assinatura do ZAP CRM BR. O preço é definido pela Meta e o ZAP CRM BR não o altera. Você acompanha a estimativa do mês em "Status de envio e consumo". O canal QRCode não tem cobrança da Meta.

## deu erro 131042

É problema de pagamento na Meta: cartão recusado, sem saldo ou limite de crédito. Em "Configurações" → "WhatsApp", use "Abrir Cobrança e pagamentos na Meta", regularize e depois clique em "Já regularizei" (Proprietário ou Admin). Esse botão só limpa o alerta, não paga nada. Depois envie um teste.

## como aumento meu limite de disparo?

O limite (tier) é da Meta, não do plano do ZAP CRM BR. A Meta aumenta automaticamente com boa qualidade e uso. Ajuda: verificar a empresa na Meta, completar o perfil, enviar só a quem aceitou e subir o volume aos poucos. Para ver o limite atual, use "Checar limite" no público do disparo. Para audiência maior, divida a campanha em dias diferentes.

## a automacao nao mandou pelo numero qr

No QRCode, automações e fluxos respeitam o limite de envio frio. Se o contato não escreveu nas últimas 24 horas e o limite do dia ou da hora foi atingido, ou o intervalo mínimo não passou, o passo é pulado e o motivo fica no registro da execução. Veja "Envio frio" no cartão da instância e confira se ela está "Conectado".

## meu numero foi bloqueado, e agora?

Depende de quem bloqueou. No QRCode, o bloqueio é do próprio WhatsApp: o ZAP CRM BR não consegue desfazer, e o pedido de análise é feito no aplicativo do celular. No oficial, bloqueio ou restrição vem da Meta: leia o motivo no gerenciador do WhatsApp da Meta e use o recurso de lá. Pare os envios em massa enquanto isso. Para falar com uma pessoa, use o botão "Falar com o suporte".
