# WhatsApp oficial: conectar e gerenciar números

## O que é o WhatsApp oficial e onde fica

O WhatsApp oficial é o canal que usa a API do WhatsApp Business da Meta (a Cloud API). Fica em "Configurações" → "WhatsApp". É o único canal com templates, botões, listas e disparo em massa. A conta da Meta, o número e a cobrança pelas mensagens são seus: o ZAP CRM BR se conecta a eles com as credenciais que você informa.

Palavras que o cliente usa: API oficial, Cloud API, número da Meta, conectar o WhatsApp Business, WABA.

## Diferença entre WhatsApp oficial e WhatsApp QRCode

WhatsApp oficial ("Configurações" → "WhatsApp"): usa a API da Meta, exige um app na Meta e credenciais, tem templates e disparo em massa, segue a janela de 24 horas e a Meta cobra pelas mensagens.

WhatsApp QRCode ("Configurações" → "WhatsApp QRCode"): conecta um número lendo um QR Code, não é homologado pela Meta e o número pode ser banido. Não tem templates nem disparo em massa.

Para atendimento principal e campanhas, use o oficial. Os dois podem existir na mesma conta, e cada conversa fica no canal em que aconteceu.

## Quem pode configurar o WhatsApp oficial

No WhatsApp oficial, somente o Proprietário e o Admin salvam credenciais, redefinem a configuração, removem números, definem o número padrão e mudam o cooldown.

O Atendente e o Visualizador abrem a tela e veem o estado dos números, podem usar "Diagnosticar" e "Verificar com a Meta", mas, se tentarem salvar, a tela mostra um erro. No quadro de consumo, eles veem só o "Status de envio", sem os valores gastos.

## O que preparar na Meta antes de conectar um número oficial

Antes de conectar o número no ZAP CRM BR, você precisa ter, no lado da Meta:

1. um app do tipo "Empresa" no portal de desenvolvedores da Meta;
2. o produto "WhatsApp" adicionado ao app e vinculado à sua empresa;
3. um número de telefone na conta do WhatsApp Business;
4. um token de acesso permanente, gerado em Configurações da empresa → Usuários do sistema;
5. o PIN de verificação em duas etapas do número, se for número de produção.

A tela "Configurações" → "WhatsApp" traz o quadro "Instruções de configuração" com esses passos.

## Onde achar cada credencial da Meta

No painel do seu app na Meta, abra WhatsApp → Configuração da API e copie o ID do número de telefone e o ID da conta do WhatsApp Business. São dois códigos numéricos diferentes: não confunda o ID com o número de telefone em si.

O token permanente é criado em Configurações da empresa → Usuários do sistema, com permissão para o WhatsApp. O token temporário mostrado na Configuração da API expira em pouco tempo e não serve.

O "App ID" e o "App Secret" ficam no painel do app, em Configurações → Básico.

## Campos obrigatórios da tela Credenciais da API

No quadro "Credenciais da API":

- "ID do número de telefone": obrigatório.
- "Token de acesso permanente": obrigatório na primeira vez e digitado de novo sempre que você salvar.
- "ID da conta do WhatsApp Business": preencha sempre; sem ele não há templates nem recebimento de eventos.
- "Token de verificação do webhook": palavra ou frase que você inventa e repete na Meta.

O token salvo fica oculto por segurança. Para atualizar qualquer coisa, digite o token outra vez, senão aparece um aviso em inglês pedindo para reinseri-lo.

## Campos App ID e App Secret

"App ID" e "App Secret" aparecem como opcionais. Deixe em branco só se o token pertence ao app da Meta padrão desta instalação. Se você criou o seu próprio app na Meta, preencha os dois.

Sem o "App Secret" correto, o número parece conectado, você até envia, mas toda mensagem recebida é rejeitada em silêncio. Sem o "App ID" correto, templates com imagem no cabeçalho falham com "Unsupported post request". Ao salvar de novo, o "App Secret" deixado em branco mantém o valor já salvo.

## Campo PIN de verificação em duas etapas

