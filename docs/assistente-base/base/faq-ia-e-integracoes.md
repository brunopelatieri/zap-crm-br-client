# Perguntas sobre agente de IA e integrações

## Como faço para colocar um robô para responder meus clientes?

O robô é o agente de IA da sua conta. No menu "Agentes de IA", aba "Configuração", escolha o "Provedor", cole a sua "Chave de API", escreva o "Contexto do negócio e instruções", ligue "Ativar assistente de IA" e clique em "Salvar". Teste na aba "Playground". Depois ligue "Resposta automática a mensagens recebidas" e salve. Só Proprietário e Admin configuram, e o plano precisa incluir IA.
Outras formas de perguntar: atendimento automático, chatbot, resposta automática.

## A IA não tá respondendo os clientes, o que faço?

Confira nesta ordem: as chaves "Ativar assistente de IA" e "Resposta automática a mensagens recebidas" ligadas e salvas; nenhuma automação ativa de nova mensagem ou palavra-chave no menu "Automações" para aquele número, porque a IA cede a vez a ela; a conversa sem atendente atribuído; a faixa sem "O assistente de IA está pausado aqui"; o limite de respostas não esgotado; e saldo na conta do provedor. Áudio e foto sem texto não são respondidos.
Outras formas de perguntar: o robô parou, IA muda, não responde sozinho.

## A IA respondeu uns clientes e depois parou numa conversa. Por quê?

O mais comum é o limite do campo "Máximo de respostas automáticas por conversa", que vem com 3. Ao atingir o limite o agente apenas para de responder ali, sem avisar. Também para se um atendente respondeu ou assumiu, ou se a IA transferiu a conversa. Depois do limite, religue clicando em "Assumir" e depois em "Retomar IA". Se a conversa ficou atribuída a um atendente, remova a atribuição. Você pode aumentar o limite até 20 na aba "Configuração".

## Respondi um cliente e o robô parou. Como volto a IA nessa conversa?

Quando você responde uma conversa sem responsável, ela passa a ser sua, e o agente de IA não responde conversa com atendente atribuído. Para devolver ao robô, remova a atribuição da conversa, deixando-a na fila. Se aparecer a faixa "O assistente de IA está pausado aqui", clique em "Retomar IA".

## Preciso pagar pela IA? Quanto custa?

A IA usa a chave da sua empresa em um provedor como OpenAI, Anthropic ou OpenRouter, e o consumo é cobrado por eles, na sua conta lá. O ZAP CRM BR não cobra por token nem informa preço dos provedores. O plano precisa incluir o item de IA, visível em "Plano e uso". O consumo aparece na aba "Uso" do menu "Agentes de IA"; o valor em dólar só aparece com o OpenRouter.

## Onde eu coloco a chave da OpenAI?

No menu "Agentes de IA", aba "Configuração", escolha "OpenAI" em "Provedor" e cole a chave em "Chave de API". Clique em "Testar chave" e depois em "Salvar". A chave é criada no site da própria OpenAI, fica guardada criptografada e não é mostrada de novo. Não envie a chave por chat nem para o suporte.

## Deu erro na chave da IA, o que significa?

As mensagens do provedor vêm em inglês. "rejected the API key" é chave errada ou de outro provedor. "has no credits for this request" é falta de saldo no provedor. "rate limit reached" é excesso de pedidos, espere um pouco. "API error (404)" costuma ser modelo que não existe: confira o campo "Modelo". "Stored API key could not be decrypted — re-enter your key." pede para digitar a chave de novo e salvar.

## Posso usar o ChatGPT ou o Claude como agente?

Sim, pela chave de programador deles: escolha "OpenAI" para modelos da OpenAI, "Anthropic (Claude)" para o Claude ou "OpenRouter" para vários modelos. A assinatura do aplicativo de conversa, como a do ChatGPT, é diferente da chave de API e não vale aqui. Crie a chave no painel de desenvolvedor do provedor e adicione crédito.

## A IA entende áudio ou foto que o cliente manda?

Não. O agente de IA da conta só lê mensagens de texto. Áudio, foto, documento ou figurinha sem texto não são respondidos, e o conteúdo não é transcrito. Esses casos ficam na "Caixa de entrada" para um atendente. Se isso é comum no seu negócio, peça na mensagem de boas-vindas que o cliente escreva, ou acompanhe as conversas não lidas.

## Como faço a IA passar para um atendente?

A transferência é automática quando o cliente pede uma pessoa, está reclamando, quando falta informação segura ou quando o envio falha. Em "Transferir para", na aba "Configuração", escolha a pessoa ou a fila. Você também pode escrever no contexto do negócio os assuntos que sempre vão para um atendente. Para parar o robô você mesmo, clique em "Assumir" na conversa.

## Quero a IA só fora do horário comercial, dá?

Não há horário de atendimento no agente de IA: não dá para agendar quando ele liga ou desliga. O que existe são as chaves "Ativar assistente de IA" e "Resposta automática a mensagens recebidas", que você liga e desliga manualmente e salva. Atenção: as automações têm condição de horário, mas uma automação ativa de nova mensagem ou palavra-chave faz a IA não responder naquele número, mesmo dentro do horário. Então não dá para combinar as duas para a IA atuar só à noite.

