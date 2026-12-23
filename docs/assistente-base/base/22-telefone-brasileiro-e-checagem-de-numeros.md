# Telefone brasileiro e verificação de números

## Como o telefone é guardado no sistema

O telefone de cada contato é guardado só com números, com o código do país na frente, sem sinal de mais, espaços, parênteses ou traços. Para um celular do Brasil fica 55 + DDD + número. Parênteses e traços que você vê na ficha são só enfeite de exibição; na lista de contatos o número pode aparecer só com os dígitos. Você pode digitar ou importar com máscara: o sistema limpa sozinho. Por causa disso, a busca funciona melhor digitando apenas números.

## Qual formato digitar no cadastro

No cadastro do contato, informe o DDD e o número, por exemplo 11 9XXXX-XXXX. Numa instalação brasileira o campo já vem com o Brasil selecionado e o 55 é acrescentado sozinho. Também aceita o número começando com 55. Um zero na frente do DDD (discagem de longa distância) é removido.

Para número de outro país, escolha a bandeira ou digite o código do país antes. Números de alguns países podem ser lidos como brasileiros e recusados, mesmo com o código.

## Nono dígito e telefone fixo

Celular brasileiro atual tem DDD e 9 dígitos, começando com 9. Se houver 9 dígitos depois do DDD e o primeiro não for 9, aparece "Um celular brasileiro precisa do 9 logo após o DDD.".

Números com 8 dígitos depois do DDD são aceitos: fixo (começa com 2 a 8) ou celular antigo (começa com 9). No segundo caso aparece um aviso para conferir, sem impedir o salvamento. Um fixo só recebe mensagens se estiver registrado no WhatsApp.

## DDD inválido

O sistema confere o DDD contra a lista de códigos de área do Brasil. Um DDD que não existe, como 20, 23, 25, 26, 29, 30, 36, 39, 40 ou 50, gera o erro "Esse DDD não existe no Brasil." no cadastro, e a linha é recusada na importação com o motivo "DDD inválido".

Confira se você digitou o número completo e na ordem certa: DDD primeiro, depois o número. Se o número for de outro país, inclua o código do país com o sinal de mais.

## Onde a conferência do telefone é mais rígida

A conferência muda conforme a origem do contato:

1. Cadastro e edição à mão: número com problema é bloqueado.
2. Importação de planilha: a linha com problema é pulada e aparece no resumo com o motivo.
3. Mensagem recebida pelo WhatsApp: o número é aceito como veio, para nenhuma conversa se perder.
4. API pública: o número é só limpo, sem conferir DDD.

Por isso um contato criado por mensagem ou integração pode ter um formato que o cadastro manual recusaria.

## O número do cliente aparece sem o nono dígito

Sintoma: um contato que chegou por mensagem aparece sem o 9 depois do DDD.

Causa: o WhatsApp informa alguns números antigos sem o nono dígito. O sistema grava o número como recebeu.

Como resolver: normalmente não é preciso fazer nada, pois as respostas continuam na mesma conversa. Se as mensagens falharem, edite o contato na ficha, coloque o 9 logo após o DDD e salve. Se já houver outro contato com o número corrigido, a tela recusa; use o que já existe.

## A mensagem caiu no contato errado

Sintoma: uma mensagem recebida aparece na conversa de outra pessoa, ou um contato novo não foi criado.

Causa provável: o sistema reconhece o contato pelos últimos 8 dígitos do telefone para tolerar variações de formato. Dois números de DDDs diferentes com o mesmo final podem ser confundidos.

Como resolver: busque na lista de contatos os 8 dígitos finais e confira quais contatos existem com esse final. Se confirmar a confusão, fale com o suporte, informando os dois contatos e o horário da mensagem.

## Número errado: sintomas e como conferir

Sinais de telefone errado: mensagem com falha, disparo marcado como falhou, template que volta com aviso de que o número não é WhatsApp, ou ninguém responde. Passos:

1. Abra o contato e confira o país, o DDD e o nono dígito.
2. Compare com o número que a pessoa usa no WhatsApp.
3. Corrija pelo botão "Editar".
4. Se o contato estiver como "Número morto", clique em "Marcar como válido de novo".

Falha também pode vir de outros motivos, como janela de 24 horas fechada ou problema na conta da Meta: confira a mensagem de erro exibida.

## O que é o selo "Número morto"

