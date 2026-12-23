# Limites e cobrança da Meta no WhatsApp oficial

## Quem cobra pelas mensagens do WhatsApp oficial

No WhatsApp oficial, quem cobra pelas mensagens é a Meta, direto na forma de pagamento cadastrada na sua conta do WhatsApp Business. Essa cobrança é separada da assinatura do ZAP CRM BR: mudar de plano não muda o preço nem os limites da Meta, e pagar o ZAP CRM BR não paga a Meta.

A cobrança da Meta é pós-paga: o "Saldo atual" mostrado por ela é o valor a pagar, não um crédito. O ZAP CRM BR não recebe nem faz esse pagamento. O canal QRCode não tem cobrança da Meta.

## Onde ver o status de envio e o consumo do número

No número do WhatsApp oficial, em "Configurações" → "WhatsApp", o quadro "Status de envio e consumo" mostra se a Meta deixa enviar e, para Proprietário e Admin, o consumo estimado do mês. Atendente e Visualizador veem só o status.

Com vários números, cada cartão da lista mostra "Consumo no mês:" com o valor. Se o quadro não aparecer, o monitor de cobrança não está ligado nesta instalação: use o gerenciador do WhatsApp da Meta.

## O que significa cada status de envio

No quadro "Status de envio":

- "Pode enviar": sem bloqueios informados.
- "Envio com limitações": a Meta apontou restrições; leia "Motivos informados pela Meta".
- "Envio bloqueado pela Meta": resolva a causa no gerenciador da Meta.
- "Pagamento pendente na Meta": regularize a forma de pagamento.
- "Credencial sem acesso. Refaça o token deste número": gere um token novo.
- "Número sem credencial da Meta": salve as credenciais.
- "Status ainda não verificado": clique em "Atualizar".

## Botão Atualizar do status de envio

O botão "Atualizar", no quadro "Status de envio e consumo", pede à Meta uma leitura nova. Só Proprietário e Admin têm esse botão. A tela mostra "Atualizado" com o tempo desde a última leitura, ou "Ainda não verificado".

Há um intervalo mínimo entre atualizações forçadas, de cerca de um minuto. Se aparecer "Muitas atualizações seguidas" ou "A Meta pediu para esperar", aguarde o horário indicado. Quando a leitura nova falha, a tela mantém o último dado conhecido e avisa.

## Consumo estimado no mês por categoria

O quadro "Consumo estimado no mês" mostra, por categoria, a quantidade de mensagens, o valor e o total: Marketing, Utilidade, Autenticação, Autenticação internacional e Serviço. O mês segue o fuso da conta na Meta e a moeda é a da conta na Meta, que pode não ser o real.

É uma estimativa baseada em dados da Meta e pode divergir da fatura. "Consumo indisponível" não quer dizer zero. Quando vários números usam a mesma conta do WhatsApp Business, o valor é compartilhado entre eles.

## Pagamento pendente na Meta (erro 131042)

Sintoma: aparece "Pagamento pendente na Meta", ou os envios falham com o código 131042.

Causa: a Meta recusou um envio por problema na forma de pagamento: cartão recusado, sem saldo ou limite de crédito atingido.

Como resolver:

1. No quadro de status, clique em "Abrir Cobrança e pagamentos na Meta".
2. Regularize a forma de pagamento na Meta.
3. Volte e clique em "Já regularizei".
4. Envie uma mensagem de teste.

## Botão Já regularizei

O botão "Já regularizei" aparece para Proprietário e Admin quando há alerta de pagamento. Ele pergunta "Marcar o pagamento como regularizado?" e só limpa o alerta no ZAP CRM BR: não paga nada e não muda nada na Meta.

Se a Meta recusar outro envio por pagamento, o alerta volta. Use apenas depois de resolver a cobrança. Se aparecer "Não foi possível limpar o alerta de pagamento.", tente de novo e, se persistir, fale com o suporte.

## O que é o limite de envio da Meta (tier)

A Meta limita quantos contatos um disparo pode alcançar, conforme o nível, chamado de tier, da sua conta ou número. Os níveis conhecidos são 50, 250, 1 mil, 2 mil, 10 mil, 100 mil e sem limite. No ZAP CRM BR esse é o teto de contatos por disparo.

Se o sistema não conseguir ler o nível na Meta, ele assume 250, o mais restritivo dos casos comuns. O plano do ZAP CRM BR não altera o nível: quem define é a Meta.

## Como ver o limite de contatos por disparo

Ao escolher o público de um disparo, o quadro "Contatos por disparo" mostra quantos estão selecionados e quantos são permitidos, além de quantos foram alcançados nas últimas 24 horas (informação de volume).

