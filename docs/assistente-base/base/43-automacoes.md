# Automações: gatilhos, passos, condições e registros

## O que são as automações e onde ficam

Automações são sequências que o sistema executa sozinho quando algo acontece, como uma mensagem recebida ou um horário marcado. Cada automação tem um gatilho (quando começa) e passos (o que faz). Ficam no menu "Automações".

Na lista, cada cartão mostra o nome, o gatilho, quantas execuções já teve, quando foi a última e um botão liga e desliga. Para algo visual de perguntas e botões em sequência, use "Fluxos". Automação não usa inteligência artificial para escrever respostas.

## Quem pode criar, ativar e excluir automações

Automações podem ser criadas, editadas, ativadas, duplicadas e excluídas por Proprietário, Admin e Atendente. O Visualizador só consulta: o botão "Criar automação" fica desativado e tentativas de alterar são recusadas. As automações pertencem à conta, então toda a equipe vê as mesmas. Os envios feitos por automação saem pelo número conectado da conta, e templates enviados pela API oficial são cobrados pela Meta conforme as regras dela.

## Como criar uma automação

Para criar uma automação:

1. Abra o menu "Automações" e clique em "Criar automação", ou escolha um modelo em "Templates rápidos".
2. Dê um nome no alto da tela.
3. Em "Gatilho", escolha o "Tipo de gatilho" e preencha o que ele pedir.
4. Clique em "Adicionar etapa" e monte os passos.
5. Ligue a chave "Ativo" quando quiser que funcione.
6. Clique em "Salvar rascunho" (automação nova) ou "Salvar" (já existente).

Se salvar com a chave desligada, a automação fica guardada e não executa. As setas permitem mudar a ordem das etapas.

## Modelos prontos de automação (Templates rápidos)

Na tela "Automações" aparecem "Templates rápidos" enquanto a conta tem menos de 3 automações. São eles:

- "Mensagem de boas-vindas": saudação na primeira mensagem do contato.
- "Fora do expediente": responde fora do horário.
- "Qualificador de leads": pergunta quando chegam palavras como preço ou comprar e depois atribui a conversa.
- "Lembrete de follow-up": envia um lembrete 20 horas depois.
- "Reengajar antes da janela de 24h fechar": pergunta com botões antes de a janela fechar.

O modelo só preenche o editor. Revise os textos, escolha etiquetas e salve.

## Cuidados com os modelos prontos de automação

Antes de ativar um modelo pronto de automação, confira:

- "Mensagem de boas-vindas" tem um passo de etiqueta vazio: escolha a etiqueta ou exclua o passo, senão a ativação é recusada.
- "Fora do expediente" considera o período das 18h às 9h pelo relógio do servidor, que pode não ser o de Brasília, e não trata fim de semana.
- "Lembrete de follow-up" espera a partir da mensagem que iniciou a execução; se o cliente escrever de novo, o lembrete ainda é enviado.
- Se houver botões, o número precisa ser da API oficial.

## Ativar e desativar uma automação

Uma automação só executa quando está ativa. Use a chave no cartão da lista, ou a chave "Ativo" dentro do editor seguida de salvar. A tela confirma com "Automação ativada" ou "Automação pausada". Ao ativar, o sistema confere os passos; se faltar algo, a ativação é recusada e um aviso diz o que corrigir.

Desativar impede novas execuções, mas não cancela as que já estão paradas num "Aguardar": os passos seguintes ainda rodam no horário previsto. Para cancelar também essas esperas, exclua a automação.

## Editar, duplicar e excluir automação

No cartão da automação, o menu de três pontos tem "Editar", "Duplicar", "Ver registros" e "Excluir". "Duplicar" cria uma cópia desativada, para você ajustar antes de ligar. "Excluir" remove a automação e o histórico de execuções e não pode ser desfeito.

Se aparecer "Esta automação foi alterada em outro lugar. Recarregue a página e tente de novo.", outra pessoa ou outra aba salvou antes: recarregue e refaça. Ao editar passos de uma automação com esperas em andamento, execuções paradas podem ser canceladas.

## Escolher o número em que a automação vale

Quando a conta tem mais de um número conectado, o editor de automação mostra "Vale para o número". "Todos os números" faz a automação valer para qualquer um; escolhendo um número, ela só roda em eventos dele e responde por ele. Trocar o número limpa o template escolhido, porque templates pertencem ao número: escolha um aprovado para o novo.

Botões, listas e templates só funcionam em número da API oficial. Em número por QRCode esses passos falham, e a tela avisa quando algum canal não suporta o passo.