O "PIN de verificação em duas etapas" tem exatamente 6 dígitos e serve para registrar o número na Meta, para que as mensagens recebidas cheguem ao ZAP CRM BR. É necessário em número de produção. Ele é definido no gerenciador do WhatsApp da Meta, nos números de telefone, em Verificação em duas etapas.

Números de teste da Meta não têm PIN: deixe em branco. Deixar em branco também mantém um registro que já existe. Sem PIN, a tela salva as credenciais, mas pula o registro de recebimento.

## Como conectar um número oficial passo a passo

1. Abra "Configurações" → "WhatsApp". Se já houver um número, clique em "Conectar outro número".
2. Preencha "ID do número de telefone", "ID da conta do WhatsApp Business" e "Token de acesso permanente".
3. Crie o "Token de verificação do webhook" e anote.
4. Preencha "App ID", "App Secret" e o PIN, se for o caso.
5. Clique em "Salvar configuração".
6. Copie a "URL de callback do webhook".
7. Na Meta, configure o webhook com essa URL e o mesmo token.
8. Clique em "Verificar com a Meta" e mande uma mensagem de teste.

## Como configurar o webhook na Meta

O webhook é o caminho pelo qual a Meta avisa o ZAP CRM BR sobre mensagens e entregas. Salve antes a configuração no ZAP CRM BR, com o token de verificação.

1. No app da Meta, vá em WhatsApp → Configuração.
2. Clique em "Editar" na seção de webhook.
3. Cole a "URL de callback do webhook", copiada do quadro "Configuração do webhook".
4. Digite o mesmo token de verificação.
5. Inscreva-se no campo "messages".

Para o status dos templates mudar sozinho, inscreva também os campos message_template_status_update e message_template_quality_update.

## A Meta recusa a URL ou o token do webhook

Sintoma: ao salvar o webhook no painel da Meta, aparece erro de verificação.

Causa mais comum: o token digitado na Meta é diferente do salvo no ZAP CRM BR, ou a configuração ainda não foi salva. Atenção: se você salvar a tela de novo com o "Token de verificação do webhook" vazio, o token antigo é apagado.

Como resolver:

1. No ZAP CRM BR, digite o token de acesso e um token de verificação, e clique em "Salvar configuração".
2. Na Meta, cole a URL exatamente como está e digite o mesmo token.
3. Verifique e salve.

## Sempre redigite o token de verificação ao salvar

Ao editar um número oficial já salvo, o campo "Token de verificação do webhook" aparece vazio, mesmo que exista um token gravado. Se você salvar com ele vazio, o token gravado é apagado, e a próxima verificação do webhook na Meta falha.

Por isso, sempre que clicar em "Salvar configuração", digite de novo o "Token de acesso permanente" e o mesmo "Token de verificação do webhook". Guarde os dois em um lugar seguro, como um gerenciador de senhas. Nunca mande esses tokens no chat nem para o suporte.

## Como testar a conexão do número oficial

1. Clique em "Testar conexão com a API". O botão só funciona depois de salvar.
2. Clique em "Verificar com a Meta", no aviso de registro. Ele confere se a Meta entrega os eventos.
3. Na lista de números, o botão "Diagnosticar" faz a checagem de um número.
4. De outro celular, envie uma mensagem para o número conectado.
5. Confira se ela aparece na "Caixa de entrada" e responda por lá.

"Credenciais válidas" significa só que o token funciona. O recebimento depende do registro e do webhook.

## O que significam os avisos da tela do número oficial

- "Credenciais válidas": o token autentica na Meta.
- "Não conectado": o token ou o ID foi recusado, ou nada foi configurado.
- O aviso que começa com Registrado: a Meta vai entregar os eventos deste número.
- "Não registrado — a Meta não vai entregar eventos": falta registrar. Digite o PIN e clique em "Salvar configuração".
- "Diagnóstico — última execução: ativo" ou "inativo": resultado da última checagem, com itens técnicos em inglês abaixo.

É possível ter credenciais válidas e, mesmo assim, não receber mensagens.

## Número oficial envia mas não recebe mensagens

