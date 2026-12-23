# Agentes de IA: configurar e usar

## O que são os Agentes de IA da sua conta

Os "Agentes de IA" são a inteligência artificial da sua conta, que ajuda a atender os seus clientes no WhatsApp. O agente faz duas coisas: sugere um rascunho de resposta para o atendente e, se você ligar, responde sozinho às mensagens recebidas. O agente de IA da conta é diferente do Assistente do ZAP CRM BR, que é o chat de ajuda sobre o sistema dentro do painel. Cada conta tem um único agente, com uma única configuração, que vale para todos os números de WhatsApp conectados. Não é possível criar um agente diferente para cada número, equipe ou funil.

## Onde fica a configuração do agente de IA

O agente de IA fica no menu "Agentes de IA". A tela tem as abas "Playground", "Configuração", "Ferramentas", "Ajuste" e "Uso". Quando a conta ainda não tem agente configurado, a tela abre direto em "Configuração"; depois de configurado, abre em "Playground". A configuração do agente não fica no menu "Configurações": o caminho certo é menu "Agentes de IA" → aba "Configuração". Na mesma aba ficam o provedor, a chave, o comportamento, a resposta automática e a "Base de conhecimento".

## Quem pode configurar e usar o agente de IA

A permissão no agente de IA depende do papel:

- Proprietário e Admin configuram tudo e veem as abas "Ferramentas", "Ajuste" e "Uso".
- Atendente vê "Playground" e "Configuração", mas não altera nada na configuração; pode usar o Playground, gerar rascunho na conversa e usar os botões "Assumir" e "Retomar IA".
- Visualizador não usa o Playground nem gera rascunho.

Quem não é Proprietário nem Admin vê na configuração o aviso "Somente admins e proprietários podem alterar a configuração de IA."

## O agente de IA depende do plano

O agente de IA só funciona se o plano da conta incluir o item de IA. Sem o item no plano, a tela "Agentes de IA" mostra o aviso "O agente de IA não está incluído no seu plano atual. Peça ao titular da conta para mudar de plano para usá-lo." e nenhuma aba aparece. Nessa situação o agente também não responde sozinho, o rascunho na conversa não funciona e a base de conhecimento fica indisponível. Para saber o que o seu plano inclui, abra o menu "Plano e uso" e procure por "IA (rascunho / auto-resposta)".

## Qual chave e qual provedor o agente de IA usa

O agente de IA usa uma chave própria da sua empresa: você cria a chave no site do provedor e cola no sistema. Os provedores aceitos são "OpenAI", "Anthropic (Claude)" e "OpenRouter". O uso da IA é cobrado pelo provedor, direto na sua conta lá, e não pelo ZAP CRM BR. A chave é guardada criptografada e nunca é mostrada de novo depois de salva: o campo "Chave de API" aparece preenchido com pontinhos. Ao clicar no campo, ele esvazia para você digitar uma chave nova; se salvar sem digitar nada novo, a chave antiga continua valendo.

## Como configurar o agente de IA pela primeira vez

1. Abra o menu "Agentes de IA" e a aba "Configuração".
2. Em "Provedor", escolha "OpenAI", "Anthropic (Claude)" ou "OpenRouter".
3. Confira o campo "Modelo".
4. Cole a sua chave em "Chave de API" e clique em "Testar chave".
5. Escreva o "Contexto do negócio e instruções".
6. Ligue "Ativar assistente de IA".
7. Clique em "Salvar" e teste na aba "Playground".

Só depois de testar, ligue "Resposta automática a mensagens recebidas". Se o campo da chave estiver vazio no primeiro cadastro, aparece "Digite sua chave de API."

## Como escolher o modelo de IA

O campo "Modelo" é de texto livre: ele já vem preenchido com um modelo sugerido para o provedor escolhido e você pode trocar pelo identificador de outro modelo do mesmo provedor. No "OpenRouter" existe busca no catálogo, logo abaixo do campo, com preço por milhão de tokens e a etiqueta "ferramentas" ou "sem ferramentas" em cada modelo. Se você pretende usar a aba "Ferramentas", escolha um modelo com a etiqueta "ferramentas". Modelo digitado errado costuma dar erro no teste ou na primeira resposta. Deixar o campo vazio gera o aviso "Digite um nome de modelo."

## Como testar a chave do agente de IA