Clique em "Checar limite" para consultar a Meta na hora, em vez de usar o valor guardado por alguns minutos. O selo "Desatualizado" indica que a Meta não respondeu e o último nível conhecido está sendo usado. Na lista de números, o cartão também mostra o tier.

## Audiência maior que o limite do disparo

Sintoma: ao montar um disparo, a tela avisa que há contatos acima do limite de um único disparo.

Como resolver:

1. Clique em "Checar limite" para confirmar o nível atual.
2. Remova contatos da seleção, priorizando quem tem mais chance de responder.
3. Ou divida a campanha em disparos menores, em dias diferentes. A Meta aplica regras próprias de volume, inclusive por período, e dividir no mesmo dia não garante a entrega.

Trocar o plano do ZAP CRM BR não resolve. Além do nível da Meta, um disparo do painel aceita no máximo 50 mil destinatários.

## Como aumentar o limite de envio na Meta

Quem aumenta o nível é a Meta, automaticamente, quando o número mantém boa qualidade e uso. Não há botão no ZAP CRM BR para isso. O que ajuda:

1. Fazer a verificação da empresa no gerenciador de negócios da Meta, com documentos que batam com a razão social.
2. Completar o perfil comercial do número.
3. Enviar só para quem aceitou receber.
4. Começar com volumes menores e subir aos poucos.
5. Acompanhar a qualidade do número no gerenciador do WhatsApp da Meta.

A regra exata de aumento é definida pela Meta.

## Qualidade do número e como protegê-la

A Meta avalia a qualidade do número pelas reações de quem recebe. Bloqueios e denúncias pioram a qualidade e podem reduzir o limite ou parar o envio.

Para proteger:

- envie só a quem consentiu, e respeite quem pediu para sair;
- evite repetir marketing: use o cooldown em "Cooldown / anti-fadiga";
- prefira mensagens úteis e personalizadas;
- se a qualidade cair para amarela ou vermelha no gerenciador da Meta, pause as campanhas frias.

## Onde ver o motivo das falhas de um disparo

Para ver por que uma mensagem de disparo falhou, abra "Disparos", entre na campanha e olhe a tabela de destinatários. Nas linhas com erro, passe o mouse sobre o código para ver o título, a explicação e a ação sugerida.

Os códigos são da Meta. Os mais comuns são traduzidos; um código desconhecido aparece com o texto original em inglês. O botão "Exportar CSV" gera um arquivo CSV dos destinatários para analisar as falhas.

## Erro 100 ou 131008: parâmetro inválido ou ausente

Os códigos 100 (parâmetro inválido) e 131008 (parâmetro obrigatório ausente) indicam que a Meta recebeu um dado errado ou faltando no envio. Em campanhas, a causa costuma ser variável de template vazia, botão ou cabeçalho sem valor.

Como resolver: confira se todas as variáveis do template foram preenchidas para todos os contatos, sincronize o template e envie um teste. Se persistir, envie ao suporte o código, o nome do template e a hora.

## Erro 190: token de acesso expirado

O código 190 (também informado como 0) indica que o token de acesso do número venceu ou foi revogado.

Como resolver:

1. Na Meta, em Usuários do sistema, gere um token permanente novo, com permissão para o WhatsApp.
2. Em "Configurações" → "WhatsApp", abra o número.
3. Digite o token novo e o token de verificação.
4. Clique em "Salvar configuração".
5. Reenvie o que falhou.

## Erro 131005 ou 10: permissão negada

Os códigos 131005 (ou 10) indicam que o token não tem permissão para a ação, por exemplo a de enviar mensagens pelo WhatsApp.

Como resolver:

1. Na Meta, confira se o usuário do sistema tem acesso ao app e à conta do WhatsApp Business.
2. Gere um token novo marcando as permissões do WhatsApp (mensagens e gerenciamento).
3. Salve o novo token no número, em "Configurações" → "WhatsApp".
4. Clique em "Testar conexão com a API".

## Erro 80007, 4 ou 130429: excesso de chamadas

Os códigos 80007 (ou 4) e 130429 indicam que há pedidos ou mensagens demais em pouco tempo para a Meta.

Como resolver:

1. Espere alguns minutos antes de tentar de novo.
2. Divida campanhas grandes em disparos menores, em horários diferentes.
3. Evite várias automações mandando ao mesmo tempo.

Se acontecer com volume pequeno, fale com o suporte informando o horário.

## Erro 131048 ou 131049: proteção contra spam

O código 131048 indica limite de spam: muitos destinatários bloquearam o número ou o limite diário foi excedido. O 131049 indica que a Meta não entregou a mensagem para preservar a saúde do ecossistema, um filtro antispam.