Sintoma: o envio funciona, mas as respostas dos clientes não aparecem na Caixa de entrada.

Como resolver:

1. Confira se o aviso de registro começa com Registrado. Se não, informe o PIN e salve.
2. Na Meta, confira se a URL do webhook é a da tela e se o campo "messages" está inscrito.
3. Se você usa o seu próprio app da Meta, preencha o "App Secret" desse app e salve.
4. Clique em "Verificar com a Meta".
5. Envie uma nova mensagem de teste.

Se continuar, fale com o suporte, informando o horário do teste.

Também perguntam: mando mensagem mas não recebo a resposta dos clientes.

## Aviso A última tentativa falhou com no registro do número

Sintoma: o quadro de registro mostra "A última tentativa falhou com:" seguido de um texto da Meta, ou aparece um aviso de que o número foi salvo, mas a Meta não conseguiu registrá-lo.

Causa mais comum: PIN de verificação em duas etapas errado ou ausente.

Como resolver:

1. No gerenciador do WhatsApp da Meta, confira ou redefina o PIN do número.
2. No ZAP CRM BR, digite o token de acesso, o token de verificação e o PIN correto.
3. Clique em "Salvar configuração".
4. Clique em "Verificar com a Meta".

## Erro Meta API error ao salvar o número oficial

Sintoma: ao clicar em "Salvar configuração" ou "Testar conexão com a API", aparece um texto em inglês com Meta API.

Causa: a Meta recusou as credenciais, geralmente token expirado ou errado, ID do número trocado com o da conta, ou token sem permissão para o WhatsApp.

Como resolver:

1. Gere um token permanente novo em Usuários do sistema, com as permissões do WhatsApp.
2. Copie de novo os dois IDs na Configuração da API.
3. Cole sem espaços e salve.

O código 190 indica token expirado.

## Número já vinculado a outra conta

Sintoma: ao salvar, aparece um aviso em inglês de que o número já está ligado a outra conta desta instalação.

Causa: cada número oficial só pode estar conectado a uma conta do ZAP CRM BR por vez.

Como resolver: se o número é seu e está em uma conta antiga, entre nela como Proprietário ou Admin, vá em "Configurações" → "WhatsApp" e remova o número. Isso só libera o número quando ele nunca teve conversas naquela conta. Se havia conversas, ele é apenas desativado e continua preso lá: fale com o suporte. Sem acesso à outra conta, também fale com o suporte.

## O token salvo não pode ser descriptografado

Sintoma: a tela mostra o aviso "Stored token can't be decrypted", em inglês, com um botão de redefinição.

Causa: o token guardado não pode mais ser lido pelo sistema. Não é erro da Meta nem do seu celular.

Como resolver:

1. Clique em "Redefinir configuração" e confirme.
2. Preencha de novo as credenciais, com o token de acesso e o de verificação.
3. Clique em "Salvar configuração".

Se o aviso voltar depois de salvar, fale com o suporte: é um problema do servidor.

## Como ter vários números oficiais

É possível ter mais de um número do WhatsApp oficial, se o plano permitir. O limite aparece em "Plano e uso", como "Números oficiais do WhatsApp".

1. Em "Configurações" → "WhatsApp", clique em "Conectar outro número".
2. Preencha as credenciais do novo número e salve.

Com dois ou mais, a tela mostra uma lista, com nome, status, selo "Padrão", telefone, consumo do mês e os botões "Diagnosticar", "Editar", "Definir como padrão" e remover. Os nomes são automáticos (WhatsApp Oficial, WhatsApp Oficial 2) e a tela não permite renomear.

## Botão Conectar outro número desativado

Sintoma: o botão "Conectar outro número" está apagado, com o aviso "Seu plano não inclui outro número oficial" e a contagem de usados.

Causa: a conta já usa todos os números oficiais do plano.

Como resolver: mude para um plano com mais números, em "Plano e uso", ou remova um número que não usa. Um número sem conversas é excluído; um número com histórico é desativado, e reativá-lo depois também depende de haver vaga no plano.

## Número padrão do WhatsApp oficial

