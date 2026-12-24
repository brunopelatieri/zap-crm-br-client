# Importar e exportar contatos

## De onde dá para importar contatos

Em "Contatos", o botão "Importar" abre a janela "Importar contatos" com duas fontes: "Google Planilhas" (marcada como "Recomendado", para colar o link de uma planilha) e "Arquivo CSV ou Excel" (para enviar um arquivo do computador). Atendente, Admin e Proprietário podem importar; Visualizador não. Não há importação direta de agenda de celular por essa janela, nem de arquivo de contato do tipo vCard, PDF ou Word. A agenda de um celular ligado por QRCode entra pela aba "Importados do telefone".

Também perguntam: como subir minha lista de clientes.

## Quais colunas a planilha precisa ter

A primeira linha da planilha precisa ser o cabeçalho. Só a coluna de telefone é obrigatória. Os nomes aceitos, em maiúsculas ou minúsculas, são:

1. Telefone: telefone, celular, whatsapp, numero (sem acento) ou phone.
2. Nome: nome, cliente ou name.
3. E-mail: email ou e-mail.
4. Empresa: empresa ou company.
5. Etiquetas: etiquetas ou tags.

O cabeçalho precisa ser exatamente uma dessas palavras: "Telefone celular" ou "Número" não são reconhecidos. Outras colunas não são importadas. Depois de ler a planilha, o quadro "Colunas da planilha" mostra o que será importado e o que ficará de fora, e avisa quando não há coluna de nome: confira antes de clicar em importar.

## Como preparar o telefone na planilha

Escreva o telefone com DDD, no padrão 11 9XXXX-XXXX. Espaços, parênteses, traços e o sinal de mais são ignorados. Numa instalação brasileira, o DDI 55 é acrescentado sozinho; para número de outro país, escreva o código do país antes.

No Excel, formate a coluna como texto antes de digitar, para o número não virar notação científica (algo como 5,5E+12) nem perder dígitos. Uma célula com dois números juntos é recusada. Na janela de importação, o botão "Baixar modelo" entrega uma planilha de exemplo: apague as linhas de exemplo antes de enviar.

## Como importar um arquivo CSV ou Excel

1. Em "Contatos", clique em "Importar".
2. Escolha "Arquivo CSV ou Excel".
3. Clique em "Escolher arquivo" ou arraste o arquivo. Aceita CSV ou Excel, até 10 MB e até 10 mil linhas.
4. Se o Excel tiver várias abas, escolha em "Aba".
5. Confira a pré-visualização das primeiras 5 linhas e o resumo de lidas, válidas, duplicadas e inválidas.
6. Clique no botão "Importar" com o número de contatos.
7. Espere "Importação concluída".

CSV separado por ponto e vírgula, padrão do Excel em português, também funciona.

## Como importar do Google Planilhas

1. Na planilha do Google, compartilhe como "Qualquer pessoa com o link pode ver".
2. Copie o endereço da planilha, com a aba que você quer aberta.
3. Em "Contatos", clique em "Importar" e escolha "Google Planilhas".
4. Cole o link no campo e clique em "Importar".
5. Confira a pré-visualização e o resumo.
6. Clique no botão com o número de contatos para gravar.

É lida a aba indicada no link. A leitura é feita na hora: mudanças feitas depois na planilha não sincronizam sozinhas. Depois de importar, você pode voltar a planilha para privada.

## Erros ao ler o link do Google Planilhas

- "Isso não parece um link do Google Planilhas.": cole o endereço completo da planilha, não o de uma pasta ou de outro arquivo.
- "Esta planilha não está pública. Compartilhe como \"Qualquer pessoa com o link pode ver\" e tente de novo.": ajuste o compartilhamento no Google.
- "Planilha não encontrada. Confira o link.": o link está errado ou a planilha foi apagada.
- "Esta planilha é grande demais para importar.": passa de 10 MB; divida.
- "O Google demorou demais para responder. Tente de novo.": tente outra vez.
- "Não foi possível ler a planilha. Tente de novo.": tente de novo ou baixe como CSV e envie o arquivo.

## Erros ao ler o arquivo de importação

- "Nenhuma coluna de telefone encontrada": renomeie o cabeçalho para telefone na primeira linha.
- "Este arquivo é grande demais. O limite é 10 MB.": divida o arquivo ou apague colunas.
- "Este arquivo tem mais de 10000 linhas. Divida em arquivos menores.": importe em partes.
- "Este arquivo não tem linhas de dados.": há só o cabeçalho ou a planilha está vazia.
- "Formato não suportado": use CSV ou Excel moderno; o formato antigo do Excel (XLS) precisa ser salvo de novo.
- "Não foi possível ler este arquivo. Confira se é um CSV ou Excel válido.": abra, salve novamente e envie.

## Acentos errados depois de importar

Sintoma: nomes aparecem com letras estranhas no lugar dos acentos, como no nome João.

Causa: o arquivo CSV foi salvo pelo Excel em uma codificação antiga; a importação espera UTF-8.

Como resolver:
1. No Excel, use "Salvar como" e escolha o tipo CSV UTF-8, ou envie direto o arquivo Excel.
2. Apague os contatos importados com erro, ou corrija o nome de cada um. Reimportar não troca um nome já preenchido.

## Por que algumas linhas não foram importadas