## Gatilhos de mensagem: nova mensagem, primeira mensagem e novo contato

Gatilhos de automação ligados a mensagens:

- "Nova mensagem recebida": qualquer mensagem do cliente.
- "Primeira mensagem do contato": a primeira vez que o contato escreve, inclusive se ele foi cadastrado antes à mão.
- "Novo contato criado": só quando o contato é criado automaticamente por uma mensagem recebida. Cadastro manual, importação, API e formulários não disparam esse gatilho.

Para boas-vindas, prefira "Primeira mensagem do contato".

## Gatilho Correspondência de palavra-chave

O gatilho "Correspondência de palavra-chave" inicia a automação quando a mensagem recebida traz uma das "Palavras-chave", separadas por vírgula. Em "Tipo de correspondência":

- "Contém": basta o texto aparecer na mensagem, inclusive dentro de outra palavra (oi também casa com depois).
- "Exato": a mensagem inteira precisa ser igual à palavra.

Maiúsculas não fazem diferença, mas acentos sim: preço e preco são diferentes, então cadastre as duas formas. Várias automações que casam com a mesma mensagem rodam todas.

## Gatilho Resposta de botão ou lista

O gatilho "Resposta de botão / lista" dispara quando o cliente toca em um botão ou item de lista cujo identificador esteja em "IDs de resposta". Use exatamente os mesmos IDs definidos no passo "Enviar botões" ou "Enviar lista" de outra automação, separados por vírgula. Assim você encadeia um menu: a automação A envia os botões e a automação B responde a cada opção.

Se um fluxo estiver conduzindo a conversa, ele consome o toque e a automação não dispara.

## Gatilhos Etiqueta adicionada e Conversa atribuída não disparam

Os gatilhos "Etiqueta adicionada" e "Conversa atribuída" aparecem na lista do editor de automações, mas hoje o sistema não os aciona sozinho: colocar uma etiqueta num contato ou atribuir uma conversa não inicia a automação, nem quando a etiqueta é colocada por outra automação.

Como contornar:

- Use palavra-chave, resposta de botão ou a primeira mensagem como gatilho.
- Para agir sobre quem tem uma etiqueta, use "Baseado em horário".
- Coloque as ações dentro da própria automação que adiciona a etiqueta.

## Gatilho Baseado em horário

O gatilho "Baseado em horário" executa a automação numa programação, uma vez para cada contato com a etiqueta escolhida em "Enviar para". Em "Frequência" há "Intervalo", "Diário", "Semanal", "Mensal" e o modo "Avançado". O menor intervalo é de 15 minutos, e a tela mostra os próximos disparos.

Regras: só roda em dias úteis, das 9h às 20h, no fuso indicado; quem pediu para sair é ignorado. A etiqueta é obrigatória. Se o horário nunca cair na janela, a ativação é recusada. Ele atende grupos pequenos: com mais de 100 contatos na etiqueta, parte pode ficar de fora.

## Gatilho Janela de 24h fechando

O gatilho "Janela de 24h fechando" tenta reengajar antes que a janela de 24 horas do WhatsApp oficial acabe. Ele vale para conversas abertas em que a última mensagem foi sua, ou seja, esperando o cliente. Em "Horas antes de a janela fechar" o padrão é 4 horas; o mínimo é 15 minutos e o máximo 24 horas. Dispara uma vez por conversa a cada janela.

Não dispara para quem pediu para sair nem para quem está dentro de um fluxo. A opção "Enviar a qualquer hora, ignorando o horário comercial" vem ligada. Contas só com QRCode não têm essa janela e o gatilho nunca dispara.

## Passos disponíveis numa automação

Os passos de automação são: "Enviar mensagem", "Enviar botões", "Enviar lista", "Enviar template", "Adicionar etiqueta", "Remover etiqueta", "Atribuir conversa", "Atualizar campo do contato", "Criar negócio", "Aguardar", "Condição (Se/Senão)", "Enviar webhook" e "Encerrar conversa". Eles rodam de cima para baixo.

Não existe passo de enviar imagem, áudio ou arquivo, de enviar e-mail, de chamar a inteligência artificial nem de iniciar um disparo ou um fluxo. Se um passo falha, a execução para ali e é registrada como "falhou".

## Passo Enviar mensagem e janela de 24 horas

O passo "Enviar mensagem" envia texto livre. Na API oficial, texto livre só chega dentro de 24 horas desde a última mensagem do cliente. Em "Quando a janela de sessão de 24h já tiver fechado" escolha:

- "Pular esta etapa": padrão em passos novos.
- "Falhar esta etapa": registra erro.
- "Enviar um template — cobrado pela Meta": usa um template aprovado.
- "Enviar por outro canal — grátis, sem template": usa um número QRCode conectado; há risco de banimento e limites de volume.

Se o template usado nessa alternativa for de Marketing, ele não vai para quem pediu para sair.

## Passos Enviar botões e Enviar lista

Os passos "Enviar botões" e "Enviar lista" mandam uma mensagem interativa em número da API oficial. Cada botão ou item tem um identificador e um título; guarde os identificadores para usar no gatilho "Resposta de botão / lista". Eles obedecem aos limites da Meta, e um conteúdo fora do limite impede a ativação. Também respeitam a janela de 24 horas, com as mesmas opções do passo de texto, menos o envio por outro canal, que não sabe mostrar botões nem listas. Em número por QRCode esses passos falham.

## Passo Enviar template na automação

O passo "Enviar template" usa um modelo aprovado pela Meta e funciona fora da janela de 24 horas. Na automação você escolhe só o template e o idioma: não há campos para preencher variáveis. Por isso use templates sem variáveis, senão a Meta recusa o envio. O envio é cobrado pela Meta e só funciona em número da API oficial. Se trocar o número da automação, escolha o template de novo. Atenção: esse passo não confere quem pediu para não receber marketing e envia mesmo assim. Os gatilhos "Baseado em horário" e "Janela de 24h fechando" já deixam essas pessoas de fora; os gatilhos de mensagem não. Para mandar um template com nome personalizado para muita gente, use "Disparos".

## Passos de etiqueta, campo do contato e negócio

Passos de automação que mexem no CRM:

- "Adicionar etiqueta" e "Remover etiqueta": escolha a etiqueta.
- "Atualizar campo do contato": "Nome", "E-mail", "Empresa" ou um campo personalizado, com o "Valor". O valor pode repetir o texto que o cliente mandou.
- "Criar negócio": escolha "Funil" e "Etapa" e dê um título; o cartão é criado aberto no funil, com a moeda da conta.

Não há passo para mover um negócio que já existe nem para apagar contato. Cada execução de "Criar negócio" cria um cartão novo, mesmo para o mesmo contato.

## Passos Atribuir conversa e Encerrar conversa

O passo "Atribuir conversa" passa o atendimento para alguém da equipe. Em "Modo" há "Atendente específico", em que você escolhe a pessoa, e "Rodízio". Atenção: o modo "Rodízio" hoje não alterna entre atendentes, ele atribui sempre a uma mesma pessoa da equipe. Para dividir o atendimento, crie automações separadas por palavra-chave, cada uma com um atendente. Visualizador não recebe conversas.

O passo "Encerrar conversa" marca a conversa do contato como encerrada. Sem número definido em "Vale para o número", esses dois passos agem nas conversas do contato em todos os números; com número definido, só na daquele número.

## Passo Aguardar

O passo "Aguardar" pausa a execução por um tempo em "Minutos", "Horas" ou "Dias". A retomada é feita pelo sistema em intervalos, então pode atrasar alguns minutos; não use para prazos de segundos. Enquanto está esperando, o registro aparece como "parcial".

A espera não se cancela sozinha quando o cliente responde: os passos seguintes rodam mesmo assim. Depois de uma espera longa, a janela de 24 horas pode ter fechado, por isso confira a opção de janela fechada nos passos de envio.

## Aguardar dentro de uma condição

Quando o passo "Aguardar" está dentro de um dos lados de uma "Condição (Se/Senão)", ele segura apenas os passos daquele lado. Os passos colocados depois da condição são executados na mesma hora, sem esperar. Se você precisa que tudo aconteça depois da espera, coloque todos esses passos dentro do mesmo lado, abaixo do "Aguardar", ou deixe o "Aguardar" antes da condição, na sequência principal. Depois de montar, teste com o seu próprio número e confira a ordem em "Ver registros".

## Condição (Se/Senão): o que dá para verificar

O passo "Condição (Se/Senão)" separa a automação em "Sim" e "Não". Em "Assunto":

- "Presença de etiqueta": se o contato tem a etiqueta.
- "Campo do contato": se um campo é igual a um valor.
- "Conteúdo da mensagem": se o texto recebido contém um trecho.
- "Horário do dia": se agora está dentro de um intervalo, no formato 18:00-09:00, pelo relógio do servidor.
- "Janela de sessão de 24h": "Janela está aberta", "Janela está fechada" ou "Janela está prestes a fechar", com o limite de minutos.