Como resolver:

1. Pare as campanhas frias.
2. Espere pelo menos 24 horas.
3. Reduza o volume e envie só a quem aceitou receber.
4. Revise a lista e o texto do template.

## Erro 131056: muitas mensagens para a mesma pessoa

O código 131056 indica que o mesmo número enviou mensagens demais para o mesmo contato em pouco tempo.

Como resolver:

1. Aguarde alguns minutos.
2. Revise automações e fluxos que mandam várias mensagens seguidas ao mesmo contato e coloque intervalos entre elas.
3. Verifique se duas automações não respondem ao mesmo gatilho.

Depois disso, reenvie apenas a mensagem que falhou.

## Erro 131047: janela de 24 horas fechada

O código 131047 significa que se passaram mais de 24 horas desde a última mensagem do contato, e a Meta não aceita texto livre fora dessa janela.

Como resolver:

1. Envie um template aprovado, pelo botão "Enviar template".
2. Quando o contato responder, a janela reabre e você pode escrever livremente.

Em automações e fluxos, prefira template quando a mensagem puder sair dias depois do último contato.

## Erro 131026: mensagem não entregue ao contato

O código 131026 indica que a Meta não conseguiu entregar. Causas comuns: o número não está no WhatsApp, a pessoa não aceitou os termos atuais ou usa um aplicativo muito antigo.

Como resolver:

1. Confira o número: 55 + DDD + número.
2. Confirme com o contato, por outro meio, se usa o WhatsApp atualizado.
3. Não reenvie várias vezes para quem falhou. O ZAP CRM BR pode marcar o contato como número morto após falhas repetidas.

## Erro 131050 e opt-out: contato pediu para sair

O código 131050 indica que o destinatário optou por não receber marketing, por exemplo pela opção de parar promoções no próprio WhatsApp.

Como resolver: não insista. Retire o contato das próximas campanhas de marketing e respeite o pedido. Mensagens de atendimento, quando ele escrever, seguem normais. Enviar a quem pediu para sair prejudica a qualidade do número.

## Erro 130472 e 130497: experimento ou país não permitido

O código 130472 significa que o número do contato está em um experimento da Meta, em uma pequena parte dos usuários; não há ação a tomar além de tentar outro dia ou outro canal de contato.

O código 130497 indica que sua conta não pode enviar para aquele país. Como resolver: revise as configurações regionais no gerenciador de negócios da Meta ou remova os contatos daquele país da campanha.

## Erros 130403, 368 e 131031: conta bloqueada ou restrita

Os códigos 130403 (ou 368) indicam empresa bloqueada por violar as políticas de comércio da Meta. O 131031 indica conta do WhatsApp Business bloqueada após verificações de segurança.

Como resolver:

1. Abra o gerenciador do WhatsApp e o gerenciador de negócios da Meta.
2. Leia o motivo e use o pedido de revisão (recurso) da Meta.
3. Pare os envios até resolver.

O ZAP CRM BR não consegue desbloquear sua conta: a decisão é da Meta.

## Erro 131052 ou 131053: problema com mídia

Os códigos 131052 (falha ao baixar a mídia) e 131053 (falha ao enviar a mídia) indicam problema no arquivo de imagem, vídeo, áudio ou documento.

Como resolver:

1. Confira se o arquivo está acessível por link público, sem login, quando for link.
2. Use formatos aceitos pelo WhatsApp e reduza o tamanho.
3. No cabeçalho de template, envie a imagem em JPEG ou PNG com até 5 MB.
4. Reenvie.

## Erros 131000, 131060, 131051, 131021: outras falhas

- 131000, "Algo deu errado": instabilidade da Meta; tente de novo depois.
- 131060, mensagem temporariamente indisponível: aguarde de 5 a 10 minutos.
- 131051, tipo de mensagem não suportado: envie outro tipo, como texto ou documento.
- 131021, destinatário é o próprio remetente: não envie para o número conectado.

Se o mesmo erro se repetir por horas, confira o status de envio do número e fale com o suporte com o código e o horário.

## Erros 132000 a 132016: problema no envio do template

Os códigos que começam em 132 indicam problema com o template: pausado ou rejeitado, variável faltando ou sobrando, ou idioma errado. O 132001 costuma significar que o nome não existe naquele idioma naquela conta.

Como resolver:

1. Em "Configurações" → "Templates", clique em "Sincronizar da Meta".
2. Confirme que o template está "Aprovado" e o idioma correto.
3. Preencha todas as variáveis.
4. Confirme que o número do envio é da mesma conta do WhatsApp Business.