Na ficha do contato, "Número de WhatsApp" com "Número morto" quer dizer que o sistema considera que o número não recebe WhatsApp. Pode ser por: "2 falhas de entrega seguidas", "A Meta informou que este número não é WhatsApp", "checado via a instância WhatsApp QR" ou "definido pela equipe". O contato fica fora dos próximos disparos por padrão, mas não é apagado. Se achar que foi engano, clique em "Marcar como válido de novo". Falhas podem ter outras causas, então confira o número antes.

## Como verificar se o número tem WhatsApp

A verificação pergunta ao WhatsApp se o número existe, sem enviar mensagem, usando uma instância WhatsApp QRCode. Passos para ligar:

1. Vá em "Configurações" → "WhatsApp QRCode".
2. Na instância conectada, ligue "Verificar números" (Admin ou Proprietário).
3. Na importação de contatos, marque "Verificar estes números no WhatsApp", ou use a opção ao montar um disparo.

Não existe botão para verificar um único contato nem a lista inteira já cadastrada pela tela de Contatos.

## Quanto tempo demora a verificação de números

A verificação de números é feita aos poucos, em segundo plano, para reduzir o risco de o WhatsApp bloquear o número. Há limites por hora e por dia por instância, e um número novo começa com ritmo menor. A tela mostra quantos números entraram na fila e uma estimativa de horas. Se a instância cair, a fila espera ela voltar. Os limites em vigor aparecem no cartão da instância, em "Configurações" → "WhatsApp QRCode". Verificar em massa não é livre de risco; num número novo, verifique pouco.

## Resultado da verificação na ficha do contato

Depois de verificado, a ficha do contato mostra "Verificado em" com a data e a instância usada. Se o número não existir no WhatsApp, o contato vira "Número morto" com o motivo "checado via a instância WhatsApp QR". Se o WhatsApp disser que o número existe, mas ele já estava marcado como inválido, a ficha avisa que há conflito; nesse caso, confira o número e use "Marcar como válido de novo" se for o caso.

## Importar a agenda de um celular (Importados do telefone)

Uma instância WhatsApp QRCode pode trazer a agenda do celular para revisão:

1. Em "Configurações" → "WhatsApp QRCode", ligue "Importar contatos deste telefone" na instância.
2. Aguarde. A captação roda aos poucos e, por padrão, de madrugada.
3. Em "Contatos", abra a aba "Importados do telefone".
4. Marque quem quer e clique em "Adicionar como contato" ou "Ignorar".

Nada vira contato sem sua aprovação. Só Admin e Proprietário adicionam ou ignoram.

## Regras da aba Importados do telefone

As pessoas da aba "Importados do telefone" estão na agenda do aparelho e podem nunca ter falado com sua empresa. Promover uma delas cria o contato com consentimento "Não declarado", o que não autoriza marketing.

Há um teto de contatos captados por instância; ao atingi-lo, o cartão mostra "Teto atingido". Se o limite de contatos do plano acabar, a tela informa quantos foram adicionados e quantos ficaram de fora. A aba vazia mostra "Nenhum contato esperando revisão": confira se a captação está ligada e a instância conectada.

## Posso usar número de outro país?

Contatos de outros países são aceitos quando o número completo, com o código do país, tem 12 dígitos ou mais (por exemplo, muitos de Portugal e da Argentina). Informe o código do país com o sinal de mais ou escolha a bandeira no campo de telefone. A regra do DDD e do nono dígito vale só para números do Brasil.

Limitação atual: números que, com o código do país, somam 10 ou 11 dígitos (como os dos Estados Unidos, Canadá, Espanha e Uruguai) são lidos como brasileiros.

## Número dos Estados Unidos ou de outro país é recusado

Sintoma: ao salvar um número estrangeiro aparece erro de nono dígito ou de DDD, ou o número é gravado com 55 na frente.

Causa: números com 10 ou 11 dígitos no total, como os dos Estados Unidos, Canadá, Espanha e Uruguai, são tratados pelo cadastro e pela importação como brasileiros.

Como resolver:
1. Peça para a pessoa enviar uma mensagem ao seu número: o contato é criado sozinho, com o número certo.
2. Saiba que a janela "Editar contato" confere o telefone de novo e pode recusar salvar esse contato, mesmo que você mude só o nome; etiquetas continuam podendo ser aplicadas na ficha.
3. Confira se nenhum número foi salvo com 55 por engano. Se precisar, fale com o suporte.
