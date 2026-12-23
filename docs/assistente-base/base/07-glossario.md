# Glossário: o que significa cada termo

## O que é CRM

CRM é o sistema que organiza o relacionamento da empresa com clientes: quem são, o que conversaram, em que ponto está cada venda. O ZAP CRM BR é um CRM para WhatsApp. Quando alguém diz "o sistema", "a plataforma", "o painel" ou "o CRM", normalmente está falando do ZAP CRM BR. A palavra "Painel" também é o nome da primeira tela do menu, com os números da conta.

## Conta, usuário e membro

No ZAP CRM BR, conta é o espaço da sua empresa: contatos, conversas, canais, funis e equipe ficam dentro dela. Também chamam de empresa ou workspace. Usuário ou membro é cada pessoa com login que faz parte da conta. Contato é o cliente final, que não é usuário. Cada login participa de uma conta por vez. Os membros são geridos em "Configurações" → "Membros da equipe".

## Proprietário, Admin, Atendente e Visualizador

Papel é o nível de permissão de cada membro no ZAP CRM BR:

- Proprietário: dono da conta, pode tudo, inclusive excluí-la. Também chamado de owner ou titular.
- Admin: administra equipe, canais e configurações.
- Atendente: atende e trabalha com contatos, negócios e disparos. Também chamado de agente, vendedor ou operador.
- Visualizador: só lê. Em alguns avisos aparece como leitor.

Na tela "Atividades", o Admin aparece como administrador.

## Canal, número e conexão

Canal é um número de WhatsApp conectado ao ZAP CRM BR. Os clientes dizem "o número", "o zap", "a linha", "a conexão" ou "o chip". Há dois tipos: o oficial, ligado pela API da Meta, e o QRCode, ligado ao celular por um código. Uma conta pode ter mais de um canal, dentro do limite do plano. O canal padrão é o usado quando nada indica outro. Se o canal desconecta, mensagens deixam de entrar e sair por ele.

## WhatsApp oficial, API Cloud, Meta e WABA

WhatsApp oficial é a conexão pela API do WhatsApp Business na nuvem, da Meta, a empresa dona do WhatsApp. Também chamam de API oficial, Cloud API ou número oficial. WABA é a conta do WhatsApp Business dentro da Meta, onde ficam o número e os templates. No canal oficial, a Meta cobra pelos envios conforme as regras dela, à parte do plano do ZAP CRM BR, e exige template fora da janela de 24 horas. Configura-se em "Configurações" → "WhatsApp".

## WhatsApp QRCode e instância

WhatsApp QRCode é a conexão não oficial, em que você lê um código com o celular, como no WhatsApp Web. Também chamam de não oficial, pelo celular ou por QR. Cada número conectado assim é uma instância. Não usa templates da Meta nem a janela de 24 horas do canal oficial, mas tem limites de envio frio e risco de o número ser bloqueado pelo WhatsApp. Configura-se em "Configurações" → "WhatsApp QRCode".

## Caixa de entrada, Fila, Chat e Time

A Caixa de entrada é a tela de atendimento do ZAP CRM BR, também chamada de inbox, atendimento ou chat. Dentro dela, "Fila" são as conversas sem responsável, "Chat" são as atribuídas a você, "Time" é o quadro por atendente (Proprietário e Admin) e "Contatos" é a lista de contatos. Conversa é o histórico com um contato, com status "Aberta", "Pendente" ou "Encerrada". Atribuir é definir o responsável pela conversa; também chamam de transferir ou pegar o atendimento.

## Janela de 24 horas

Janela de 24h é a regra do WhatsApp oficial: depois que o cliente manda uma mensagem, você tem 24 horas para responder com texto, imagem ou arquivo livre. Cada nova mensagem do cliente reinicia o prazo. Passado o prazo, só é possível enviar um template aprovado, até o cliente responder. Também chamam de janela de atendimento. Clientes costumam perceber pelo campo de escrever bloqueado. A regra vem da Meta, não do ZAP CRM BR.

## Template e variáveis

Template é o modelo de mensagem aprovado pela Meta, usado no canal oficial para iniciar conversa, fazer disparo ou falar fora da janela de 24 horas. Também chamam de modelo, mensagem aprovada ou HSM. Variáveis são os trechos que mudam por contato, como o nome, escritos com chaves duplas e número. Cada template tem categoria (Marketing, Utility ou Authentication), idioma e status, como pendente, aprovado ou rejeitado. Fica em "Configurações" → "Templates".

## Disparo, campanha, público e teste A/B

