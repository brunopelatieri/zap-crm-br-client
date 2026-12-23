# Agendamentos que não disparam: como diagnosticar

## Agendado não disparou: por onde começar

Quando algo marcado para depois não acontece, identifique primeiro o que foi agendado:

- Disparo agendado: menu "Disparos".
- Automação com "Baseado em horário": menu "Automações".
- Passo "Aguardar" de uma automação.
- Automação "Janela de 24h fechando".

Depois confira três coisas: a data e o fuso, o horário permitido (dias úteis, das 9h às 20h, para disparos e automações por horário) e se o número do WhatsApp está conectado. Pequenos atrasos de alguns minutos são normais, porque o sistema verifica a fila em intervalos.

## Meu disparo agendado não saiu

Sintoma: a campanha continua como "Agendado" depois da hora.

Causas previstas:

- Venceu fora de dias úteis das 9h às 20h, sem você ter confirmado o envio fora do horário: a data é empurrada para a próxima abertura.
- A lista passa do limite da Meta naquele momento: nova tentativa mais tarde.
- Atraso de poucos minutos.

Como resolver:

1. Abra "Disparos" e confira a data e hora atuais da campanha.
2. Atualize a página.
3. Se passou bem do horário, dentro da janela, e nada mudou, fale com o suporte.

## Meu disparo agendado virou Falhou

Sintoma: na hora marcada o disparo passou a "Falhou".

Causas comuns: o número escolhido estava desconectado ou foi removido, o token da Meta venceu, o template foi pausado ou recusado, todos os contatos foram retirados (pediram para sair ou número morto) ou a preparação da lista ficou inválida.

Como resolver:

1. Em "Configurações" → "WhatsApp", teste a conexão.
2. Em "Configurações" → "Templates", confira se o modelo continua aprovado.
3. Abra a campanha e leia a coluna "Erro" dos destinatários.
4. Crie um novo disparo; o que falhou não é refeito sozinho.

## O disparo agendado foi para menos pessoas do que o esperado

Sintoma: o total enviado é menor que o mostrado ao agendar.

Causa: num disparo agendado pela tela, a lista é a que foi selecionada na triagem. Na hora do envio saem quem pediu para não receber marketing e os contatos com "Número morto"; telefones inválidos viram falha. Quem foi cadastrado ou ganhou etiqueta depois do agendamento não entra. Já num disparo criado pela API, a lista é montada na hora do envio.

Como resolver:

1. Abra a campanha e compare "Total de destinatários", "Enviadas" e "Falharam".
2. Para incluir contatos novos, crie outro disparo só para eles.
3. Para mudar a lista antes do envio, exclua o agendamento e crie de novo.

## Automação com horário programado não rodou

Sintoma: a automação "Baseado em horário" não executou.

Como resolver:

1. Confira se a chave "Ativo" está ligada.
2. Verifique os "Próximos disparos" mostrados no editor e o "Horário de" fuso indicado.
3. O horário precisa cair em dia útil, das 9h às 20h.
4. A etiqueta em "Enviar para" precisa ter contatos, que não tenham pedido para sair.
5. Se o passo envia texto, a janela de 24 horas pode estar fechada: use "Enviar template".
6. Veja "Ver registros" no menu da automação.

Se nada aparece nos registros com tudo certo, fale com o suporte.

## Automação por horário rodou, mas a mensagem não chegou

Sintoma: os registros mostram execução, mas o cliente não recebeu.

Causas: passo de texto livre pulado porque a janela de 24 horas estava fechada (é o padrão "Pular esta etapa"), contato sem conversa em um número, template com variáveis recusado pela Meta ou número desconectado.

Como resolver:

1. Em "Ver registros", abra a execução e leia o detalhe de cada etapa.
2. Para falar fora da janela, troque por "Enviar template" sem variáveis.
3. Defina o número em "Vale para o número" para contatos que nunca conversaram.
4. Confira a conexão em "Configurações" → "WhatsApp".

## A automação por horário não alcançou todos os contatos

Sintoma: a etiqueta tem muitos contatos e só parte recebeu no horário.

Causa: o gatilho "Baseado em horário" foi pensado para grupos pequenos e processa cerca de 100 contatos por vez, em cada horário programado. O restante pode ficar de fora naquele horário.

Como resolver:

1. Para enviar a muita gente, use "Disparos" com template, filtrando pela etiqueta, e agende.
2. Ou divida os contatos em etiquetas menores, com uma automação para cada uma e horários diferentes.

Disparo também dá relatório de entrega por pessoa.

## Automação parada no passo Aguardar

Sintoma: o registro fica como "parcial" e os passos depois do "Aguardar" não rodam.

Causas: o tempo ainda não passou, a retomada atrasou alguns minutos, ou os passos da automação foram editados durante a espera, o que pode cancelar a execução parada.

Como resolver:

1. Em "Ver registros", confira quando a execução começou e o tempo do "Aguardar".
2. Lembre que um "Aguardar" dentro de um lado da condição não segura os passos depois dela.
3. Se o tempo já passou há muito, fale com o suporte.
4. Evite editar a automação com esperas em andamento.

## Automação de janela de 24h não enviou

Sintoma: a automação "Janela de 24h fechando" não mandou nada.

Causas previstas:

- A última mensagem da conversa é do cliente: o gatilho só age quando você respondeu por último e espera o cliente.
- A conversa não está aberta.
- O contato pediu para sair ou está dentro de um fluxo.
- Já houve um envio nessa mesma janela.
- O número é por QRCode, que não tem janela.
- A opção de ignorar o horário comercial foi desligada e é noite ou fim de semana.

Confira a margem em "Horas antes de a janela fechar".

## O fluxo ou a espera do cliente expirou

Fluxos não são agendados: eles só andam quando o cliente escreve. Se o cliente ficar 24 horas sem avançar, a execução passa a "Expirou" e é preciso disparar o fluxo de novo com a palavra-chave. Um fluxo com gatilho "Somente manual (sem gatilho automático)" nunca começa sozinho. Fluxo não tem passo de esperar um tempo; para agir depois de um prazo, use uma automação com "Aguardar" ou o gatilho "Janela de 24h fechando".

## Nada que depende de horário está funcionando

Sintoma: disparos ficam como "Agendado", automações por horário não rodam e esperas não retomam, tudo ao mesmo tempo, mesmo com número conectado e horário certo.

Causa provável: problema no processamento agendado do sistema, que você não controla pela tela.

Como resolver:

1. Anote um exemplo de cada: nome, data e hora marcadas.
2. Fale com o suporte informando que os agendamentos não estão executando.
3. Não recrie os mesmos disparos várias vezes: quando o processamento voltar, os antigos podem sair junto e o cliente receber em dobro.

## O que informar ao suporte sobre um agendamento

Ao pedir ajuda sobre um agendamento que não executou, informe:

- Se é disparo, automação por horário, espera ou janela de 24h.
- O nome da campanha ou automação.
- A data, a hora marcada e o fuso.
- O status mostrado na tela e, se houver, o texto da coluna "Erro" ou dos registros.
- Qual número de WhatsApp da conta era usado, pelo nome.
- Se outros agendamentos também falharam.

Não envie senha, token nem chave de acesso em mensagem.