Quando há mais de um número oficial, um deles leva o selo "Padrão". Ele é o número usado quando nada mais indica qual usar. As conversas já existentes continuam no número em que começaram, e campanhas já criadas guardam o número escolhido.

Para trocar, clique em "Definir como padrão" no cartão do número. Só Proprietário e Admin veem esse botão. A tela confirma informando que o número agora é o padrão.

## Status dos números na lista

Cada número da lista tem um status:

- "Conectado": credenciais aceitas pela Meta.
- "Desconectado": o número não está ativo. Abra "Editar" e salve as credenciais de novo.
- "Conectando": configuração em andamento. Use "Diagnosticar".
- "Erro": a Meta recusou a credencial. Gere um token novo e salve.

Um número removido que tinha conversas fica desativado e sai da lista. Se aparecer "Telefone ainda não confirmado", clique em "Diagnosticar" para buscá-lo na Meta.

## Como remover um número do WhatsApp oficial

1. Em "Configurações" → "WhatsApp", na lista, clique no ícone de lixeira do número. Com um número só, use "Redefinir configuração".
2. Confirme no aviso do navegador.

Se o número nunca teve conversas, ele é excluído. Se tem histórico, o token, o token de verificação e o "App Secret" são apagados e o número é desativado: as conversas continuam, mas ele não envia nem recebe. Só Proprietário e Admin podem remover.

## Como reativar um número oficial removido

Um número oficial removido que tinha conversas é desativado, e deixa de aparecer na lista de números. O histórico continua guardado.

Para reativar:

1. Abra "Configurações" → "WhatsApp". Se houver outro número, clique em "Conectar outro número".
2. Informe o mesmo "ID do número de telefone", o token de acesso, o token de verificação e, se usa app próprio, o "App Secret".
3. Clique em "Salvar configuração".

O número antigo volta com as conversas. Sem vaga no plano ele não volta, mesmo que a tela mostre mensagem de sucesso: confira se ele aparece e veja "Plano e uso".

## Redefinir configuração apaga as conversas?

O botão "Redefinir configuração" não apaga conversas. Com histórico, o número é desativado: conversas, cooldown e limite de envio ficam, mas o token, o token de verificação e o "App Secret" são apagados. Sem nenhuma conversa, o número é removido por completo.

A confirmação aparece em inglês. O número só volta a enviar e receber quando você salvar de novo o mesmo ID do número de telefone, com as credenciais, e o plano precisa ter vaga. Para só trocar o token, não redefina: digite o token novo e salve.

## Como trocar o token que expirou

Sintoma: os envios param e a tela mostra "Não conectado", status "Erro" ou "Credencial sem acesso. Refaça o token deste número".

Como resolver:

1. Na Meta, em Usuários do sistema, gere um token permanente novo.
2. Em "Configurações" → "WhatsApp", abra o número ("Editar", se houver lista).
3. Digite o token novo e também o token de verificação.
4. Clique em "Salvar configuração".
5. Use "Testar conexão com a API".

Não é preciso remover o número.

## Cooldown anti-fadiga do número oficial

No quadro "Cooldown / anti-fadiga", o campo "Dias sem reenviar marketing ao mesmo contato" evita repetir campanha de marketing para a mesma pessoa. Aceita de 0 a 90 dias; o padrão é 7 e 0 desativa. Salve em "Salvar cooldown".

Contatos dentro do prazo chegam desmarcados na triagem do disparo, e um administrador pode reincluí-los manualmente. Só Proprietário e Admin alteram. Esse cuidado protege a qualidade do número na Meta.

## Quando chamar o suporte sobre o WhatsApp oficial

Fale com o suporte quando o registro e o webhook estiverem corretos e as mensagens não chegarem, quando o aviso de token que não pode ser lido voltar, quando o número estiver preso em outra conta ou quando houver erro que se repete ao salvar ou remover.

Informe o nome do número, o texto exato do erro, o horário do teste e o que já tentou. Nunca envie token, "App Secret" ou PIN. Bloqueio ou análise da sua conta na Meta se resolve com a Meta.