O campo "Operando" precisa estar preenchido para ativar.

## Como preencher o Operando das condições

No passo de condição da automação:

- "Conteúdo da mensagem": escreva o trecho procurado em "Valor". Preencha também o "Operando" com qualquer palavra, porque o sistema exige.
- "Campo do contato": em "Operando" escreva name, email ou company, em inglês, e em "Valor" o texto exato. Campos personalizados não são aceitos aqui.
- "Horário do dia": em "Operando" o intervalo, como 09:00-18:00.
- "Presença de etiqueta": o campo pede o identificador interno da etiqueta, que o editor não lista; se precisar dessa condição, fale com o suporte.

## Passo Enviar webhook

O passo "Enviar webhook" manda uma requisição do tipo POST para um endereço do seu sistema. Preencha "URL", opcionalmente "Cabeçalhos" e "Template do corpo". O endereço precisa ser público, com http ou https; endereços internos ou de rede local são recusados. O sistema espera até 10 segundos e não segue redirecionamentos. Uma resposta de erro faz o passo falhar. Para receber os eventos do CRM em outro sistema sem montar automação, existe também o recurso de webhooks pela API.

## Ver registros da automação

Para saber o que uma automação fez, abra o menu dela e clique em "Ver registros". A tela "Registros de execução" mostra as últimas 100 execuções, com o contato, a data, as etapas e o resultado: "sucesso", "parcial" (parou numa espera ou pulou algo) ou "falhou". Cada etapa traz um detalhe, em geral em inglês. Se aparecer "Ainda sem execuções", o gatilho não aconteceu desde que ela foi ativada. O gatilho de janela de 24h mostra ainda "Resultados do reengajamento".

## Mensagens ao ativar uma automação incompleta

A recusa de ativação vem em inglês:

- "active automations need at least one step": adicione um passo.
- "message text is required": falta o texto da mensagem.
- "tag is required": escolha a etiqueta.
- "at least one keyword is required": informe palavras-chave.
- "audience tag is required": escolha a etiqueta em "Enviar para".
- "template name is required": escolha o template.
- "pipeline is required" ou "stage is required": escolha funil e etapa.
- "condition operand is required": preencha o "Operando".

Corrija o ponto indicado e ative de novo.

## Erros nos registros da automação

Motivos comuns de "falhou" em "Ver registros":

- "no conversation for contact": o contato nunca conversou; escolha um número em "Vale para o número".
- Recusa de template: template não aprovado, ou com variáveis.
- Mensagem de janela fechada: use a opção de template ou de pular.
- "channel_unavailable": o número escolhido foi desativado ou desconectado.
- "send_webhook: destination not allowed": endereço interno ou inválido.
- "webhook returned" seguido de um código: seu sistema respondeu erro.

Conecte o número em "Configurações" → "WhatsApp" e teste de novo.

## Ordem entre fluxo, automação e inteligência artificial

Quando chega uma mensagem, primeiro os fluxos tentam responder. Se um fluxo consome a mensagem, as automações de "Nova mensagem recebida", palavra-chave e resposta de botão não rodam; as de primeira mensagem e novo contato rodam mesmo assim. Depois vêm as automações. A resposta automática da inteligência artificial só age se nenhum fluxo consumiu, se a conversa não tem atendente e se não há automação ativa de "Nova mensagem recebida" ou de palavra-chave valendo para aquele número.

## A IA parou de responder depois que ativei uma automação

Sintoma: a resposta automática da inteligência artificial deixou de responder.

Causa: existe uma automação ativa com gatilho "Nova mensagem recebida" ou "Correspondência de palavra-chave" no número. Para evitar duas respostas, a IA fica quieta em todas as mensagens daquele número, mesmo nas que não casam com a palavra-chave.

Como resolver:

1. No menu "Automações", desative as automações desses dois gatilhos.
2. Ou restrinja cada uma a outro número em "Vale para o número".
3. Confira também se a conversa não está atribuída a um atendente.

## O que as automações não fazem

Automações do ZAP CRM BR não:

- usam o nome do contato dentro do texto livre, porque não há variável de nome;
- enviam imagem, áudio, vídeo ou documento;
- enviam e-mail ou SMS;
- disparam por etiqueta colocada à mão ou por atribuição de conversa;
- cancelam uma espera quando o cliente responde;
- movem negócios existentes no funil;
- têm botão de testar sem enviar.

Para testar, ative e mande mensagem de outro celular. Depois confira "Ver registros".
