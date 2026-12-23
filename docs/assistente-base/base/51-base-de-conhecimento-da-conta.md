# Base de conhecimento do agente de IA da conta

## O que é a base de conhecimento da sua conta

A "Base de conhecimento" é o conjunto de documentos da sua empresa que o agente de IA consulta antes de responder: perguntas frequentes, políticas, preços, detalhes de produtos. A cada resposta o sistema procura os trechos mais parecidos com o que o cliente escreveu e entrega ao modelo, que responde com base neles em vez de passar para um humano. A base vale para os rascunhos, a resposta automática e o Playground. Ela é só da sua conta e não tem relação com os guias usados pelo Assistente do ZAP CRM BR.

## Onde fica a base de conhecimento e quem pode mexer

A base de conhecimento fica no menu "Agentes de IA" → aba "Configuração", no quadro "Base de conhecimento", abaixo de "Comportamento". Só Proprietário e Admin adicionam, editam, excluem, ligam, desligam ou reindexam documentos e usam o "Testar recuperação". O Atendente enxerga a lista, sem alterar. É preciso o plano incluir IA. Não existe público ou restrição por documento: todo documento ligado vale para todos os clientes e todos os números da conta, então não coloque nada interno.

## Tipos de documento aceitos

Em "Adicionar fonte" há quatro tipos:

- "Texto": você cola o conteúdo e dá um título.
- "Arquivo": envia um arquivo PDF, DOCX, TXT, MD ou CSV.
- "Página da web": importa o texto de uma única página pelo endereço dela.
- "Perguntas e respostas": você cadastra pares, um por um, com o botão "Adicionar outro par".

Para texto e perguntas e respostas o título é obrigatório. Para arquivo e página o "Título (opcional)" pode ficar em branco: é usado o nome do arquivo ou o título da página.

## Como adicionar um texto à base de conhecimento

1. Menu "Agentes de IA" → aba "Configuração" → "Base de conhecimento".
2. Clique em "Adicionar fonte" e escolha "Texto".
3. Preencha "Título" e "Conteúdo".
4. Se quiser, preencha "Etiquetas (opcional)".
5. Clique em "Salvar".

Aparece "Fonte adicionada. Ela está sendo indexada em segundo plano." O documento entra na lista como "Na fila", passa por "Indexando…" e fica "Pronto". Só depois de "Pronto" o agente consegue usar o conteúdo.

## Como enviar um arquivo para a base de conhecimento

1. Em "Adicionar fonte", escolha "Arquivo".
2. Selecione o arquivo no campo "Arquivo".
3. Preencha o título, se quiser outro nome.
4. Clique em "Enviar arquivo".

São aceitos PDF, DOCX, TXT, MD e CSV, com até 10 MB. Só o texto extraído é guardado: o arquivo original não fica salvo e não dá para baixá-lo depois. Imagens e fotos dentro do arquivo são ignoradas. Planilha do Excel não é aceita: salve como CSV antes de enviar.

## Limites de tamanho dos documentos

Os limites da base de conhecimento são:

- arquivo: até 10 MB;
- texto de um documento, de qualquer tipo: até 500 mil caracteres;
- PDF: até 500 páginas;
- página da web: até 2 MB, com resposta em até 10 segundos;
- título: até 200 caracteres;
- etiquetas: até 20 por documento, separadas por vírgula, cada uma com até 40 caracteres;
- perguntas e respostas: até 200 pares por documento, pergunta com até 500 e resposta com até 3.500 caracteres.

A quantidade de documentos pode ser limitada pelo plano.

## Como importar uma página da web

1. Em "Adicionar fonte", escolha "Página da web".
2. Cole o "Endereço da página", começando com http ou https.
3. Clique em "Importar página".

Só a página informada é lida, não o site inteiro: menus e scripts são removidos. O texto é importado uma vez e não se atualiza sozinho; se a página mudar, importe de novo e exclua o documento antigo. Precisa ser uma página pública. Conteúdo que só aparece depois de cliques ou que exige login pode não ser importado; nesse caso, copie o texto e use "Texto".

## Como cadastrar perguntas e respostas

Em "Adicionar fonte", escolha "Perguntas e respostas", dê um título, preencha "Pergunta" e "Resposta" e use "Adicionar outro par" para incluir mais. Clique em "Salvar". Cada par é guardado inteiro, sem ser partido, e isso costuma dar respostas mais precisas. Escreva a pergunta do jeito que o cliente pergunta. Todo par precisa ter pergunta e resposta preenchidas. Se algo estiver errado, aparece "Confira os pares: toda pergunta e toda resposta são obrigatórias, com no máximo 200 pares."

## O que significam os status dos documentos

Cada documento da base de conhecimento mostra um selo:

- "Na fila": aguardando ser processado.
- "Indexando…": o texto está sendo dividido em trechos.
- "Pronto": pode ser usado pelo agente; a lista mostra quantos trechos e caracteres ele tem.
- "Erro": a indexação falhou e o agente não usa o documento. A linha explica o motivo.
- "Desligado": o documento está guardado, mas o agente não usa.

Só documento "Pronto" e ligado entra nas respostas. A lista se atualiza sozinha enquanto há documento sendo processado.

## Como ligar, editar, reindexar ou excluir um documento

Cada documento tem, à direita:

- a chave "Usado pelo assistente": desligar tira o documento das respostas na hora, sem apagar;
- "Reindexar este documento": refaz a indexação;
- "Editar": altera título, conteúdo, pares ou etiquetas; mudança de conteúdo é indexada de novo;
- "Excluir": apaga na hora, sem pedir confirmação.

"Reindexar tudo" refaz todos, útil depois de adicionar uma chave de embeddings. Enquanto está na fila ou indexando, o documento fica fora das respostas.

## Erros ao adicionar um documento

As mensagens mais comuns ao adicionar um documento na base de conhecimento:

- "Este tipo de arquivo não é aceito. Use PDF, DOCX, TXT, MD ou CSV."
- "O arquivo tem mais de 10 MB.": divida o arquivo.
- "Este PDF tem senha. Remova a senha e tente de novo."
- "Nenhum texto legível foi encontrado. PDFs digitalizados (só imagem) não são aceitos.": o sistema não lê imagem; digite ou cole o texto.
- "O texto tem mais de 500.000 caracteres.": divida em documentos menores.
- "Não foi possível ler o arquivo.": arquivo corrompido ou com extensão trocada.
- "O arquivo é complexo demais para ser processado. Exporte uma versão mais simples e tente de novo."

## Erros ao importar uma página da web

As mensagens mais comuns do botão "Importar página":

- "Este endereço não é válido. Use uma URL http ou https."
- "Este endereço não é permitido (servidor interno, privado ou que não resolve).": use uma página pública.
- "Não foi possível acessar a página." ou "A página respondeu com erro.": confira se ela abre em uma janela anônima.
- "A página demorou mais de 10 segundos para responder."
- "Só páginas HTML e de texto simples podem ser importadas.": para PDF, baixe e use "Arquivo".
- "A página tem mais de 2 MB." ou "A página redireciona vezes demais.": copie o texto e use "Texto".

## Documento duplicado ou limite de documentos atingido

Se você tentar adicionar um conteúdo igual a um que já existe, a base de conhecimento recusa e avisa que já existe um documento idêntico, informando o título dele. Edite o existente em vez de criar outro. Se o plano tiver limite de documentos, aparece a mensagem "O limite do seu plano, de N documentos na base de conhecimento, foi atingido", em que N é o limite. Como resolver: exclua documentos que não usa, junte assuntos parecidos ou veja o menu "Plano e uso". Documento desligado continua contando no limite.

## Documento com erro ou parado na fila

Sintoma: o documento fica "Erro" ou demora em "Na fila". Causas comuns: falha na chave de embeddings (saldo, chave errada) ou interrupção do processamento. Como resolver:

1. Leia o motivo na linha do documento.
2. Se falar em indexação semântica, confira a "Chave de embeddings" e o saldo no provedor.
3. Clique em "Reindexar este documento".
4. Se ficar mais de 15 minutos na fila, reindexe; persistindo, fale com o suporte.

Documento com selo "Erro" não é consultado, mesmo que a mensagem diga que a busca por palavras continua.

## Como funciona a busca na base de conhecimento

A busca da base de conhecimento usa a pergunta do cliente, juntando as últimas 3 mensagens dele, e leva ao agente até 5 trechos. Sem chave de embeddings, a busca é por palavras: o trecho precisa ter palavras em comum com a pergunta. Com embeddings, também acha trechos de sentido parecido, mesmo com palavras diferentes. Trecho pouco parecido fica de fora, então uma pergunta sem resposta na base não traz nada e o agente tende a passar para um atendente. O quadro da base informa qual tipo de busca está ativo.

## Como testar o que o agente vai encontrar

Abaixo da base de conhecimento, o quadro "Testar recuperação" mostra quais trechos o agente receberia:

1. Digite em "Pergunta do cliente" algo como o cliente escreveria.
2. Clique em "Buscar".
3. Veja os trechos, em ordem, com o documento de origem e o selo "Sentido", "Palavras" ou "Sentido + palavras".

O teste não chama o modelo de IA; com embeddings, gasta um pouco da sua chave. O "Limite de distância (opcional)" vale só para o teste. Se aparecer "Nada encontrado.", acrescente à base um texto com as palavras usadas pelo cliente.

## Boas práticas para a base de conhecimento

- Um assunto por documento ou por seção, com título claro.
- Em textos longos, separe os assuntos com subtítulos no estilo Markdown, começando a linha com o sinal de cerquilha.
- Escreva frases completas, que façam sentido sozinhas: "O prazo de troca é de 7 dias", e não apenas "7 dias".
- Use as palavras que os clientes usam.
- Para dúvidas repetidas, prefira "Perguntas e respostas".
- Apague ou desligue informação vencida, como promoção antiga.
- Não coloque senhas, dados de clientes nem regras internas que não podem ser ditas.
- Teste com "Testar recuperação" e no "Playground".

## O agente responde errado ou ignora a base

Sintoma: o agente de IA passa para o atendente ou responde sem usar o que está na base. Como resolver:

1. Confira se o documento está "Pronto" e com "Usado pelo assistente" ligado.
2. Use "Testar recuperação" com a mensagem real do cliente.
3. Se não vier o trecho, reescreva com as palavras do cliente ou adicione uma chave de embeddings e use "Reindexar tudo".
4. Se vier o trecho certo e a resposta continuar ruim, ajuste o "Contexto do negócio e instruções".
5. Procure documentos antigos que se contradizem.

No Playground, "Fontes:" mostra o que foi usado.