Depois de ler a planilha, o resumo lista as linhas recusadas, com o número da linha e o motivo: "sem telefone", "comprimento inválido", "DDD inválido", "falta o 9º dígito", "número inválido", "sem código do país" ou "duplicada" (o mesmo telefone aparece duas vezes no arquivo; vale a primeira). O botão "Ver todas as" mostra a lista completa. As linhas válidas são importadas normalmente. Para corrigir, ajuste só as linhas recusadas na planilha e importe de novo: quem já entrou é ignorado.

## O que acontece com contato que já existe

Na importação, telefone que já está na conta não é criado de novo. A única atualização é o nome: se o contato está sem nome e a planilha traz um, ele é preenchido e aparece no resultado como contato sem nome que recebeu o nome. Contato cujo nome é só o próprio número de telefone (comum em quem chegou por mensagem ou integração sem nome) também conta como sem nome. Os demais são contados em "ignorado(s)". Nome já preenchido, e-mail, empresa e etiquetas continuam como estavam. Não há opção de sobrescrever. Para mudar dados de contatos existentes, edite um a um, ou exclua e importe de novo (excluir apaga também as conversas, então pense bem). A comparação é pelo número completo, só com dígitos: variações com e sem o nono dígito contam como números diferentes.

## Etiquetas na importação

Na coluna de etiquetas, separe várias com ponto e vírgula, por exemplo vip;lead. Para usar vírgula num CSV, coloque a célula entre aspas. No Excel e no Google, basta escrever na célula.

Se quem importa é Admin ou Proprietário, etiqueta nova é criada automaticamente. Se é Atendente, etiquetas que não existem são ignoradas e aparece o aviso "Etiquetas desconhecidas ignoradas"; peça a um Admin para criá-las antes. As etiquetas só são aplicadas aos contatos novos criados por essa importação.

## Importação e o limite de contatos do plano

Se o arquivo passa do espaço que resta no plano, aparece uma pergunta: "Seu plano tem espaço para mais" alguns contatos, "mas este arquivo tem" o total; confirmar importa só os primeiros que cabem. Sem nenhuma vaga, aparece "Limite de contatos atingido" e nada é importado. Se o limite acabar no meio, a mensagem é "Importação interrompida". Quem entrou fica gravado. Para continuar, mude de plano ou libere vagas e importe de novo o mesmo arquivo: os já criados são ignorados.

## Contatos importados podem receber disparo?

Contato importado entra com consentimento "Não declarado" e sem conversa. Ele pode entrar como público de um disparo. Pelo número oficial da Meta, o disparo usa template aprovado. Antes de enviar marketing, garanta que a pessoa autorizou receber: mandar para quem não pediu gera bloqueios e pode derrubar a qualidade do número. A importação não marca ninguém como "Aceitou receber"; faça isso na ficha quando houver autorização. Importar não envia nenhuma mensagem.

## Como verificar os números importados no WhatsApp

Na janela de importação existe a opção "Verificar estes números no WhatsApp". Ela pergunta ao WhatsApp se cada número existe, sem enviar mensagem. Para ficar disponível, a conta precisa de uma instância WhatsApp QRCode conectada com a verificação ligada. Só funciona para Admin e Proprietário: se um Atendente marcar a opção, os contatos são importados, mas a verificação não entra na fila. A verificação é feita aos poucos, em segundo plano, e pode levar horas; a tela mostra uma estimativa.

## Como exportar contatos

Só Admin e Proprietário exportam.

1. Em "Contatos", aplique busca ou filtros, se quiser, ou marque contatos.
2. Clique em "Exportar" (ou "Exportar selecionados").
3. Escolha o "Formato": Excel ou CSV.
4. Em "O que exportar", escolha todos do filtro atual ou só os selecionados.
5. Marque os campos.
6. Clique em "Exportar". O arquivo é baixado, com nome que começa em contatos e a data.

O limite é de 50 mil contatos por arquivo; acima disso, filtre a lista. Cada exportação fica registrada na conta.

## Quais campos dá para exportar

Vêm marcados "Nome", "Telefone", "E-mail" e "Etiquetas". O telefone sempre entra. Também podem ser marcados: "Empresa", "Data de criação", "Canais", "Campos personalizados" (escolhendo quais), "Notas", "Telefone (E.164)", "Situação do WhatsApp", "Consentimento de marketing" e "Última interação" (com a situação da janela de 24 horas). Etiquetas e canais saem em colunas numeradas, uma por item. Mensagens das conversas não entram na exportação de contatos.

## Posso reimportar o arquivo exportado?

O arquivo CSV exportado pode ser importado de novo: telefone, nome, e-mail e empresa são reconhecidos. As etiquetas não: elas saem em colunas chamadas etiqueta_1, etiqueta_2 e assim por diante, que a importação não reconhece. Para levar etiquetas, junte os valores numa única coluna chamada etiquetas, separados por ponto e vírgula. Campos personalizados, notas e consentimento também não são importados. Quem já existe na conta é ignorado.

## Problemas ao exportar

- Botão "Exportar" desativado: seu papel é Atendente ou Visualizador; peça a um Admin ou Proprietário.
- "Nenhum contato para exportar": o filtro atual está vazio; limpe a busca e os filtros.
- "Contatos demais para exportar de uma vez": filtre por etiqueta ou canal e exporte em partes.
- "Falha ao exportar": tente de novo; se continuar, fale com o suporte informando quantos contatos e quais campos marcou.

Se o arquivo não aparecer, confira a pasta de downloads e se o navegador bloqueou o download.