O botão "Testar chave", ao lado da "Chave de API", verifica a chave sem salvar nada. Se der certo, aparece "A chave funciona — o provedor respondeu." Na "OpenAI" e na "Anthropic (Claude)", o teste faz uma resposta mínima, então também confere o modelo. No "OpenRouter", o teste confere só a chave, sem gastar crédito: um modelo errado só aparece na primeira resposta, por isso teste também no "Playground". Ao clicar em "Salvar", o sistema confere de novo se a chave, o provedor ou o modelo mudaram, e não salva se o provedor recusar.

## Erros ao testar ou salvar a chave de IA

As mensagens do provedor aparecem em inglês:

- "rejected the API key": chave errada, apagada ou de outro provedor. Copie a chave de novo e confira o "Provedor".
- "has no credits for this request": sem saldo no provedor. Adicione crédito na sua conta do provedor.
- "rate limit reached": limite de pedidos do provedor. Espere um pouco e tente de novo.
- "API error (404)": em geral, o modelo não existe nessa conta. Confira o campo "Modelo".
- "The AI provider took too long to respond.": demora do provedor. Tente de novo.
- "Stored API key could not be decrypted — re-enter your key.": digite a chave de novo e salve.

## Para que serve a chave de embeddings

A "Chave de embeddings" é opcional e liga a busca por sentido na base de conhecimento, que acha o trecho certo mesmo quando o cliente usa outras palavras. Sem ela, a base continua funcionando, mas só com busca por palavras. No "OpenRouter", a mesma chave do chat já gera os embeddings, sem preencher nada. Na "OpenAI" e na "Anthropic (Claude)" é preciso preencher o campo; na "OpenAI" pode ser a mesma chave de cima. A Anthropic não gera embeddings: use uma chave da OpenAI ou do OpenRouter nesse campo. Depois de adicionar a chave, clique em "Reindexar tudo" na base de conhecimento.

## Privacidade dos dados no OpenRouter

Com o provedor "OpenRouter", aparece o quadro "Privacidade no OpenRouter". O texto das conversas e os trechos da base passam pelo OpenRouter e depois pelo provedor do modelo escolhido. A chave "Usar só provedores que não retêm dados para treino" vem desligada. Ligada, o OpenRouter só usa provedores que atendem a essa regra; alguns modelos, principalmente os gratuitos, não têm nenhum, e a resposta falha com erro de roteamento. O filtro vale só para o chat, não para os embeddings. Em qualquer provedor, o conteúdo da conversa é enviado a ele para gerar a resposta.

## O que escrever no contexto do negócio e instruções

O campo "Contexto do negócio e instruções" é o roteiro do agente de IA, usado nos rascunhos e na resposta automática. Escreva com clareza:

1. Quem é a empresa e o que vende.
2. O tom de voz.
3. O que o agente pode e não pode prometer.
4. Quando passar para um atendente, como preço negociado, reclamação ou cancelamento.

Informação longa, como tabela de preços e políticas, fica melhor na "Base de conhecimento". O agente já é orientado a responder no idioma do cliente, a ser breve e a não inventar preços nem prazos. Não coloque senhas nem dados sigilosos.

## Como ver e restaurar versões antigas do prompt

Todo salvamento que muda o "Contexto do negócio e instruções" cria uma versão. Para consultar, o Proprietário ou o Admin clica em "Histórico de versões", acima do campo (o botão aparece depois que o agente já foi configurado). Na janela, escolha uma versão à esquerda, compare com o "Prompt atual" ou com a "Versão anterior" e clique em "Restaurar esta versão". Restaurar também vira uma versão nova, então nada se perde. Se houver texto ainda não salvo no campo, restaurar substitui o prompt salvo: recarregue a tela para ver o resultado.

## Para que serve a chave Ativar assistente de IA

A chave "Ativar assistente de IA" é o interruptor geral do agente. Desligada, o botão "Gerar resposta com IA" não gera rascunho e a resposta automática não roda; a chave "Resposta automática a mensagens recebidas" fica bloqueada na tela. O "Playground" funciona mesmo com o interruptor desligado, para você testar antes de colocar no ar. Mudanças nas chaves só valem depois de clicar em "Salvar".

## Como ligar a resposta automática

A resposta automática faz o agente de IA responder sozinho às mensagens dos clientes.

1. Menu "Agentes de IA" → aba "Configuração".
2. Ligue "Ativar assistente de IA".
3. Ligue "Resposta automática a mensagens recebidas".
4. Ajuste "Máximo de respostas automáticas por conversa".
5. Escolha o destino em "Transferir para".
6. Clique em "Salvar".

Teste antes no "Playground". A resposta sai pelo mesmo número em que o cliente escreveu, tanto no WhatsApp oficial quanto no WhatsApp QRCode, e aparece na conversa com o selo "IA".

