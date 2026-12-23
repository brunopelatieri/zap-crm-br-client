# Fluxos: construtor visual de conversas com botões

## O que são os fluxos e onde ficam

Fluxos são conversas automáticas guiadas, com botões e listas, para menus, perguntas frequentes e triagem antes de um atendente assumir (o famoso robô ou chatbot de menu). Ficam no menu "Fluxos", marcado como "Beta". O fluxo só reage quando o cliente escreve: ele envia mensagens, espera a resposta e segue o caminho escolhido. Não usa inteligência artificial para entender texto livre. Proprietário, Admin e Atendente criam e editam; Visualizador só consulta. O recurso pode depender do plano; veja "Plano e uso".

## Diferença entre fluxo e automação

Fluxo e automação fazem coisas diferentes no ZAP CRM BR:

- Fluxo: conversa em várias idas e voltas, espera a resposta do cliente, tem botões, listas, coleta de dados e transferência para atendente. Começa por palavra-chave ou primeira mensagem.
- Automação: executa uma sequência quando um evento acontece, como etiquetar, criar negócio, avisar outro sistema, mandar mensagem por horário ou antes de a janela fechar.

Para menu de atendimento, use fluxo. Se os dois reagirem à mesma mensagem, o fluxo tem prioridade.

## Como criar um fluxo

Para criar um fluxo:

1. Abra o menu "Fluxos" e clique em "Novo fluxo".
2. Na janela "Criar um novo fluxo", escolha um template ou digite um nome e clique em "Criar fluxo em branco".
3. No editor, defina o gatilho em "Quando…".
4. Adicione os nós com "Adicionar nó" e ligue um ao outro.
5. Escolha o nó de entrada com "Definir como entrada".
6. Clique em "Save" para gravar e em "Activate" para ligar.

Há duas visões: "Diagrama" e "Lista".

## Botões do editor de fluxo que aparecem em inglês

No alto do editor de fluxo os botões aparecem em inglês:

- "Save": salvar.
- "Activate": ativar o fluxo.
- "Pause": pausar, voltando para rascunho.
- "Delete": excluir.
- "Runs": ver as execuções.
- "Edited": há alterações não salvas.
- "Flow name": campo do nome.

Os selos "Draft", "Active" e "Archived" significam rascunho, ativo e arquivado. Na lista de fluxos os textos estão em português.

## Templates prontos de fluxo

Ao criar um fluxo, há três modelos:

- "Menu de boas-vindas": cumprimenta e direciona conforme o cliente é novo ou antigo.
- "Bot de FAQ": o cliente escolhe um tópico em uma lista e recebe a resposta.
- "Captura de lead": pergunta nome, e-mail e empresa e transfere para vendas.

Atenção: os textos, botões e palavras-chave dentro dos modelos vêm em inglês, com preços e horários de exemplo. Traduza tudo e revise cada nó antes de ativar.

## Gatilhos do fluxo: palavra-chave e primeira mensagem

No editor de fluxo, em "Quando…", as opções são:

- "Uma mensagem contém uma palavra-chave": informe as palavras em "Palavras-chave (separadas por vírgula)". Basta o texto conter a palavra, sem diferenciar maiúsculas, mas acentos contam. Palavra curta como oi também casa com depois.
- "Primeira mensagem recebida do cliente": dispara na primeira mensagem do contato.

Só mensagem de texto inicia um fluxo. Se um fluxo de um número específico e um geral casam a mesma palavra, o específico vence.

## Gatilho Somente manual não inicia sozinho

O fluxo com gatilho "Somente manual (sem gatilho automático)" não começa quando o cliente escreve, e hoje não existe no painel um botão para iniciar um fluxo numa conversa. Na prática, um fluxo manual fica parado. Para ele funcionar, mude o gatilho para "Uma mensagem contém uma palavra-chave" ou "Primeira mensagem recebida do cliente", salve e ative. Na lista, o cartão mostra "Gatilho manual" para esses casos.

## Escolher o número em que o fluxo vale

No editor de fluxo, o campo "Vale para o número" define em quais conversas o fluxo reage: "Todos os números" ou um número específico. O fluxo sempre responde pelo mesmo número da conversa. Se o número escolhido for desconectado, ou removido tendo histórico de conversas, o fluxo pode continuar como ativo, mas não responde: troque o número em "Vale para o número" e ative de novo. Se o número for apagado de vez, o fluxo volta para rascunho. Em número por QRCode, botões e listas viram um menu numerado em texto, e o cliente responde com o número ou o nome da opção.

## Nós de mensagem do fluxo

Os nós de mensagem do fluxo são:

- "Início": ponto de entrada, aponta para o próximo nó.
- "Enviar mensagem": texto simples; segue direto.
- "Enviar botões": texto com 1 a 3 botões de até 20 caracteres, cada um leva a um nó; o fluxo espera o toque.
- "Enviar lista": até 10 linhas no total, em seções, com título de até 24 caracteres; o botão que abre a lista tem até 20; espera a escolha.
- "Enviar mídia": imagem, vídeo ou documento.

O rodapé aceita até 60 caracteres.

## Enviar imagem, vídeo ou PDF no fluxo

No nó "Enviar mídia" do fluxo, escolha o "Tipo de mídia" e clique em "Clique para enviar (máx. 16 MB)". São aceitos:

- Imagem: PNG, JPEG ou WebP.
- Vídeo: MP4 ou 3GP.
- Documento: PDF, Word, Excel, PowerPoint ou texto.