Disparo é o envio em massa de um template para muitos contatos; também chamam de campanha, broadcast ou mala direta. Público ou audiência é quem vai receber, escolhido por etiquetas, campos, todos os contatos ou arquivo. Agendar é marcar data e hora para o envio. Teste A/B divide o público entre dois templates para comparar o resultado. Funil de disparo, no detalhe da campanha, são os números de enviados, entregues e lidos, e não tem relação com o funil de vendas.

## Cooldown, opt-out e envio frio

Três proteções de envio do ZAP CRM BR:

- Cooldown ou anti-fadiga: intervalo mínimo para não mandar marketing repetido à mesma pessoa (padrão de 7 dias no canal oficial).
- Opt-out: o contato "Pediu para sair" e fica fora dos disparos de marketing. Também chamam de descadastro.
- Envio frio: no QRCode, mensagem para quem não conversou antes, sujeita a limites para reduzir o risco de bloqueio do número.

Nenhuma dessas proteções garante que o WhatsApp não bloqueie um número.

## Contato, etiqueta e campo personalizado

Contato é a ficha de um cliente ou lead, identificada pelo telefone. Lead é o interessado que ainda não comprou. Etiqueta é uma marca colorida para agrupar contatos, como tag ou marcador; um contato pode ter várias. Campo personalizado é uma informação extra criada pela sua empresa, como cidade ou data de compra. Nota interna é uma anotação que só a equipe vê. Etiquetas e campos são criados em "Configurações" → "Campos e etiquetas".

## Funil, Kanban, etapa e negócio

Funil é o quadro de vendas do ZAP CRM BR, também chamado de Kanban ou pipeline. Etapa é cada coluna do quadro, como proposta ou fechamento. Negócio é o cartão que representa uma venda possível, com valor, contato e responsável; também chamam de oportunidade, deal ou card. O negócio pode estar aberto, ganho ou perdido. Arrastar o cartão muda a etapa. Fica no menu "Funis".

## Automação, gatilho e fluxo

Automação é uma regra do tipo quando acontecer algo, faça tal coisa. O gatilho é o quando, como mensagem recebida, palavra-chave ou horário, e os passos são as ações. Fluxo, no menu "Fluxos" (Beta), é uma conversa guiada com perguntas, botões e menus, que os clientes também chamam de chatbot ou URA. Use automação para ações simples e fluxo para conduzir o cliente por opções. Os dois dependem de o canal estar conectado.

## Agente de IA, base de conhecimento e Assistente

Agente de IA é a inteligência artificial da sua conta, que sugere respostas ou responde os seus clientes, configurada em "Agentes de IA" com a chave de um provedor. Base de conhecimento são os documentos que ela consulta. Handoff é a passagem da conversa da IA para uma pessoa. O Assistente é outra coisa: o ajudante do painel, que tira dúvidas sobre o ZAP CRM BR para Proprietário e Admin e não conversa com os seus clientes.

## Formulário e área do contato

Formulário é uma página de perguntas do ZAP CRM BR para captar contatos, aberta por link, QR code ou dentro do seu site; também chamam de landing, pesquisa ou captação. A resposta vira ou atualiza um contato. Área do contato é um portal onde o seu cliente entra com o telefone e uma senha e vê os próprios dados; também chamam de portal do cliente. Os dois dependem do plano. Não confunda a área do contato com o painel da equipe.

## API, chave de API, webhook e MCP

API é a porta para outro sistema ler e gravar dados no ZAP CRM BR. Chave de API é a senha desse sistema, criada em "Chaves de API" e que deve ser guardada em segredo. Webhook é um aviso automático de um sistema para outro, por exemplo quando chega mensagem. MCP é um padrão que permite a assistentes de IA, como o Claude ou o Cursor, operar o CRM em linguagem comum usando uma chave de API. São recursos para integrações, geralmente configurados por quem cuida da tecnologia.

## Plano, cota, limite e acesso suspenso

Plano é o pacote contratado, com preço e recursos. Cota é o limite de cada item, como contatos, usuários, canais ou mensagens de IA, mostrado em "Plano e uso". Atingir a cota impede criar mais, sem apagar o que existe. "Acesso suspenso" é a tela de conta bloqueada pela plataforma; "Suspenso" no plano é um status diferente. Para vencimento, pagamento e troca de plano, veja "Plano e uso" ou fale com o suporte.

## Resposta rápida, notificação, presença e retenção

Quatro termos do dia a dia no ZAP CRM BR:

- Resposta rápida: texto pronto para inserir na conversa; também chamam de atalho ou mensagem salva.
- Notificação: aviso dentro do painel, no item "Notificações".
- Presença: bolinha que mostra se o colega está online, ausente ou offline.
- Retenção: regra de quanto tempo mensagens antigas são guardadas antes de uma limpeza automática.

As respostas rápidas ficam em "Configurações" → "Respostas rápidas".