## Quando a IA não responde: conta e automações

O agente de IA não responde sozinho em nenhuma conversa quando:

- a conta está bloqueada ou o plano não inclui IA;
- "Ativar assistente de IA" ou "Resposta automática a mensagens recebidas" está desligada, ou a mudança não foi salva;
- existe uma automação ativa com o gatilho de nova mensagem recebida ou de palavra-chave, sem número definido ou definida para o número da conversa, mesmo que a palavra-chave não bata.

Essa última é a causa mais comum: a IA cede a vez à automação para o cliente não receber duas respostas. Uma automação restrita a outro número não atrapalha.

## Quando a IA não responde: conversa e mensagem

O agente de IA também fica calado em uma conversa quando:

- há um atendente atribuído à conversa;
- a IA está pausada ali, por transferência ou pelo botão "Assumir";
- o limite de respostas automáticas da conversa foi atingido;
- um fluxo tratou a mensagem;
- o cliente mandou áudio, foto ou figurinha sem texto, reagiu ou tocou em um botão ou lista;
- a mensagem foi um pedido de descadastro, a palavra-chave da área do contato ou um código de formulário.

Há ainda um teto de 30 respostas automáticas por minuto na conta toda.

## A IA não está respondendo: como resolver

Sintoma: o cliente manda mensagem e o agente de IA não responde. Confira nesta ordem:

1. Na aba "Configuração", as duas chaves estão ligadas e salvas.
2. No menu "Automações", não há automação ativa de nova mensagem ou palavra-chave para esse número.
3. Na conversa, não há atendente atribuído.
4. A faixa da conversa não mostra "O assistente de IA está pausado aqui"; se mostrar, clique em "Retomar IA".
5. O limite de respostas não se esgotou: clique em "Assumir" e depois em "Retomar IA" para zerar a contagem.
6. No "Playground", o agente responde sem erro e há saldo no provedor.

Também perguntam: a IA parou de responder sozinha, ontem estava funcionando.

## Máximo de respostas automáticas por conversa

O campo "Máximo de respostas automáticas por conversa" aceita de 1 a 20 e vem com 3. Depois desse número de respostas do robô em uma conversa, o agente de IA para de responder ali, sem avisar o cliente e sem transferir a conversa sozinho: ela fica na caixa de entrada esperando um atendente. A faixa da conversa pode continuar dizendo que o assistente está respondendo. O texto da tela junto de "Transferir para" fala em limite de respostas, mas atingir o limite apenas silencia o robô. Para liberar novas respostas em uma conversa, clique em "Assumir" e depois em "Retomar IA", que zera a contagem.

Também perguntam: quando chega no limite de respostas, a IA avisa o cliente e passa para um atendente?

## Como funciona a transferência para um atendente

O agente de IA transfere para uma pessoa quando o cliente pede um humano, está irritado ou reclamando, quando falta informação para responder com segurança, ou quando o envio da resposta falha. Ao transferir, o robô fica pausado naquela conversa e deixa um resumo curto, que aparece na faixa da conversa e começa em inglês com "AI agent handed off". Em "Transferir para" você escolhe um membro da equipe ou "Fila sem atribuição (qualquer atendente pode assumir)". Se o membro escolhido tiver saído da conta ou virado Visualizador, a conversa fica na fila. A IA não avisa o cliente sozinha que vai transferir.

## Resposta da IA retida por causa de link

Na resposta automática, o agente de IA não envia link que a sua empresa não escreveu. Se a resposta gerada tiver um endereço que não está no "Contexto do negócio e instruções", nos trechos usados da base de conhecimento ou nos exemplos aprovados, ela é segurada e a conversa vai para um atendente. Isso protege contra documentos ou mensagens mal-intencionados. Sintoma comum: o cliente pede o link de pagamento ou do catálogo e é transferido. Como resolver: escreva o endereço exatamente como deve ser enviado no "Contexto do negócio e instruções".

## Como assumir a conversa ou retomar a IA

Com a resposta automática ligada, a conversa mostra uma faixa acima do campo de texto. "O assistente de IA está respondendo automaticamente" vem com o botão "Assumir": ele pausa o robô naquela conversa e atribui a conversa a você. "O assistente de IA está pausado aqui" vem com o botão "Retomar IA": ele religa o robô, remove a atribuição, apaga o resumo da transferência e zera a contagem de respostas. O Atendente retoma só conversa sua ou da fila; a de outro atendente exige um Admin. Depois de ligar a resposta automática, recarregue a página para a faixa aparecer.