Há campo de legenda e, para documento, o nome do arquivo mostrado ao cliente. Os limites do próprio WhatsApp para cada tipo podem ser menores que 16 MB; imagens grandes podem ser recusadas. O nó não envia áudio.

## Nó Coletar resposta: guardar o que o cliente digita

O nó "Coletar resposta" do fluxo faz uma pergunta, espera o texto do cliente e guarda a resposta numa variável. Em "Chave da variável" use um nome curto com letras, números e sublinhado, como nome ou email. Abaixo do campo, a tela mostra como usar a variável em mensagens e perguntas seguintes. A resposta aparece no registro da execução, em "Variáveis capturadas". Ela não é gravada sozinha no cadastro do contato e o sistema não valida se é um e-mail ou um documento válido.

## Nó Se / senão: condições no fluxo

O nó "Se / senão" do fluxo separa o caminho em dois. Escolha o que verificar:

- "Variável capturada": resposta guardada por um "Coletar resposta".
- "Contato tem etiqueta": escolha a etiqueta.
- "Campo do contato": nome, e-mail, telefone ou empresa.

O "Operador" pode ser "está presente", "está ausente", "é igual a" ou "contém". As comparações diferenciam maiúsculas e minúsculas: Sim é diferente de sim. Ligue os dois lados em "Se verdadeiro → avançar para" e "Se falso → avançar para".

## Nós de etiqueta, transferência e fim

Outros nós do fluxo:

- "Etiquetar contato": "Adicionar etiqueta" ou "Remover etiqueta" e segue para o próximo.
- "Transferir para atendente": encerra o fluxo e coloca a conversa como pendente para a equipe. A "Nota interna" fica no registro da execução.
- "Fim": encerra como concluído.

Depois da transferência o fluxo não responde mais àquela conversa até o cliente disparar um fluxo de novo. Não existe nó de esperar um tempo, de webhook, de criar negócio nem de inteligência artificial.

## Ativar um fluxo e corrigir os erros

Para ativar um fluxo, clique em "Activate". O botão fica apagado enquanto houver erro, e o painel lista os problemas, com o atalho "Ir para o nó". Quando aparece "Nenhum problema. Pronto para ativar.", pode ativar; a confirmação é "Fluxo ativado.". Rascunho pode ser salvo incompleto. Exigências: nome, gatilho completo, nó de entrada, textos preenchidos, botões e linhas com título e próximo nó. Nós sem ligação com a entrada geram só aviso.

## Mensagens de erro do fluxo em inglês

As mensagens do painel de validação do fluxo vêm em inglês. As mais comuns:

- "Pick an entry node before activating.": defina o nó de entrada.
- "A flow needs at least one node before activation.": adicione nós.
- "Keyword triggers need at least one keyword.": informe palavras-chave.
- "Start node must point to a next node.": ligue o início a outro nó.
- "Send-message node needs a text body.": falta o texto.
- "Send-media node needs a file (upload one before activating).": envie o arquivo.
- Avisos com unreachable indicam um nó sem caminho até ele.

## Quando o cliente não responde com uma das opções

Num fluxo parado em botões ou lista, se o cliente digitar outra coisa, o sistema reenvia o menu até 2 vezes. Depois disso, o fluxo se encerra e a conversa fica como pendente para um atendente. Essas regras são o padrão e não há tela para alterá-las. Enquanto o fluxo está ativo, as mensagens do cliente são tratadas por ele, mesmo que contenham palavra-chave de outro fluxo ou de automação.

## Cliente parou no meio do fluxo

Se o cliente abandona o fluxo, a execução expira depois de 24 horas sem avanço e passa a "Expirou". Só há uma execução ativa por conversa, então antes disso um novo gatilho não reinicia o menu: a próxima mensagem é tratada como resposta ao passo atual. Se um atendente enviar uma mensagem na conversa, o fluxo para e fica como "Pausada pelo atendente". Não há botão para retomar do ponto onde parou; o cliente dispara o fluxo de novo com a palavra-chave.

## Ver as execuções do fluxo

No editor do fluxo, o botão "Runs" abre a tela "Execuções", com as 50 mais recentes. Expanda uma linha para ver as etapas e as "Variáveis capturadas". Os status são:

- "Ativa": em andamento.
- "Concluída": chegou ao fim.
- "Transferida": passou para atendente.
- "Expirou": o cliente não respondeu a tempo.
- "Pausada pelo atendente": alguém da equipe respondeu.
- "Falhou": erro de envio ou de configuração.

Para testar, dispare o fluxo a partir de outro celular.

## Fluxo ativo mas não responde

Sintoma: o cliente escreve e o fluxo não começa.

Causa e solução:

1. O fluxo está em rascunho: ative com "Activate".
2. Gatilho manual: troque por palavra-chave.
3. A mensagem não contém a palavra, inclusive acentos.
4. "Vale para o número" aponta outro número.
5. Há uma execução "Ativa" na conversa: veja em "Runs".
6. A mensagem foi um áudio, uma foto sem legenda ou um toque em botão antigo: só texto inicia.
7. O número está desconectado: confira em "Configurações" → "WhatsApp".

## Excluir, pausar e editar um fluxo

Para parar um fluxo, use "Pause" no editor; ele volta para rascunho e deixa de iniciar conversas novas. Para apagar, clique em "Excluir" na lista ou em "Delete" no editor e confirme: execuções ativas são encerradas na hora e não dá para desfazer. Se aparecer "Este fluxo foi alterado em outro lugar (outra aba ou a API). Recarregue a página e tente de novo.", recarregue antes de continuar. Não existe botão para duplicar um fluxo.