## Posso ter um robô diferente para cada número?

Não. Há um único agente de IA por conta, com o mesmo contexto, chave e base de conhecimento para todos os números. Você pode orientar no "Contexto do negócio e instruções" sobre produtos diferentes. Já as automações podem ser limitadas a um número, e uma automação de nova mensagem no número faz a IA ceder a vez naquele número.

## Como ensinar a IA sobre meus produtos?

Coloque o essencial no "Contexto do negócio e instruções" e o conteúdo longo na "Base de conhecimento", na aba "Configuração": "Texto", "Arquivo" (PDF, DOCX, TXT, MD ou CSV, até 10 MB), "Página da web" ou "Perguntas e respostas". Espere o documento ficar "Pronto" e confira em "Testar recuperação". A IA não é treinada: ela consulta esses textos a cada resposta.
Outras formas de perguntar: treinar a IA, enviar catálogo.

## Mandei meu PDF e deu erro de texto. E agora?

Se apareceu "Nenhum texto legível foi encontrado. PDFs digitalizados (só imagem) não são aceitos.", o PDF é uma foto, e o sistema não faz leitura de imagem. Digite o conteúdo em "Texto" ou gere um PDF com texto selecionável. Se aparecer "Este PDF tem senha. Remova a senha e tente de novo.", tire a senha. O limite é 10 MB e 500 páginas.

## Posso mandar uma planilha do Excel para a base de conhecimento?

Excel direto não é aceito. Salve a planilha como CSV e envie em "Arquivo". A primeira linha deve ter os nomes das colunas, porque cada linha vira uma frase do tipo "Produto: nome; Preço: valor", que a IA consegue ler. O limite é 10 MB e 500 mil caracteres de texto. Se os preços mudam, envie um arquivo novo e exclua o antigo.

## Documento da base ficou como Erro, o que faço?

Leia o motivo na própria linha do documento. Se falar em indexação semântica, confira a "Chave de embeddings" e o saldo no provedor. Depois clique em "Reindexar este documento". Documento com "Erro" não é consultado pela IA. Se ficar muito tempo "Na fila", clique em reindexar e, persistindo, fale com o suporte.

## A IA tá inventando ou respondendo errado, como arrumo?

Primeiro use "Testar recuperação" com a mensagem do cliente para ver se o trecho certo aparece. Ajuste a base com as palavras que o cliente usa, apague informação vencida e escreva no contexto do negócio o que o agente não pode prometer. Teste no "Playground". A aba "Ajuste" permite aprovar exemplos de boas respostas. Para assuntos sensíveis, mande transferir para um atendente.

## A IA não manda o link do meu catálogo, por quê?

A resposta automática segura links que a sua empresa não escreveu, e passa a conversa para um atendente. Escreva o endereço exatamente como deve ser enviado no "Contexto do negócio e instruções" ou em um documento da base. Assim o agente pode usá-lo. Isso protege contra links falsos colocados por alguém em uma mensagem.

## O que é rascunho com IA na conversa?

É o botão "Gerar resposta com IA", ao lado do campo de texto, que escreve uma sugestão para você revisar. Nada é enviado sozinho. Precisa da chave "Ativar assistente de IA" ligada; a resposta automática não precisa. Se aparecer um aviso em inglês dizendo que a IA não está configurada, vá ao menu "Agentes de IA" → aba "Configuração".

## A IA consegue etiquetar contato ou criar negócio no funil?

Sim, se você ligar as ferramentas na aba "Ferramentas", só Proprietário e Admin. Há "Adicionar etiquetas ao contato", "Criar um negócio", "Mover um negócio de etapa", entre outras. Elas nascem desligadas e exigem marcar as etiquetas, campos, funis e etapas permitidos: lista vazia recusa tudo. O modelo precisa aceitar ferramentas; confira com "Testar ferramentas".

## Posso ligar a IA ao meu sistema de estoque ou pedidos?

Pode, com "Ferramentas HTTP" na aba "Ferramentas": você cadastra um endereço https do seu sistema e os campos que o agente preenche. Exige alguém que saiba programar para criar esse serviço. Há limite de 20 ferramentas por conta, resposta de até 4 KB e tempo máximo de 10 segundos. Teste com "Simular" antes de ligar. Não há conector pronto para ERP.

## O que é a aba Ajuste? Ela treina a IA?

Não treina nenhum modelo. Na aba "Ajuste" você aprova ou escreve exemplos de mensagem do cliente e resposta ideal, e os 3 mais parecidos entram como referência quando o agente responde. Precisa de embeddings para escolher os parecidos. Em "Avaliação" você monta casos de teste para comparar o agente antes e depois de mudanças.

## Como sei o que a IA fez numa conversa?