## Se um atendente responder, a IA para naquela conversa

Quando um atendente envia uma mensagem pela caixa de entrada em uma conversa sem responsável, a conversa passa a ser dele. Como o agente de IA não responde em conversa com atendente atribuído, o robô deixa de responder ali. Nesse caso a faixa da IA some, sem o botão "Retomar IA". Para devolver ao robô, remova a atribuição da conversa (devolva à fila). Se a conversa também estiver pausada, use "Retomar IA".

## Como gerar um rascunho de resposta com IA na conversa

Na caixa de entrada, abra a conversa e clique no botão com o ícone de brilho ao lado do campo de texto, chamado "Gerar resposta com IA". O agente de IA escreve uma sugestão dentro do campo de digitação. Nada é enviado sozinho: leia, edite se quiser e envie. O rascunho usa o contexto do negócio, a base de conhecimento e as últimas mensagens de texto da conversa. Só as ferramentas de consulta rodam no rascunho, nunca as de ação. Precisa da chave "Ativar assistente de IA" ligada; a resposta automática não precisa estar ligada.

## Erros ao gerar rascunho com IA

As mensagens de erro do rascunho aparecem em inglês:

- "AI isn't set up yet": o agente não está configurado ou o interruptor está desligado. Vá ao menu "Agentes de IA" → aba "Configuração" (a mensagem cita outro caminho).
- "AI replies aren't included in your plan.": o plano não inclui IA.
- "No messages to draft from yet.": a conversa não tem mensagem de texto.
- "Rate limit exceeded": muitos pedidos; espere um minuto. O limite é de 20 rascunhos por minuto por pessoa e 60 por conta.
- "Couldn't draft a reply." ou erro do provedor: teste a chave.

## Para que serve o Playground

O "Playground" é um chat de teste: você escreve como se fosse um cliente e vê como o agente de IA responderia, sem mandar nada pelo WhatsApp. Ele usa a mesma lógica da resposta automática, inclusive a transferência, indicada por "Aqui seria transferido para um humano". Abaixo da resposta aparecem as "Fontes:" usadas da base de conhecimento e as chamadas de ferramenta. As ferramentas de ação só simulam: nada é alterado. O botão "Limpar" recomeça a conversa de teste, que não fica salva. O teste gasta créditos da sua chave e não entra na aba "Uso".

## Onde ver o consumo e o custo da IA

A aba "Uso" do menu "Agentes de IA" aparece para Proprietário e Admin. Ela mostra "Total de tokens", "Chamadas de LLM", a divisão entre "Resposta automática" e "Rascunhos", o gráfico "Tokens por dia" e o quadro "Por modelo". Escolha o período de 7, 30 ou 90 dias. O valor de "Custo", em dólar, só aparece com o OpenRouter, porque os outros provedores não informam o custo. Os testes do Playground, a avaliação da aba "Ajuste" e os embeddings não entram nessa soma: confira o gasto total no painel do seu provedor.

## Limites de plano relacionados à IA

Além de incluir ou não a IA, o plano pode limitar:

- "Documentos da base de conhecimento da IA": quantos documentos a base pode ter.
- "Chamadas de ferramenta do agente de IA por mês": quantas consultas e ações o agente faz no mês.

Veja os números no menu "Plano e uso". O sistema não cobra por token: o custo das respostas é pago ao provedor da chave. O limite de mensagens ao Assistente do ZAP CRM BR é outra coisa e não tem relação com o agente de IA da conta.

## O que o agente de IA não faz

O agente de IA da conta:

- não ouve áudio nem entende imagem ou documento enviado pelo cliente;
- não tem horário de atendimento próprio nem agenda de ligar e desligar;
- não puxa conversa: só responde a mensagem recebida;
- não é treinado com os seus dados: ele consulta o contexto, a base de conhecimento e os exemplos a cada resposta;
- não tem configuração separada por número, equipe ou funil;
- não envia imagem, arquivo ou template, apenas texto.

O agente lê apenas as mensagens de texto mais recentes da conversa, cerca de 20.

## Como desligar ou remover o agente de IA

Para parar só as respostas automáticas, desligue "Resposta automática a mensagens recebidas" e clique em "Salvar". Para parar tudo, desligue "Ativar assistente de IA" e salve. O botão "Remover", no fim da aba "Configuração", apaga a chave e a configuração do agente (provedor, modelo, contexto e ajustes de ferramentas) na hora, sem pedir confirmação; depois disso é preciso colar a chave de novo. Os documentos da "Base de conhecimento" não são apagados por esse botão. Aparece "Configuração de IA removida."