Respostas automáticas aparecem na conversa com o selo "IA". Se você usa ferramentas, o quadro "Histórico de chamadas", no fim da aba "Ferramentas", mostra o que o agente consultou ou mudou e o botão "Abrir conversa". Mudanças no CRM também aparecem em "Atividades" como "Agente de IA". Quando há transferência, a faixa da conversa mostra um resumo curto em inglês.

## Onde crio a chave de API?

Menu "Configurações" → "Chaves de API" → "Nova chave de API". Dê um nome, marque as permissões, clique em "Criar chave" e copie na hora, porque ela aparece uma única vez. Só Proprietário e Admin criam. Essa chave é da API do ZAP CRM BR, diferente da chave do provedor de IA, que fica em "Agentes de IA".
Outras formas de perguntar: token, chave de integração.

## Perdi a chave de API, como vejo de novo?

Não dá: o sistema não guarda a chave completa. Revogue a antiga em "Configurações" → "Chaves de API" com "Revogar", crie uma nova e atualize o sistema que a usava. A revogação vale no próximo pedido.

## A integração parou com erro 403, o que é?

403 forbidden quer dizer que a chave não tem a permissão necessária: crie outra chave com a permissão certa, porque não dá para editar uma pronta. 403 quota_exceeded é limite do plano; 403 feature_not_in_plan é recurso fora do plano; 403 account_blocked é conta bloqueada, e nesse caso fale com o suporte. O erro 401 é chave errada ou revogada, e 429 é excesso de pedidos.

## Como faço o formulário do meu site criar contato no CRM?

Há duas opções. Uma é usar os formulários próprios do ZAP CRM BR, no menu "Formulários", sem programação. A outra, para um formulário que já existe no seu site, é o webhook de entrada: o seu site ou uma ferramenta como o n8n envia POST para /api/v1/ingest/contact com uma chave com permissão "Webhook de entrada". Falhas aparecem em "Configurações" → "Log de webhook".

## Como recebo um aviso quando o cliente manda mensagem?

Para o seu sistema, cadastre um webhook de saída pela API, em /api/v1/webhooks, com um endereço https público. Não há tela para isso. Cada aviso é enviado uma vez, sem nova tentativa, e o webhook desliga após 15 falhas seguidas. Para a equipe acompanhar, use o menu "Notificações" e a "Caixa de entrada".

## Onde fica a tela de webhooks?

Não existe tela para webhooks de saída: são criados e geridos pela API pública, o que exige um programador ou uma ferramenta como o n8n. O que há nas telas é o "Log de webhook", em "Configurações", que mostra só falhas do webhook de entrada, e o "Repetidor do webhook da Meta", em "Configurações" → "Chaves de API", para quem precisa do evento original da Meta.

## Tem integração com n8n, Zapier ou Make?

Não há aplicativo ou conector oficial do ZAP CRM BR dentro dessas ferramentas. A integração é feita pela API pública, pelo webhook de entrada de contatos e pelos webhooks de saída, usando os passos genéricos de requisição HTTP e de webhook que essas ferramentas oferecem. Automações do CRM também têm o passo "Enviar webhook".

## Posso usar o Claude Desktop para mexer no CRM?

Sim, pelo MCP da conta. Você usa uma chave de API sua e instala o servidor MCP no Claude Desktop ou em programas como Cursor e VS Code. Por padrão ele só lê; escrita, exclusão e disparo exigem ligar opções próprias. O pacote ainda não está publicado nos repositórios públicos, então a instalação costuma precisar de ajuda técnica. O ChatGPT no navegador não é compatível.

## Dá para agendar disparo ou enviar mensagem pela API?

Sim. POST /api/v1/messages envia mensagem a um telefone, e /api/v1/broadcasts cria disparo; rascunhos podem ser agendados ou enviados. É preciso chave com as permissões de mensagens ou de disparos. Fora da janela de 24 horas, na API oficial, só modelo aprovado. O envio imediato aceita até 1.000 destinatários por pedido e não confere horário, quem pediu para sair nem o limite da Meta; para isso, use rascunho e depois agende ou envie.

## A API cria negócio no funil ou fecha conversa?

Não. A API pública não cria nem move negócios e não atribui nem fecha conversas; ela lê conversas e funis. Também não cria modelos de mensagem, não convida membros e não mexe em plano. Para essas tarefas use as telas "Funis" e "Caixa de entrada", ou as ferramentas do agente de IA, que criam e movem negócios das conversas que ele atende.

## O plano mostra limite de chamadas de ferramenta. O que é?

É "Chamadas de ferramenta do agente de IA por mês", quantas consultas e ações o agente pode fazer no mês. Cada uso de uma ferramenta conta, inclusive as de consulta. Quando acaba, a ferramenta é recusada e o agente responde sem ela ou transfere. Veja o total usado em "Plano e uso".

## Os dados dos meus clientes vão para a OpenAI?

Sim: para gerar a resposta, o texto recente da conversa, trechos da base de conhecimento e, se você usa ferramentas, dados do contato permitidos vão para o provedor escolhido. No OpenRouter há a opção "Usar só provedores que não retêm dados para treino". Informe isso na sua política de privacidade e não coloque dados sensíveis no contexto nem na base.
