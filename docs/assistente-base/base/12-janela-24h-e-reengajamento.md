# Janela de 24 horas e reengajamento

## O que é a janela de 24 horas

A janela de 24 horas é uma regra da Meta para números oficiais do WhatsApp. Depois que o contato envia uma mensagem, você tem 24 horas para responder com texto livre, anexos, áudio e botões. Cada nova mensagem do contato reinicia a contagem. Mensagens que a sua empresa envia não renovam o prazo.

Passadas as 24 horas, só é possível falar com o contato por um template (modelo de mensagem) aprovado pela Meta. Quando o contato responder ao template, a janela abre de novo. O envio de templates pode ser cobrado pela Meta.

## A janela vale só para o número oficial

A janela de 24 horas se aplica aos números conectados pela API oficial da Meta. Números conectados por QRCode não têm janela nem templates: neles a conversa nunca aparece como expirada e o campo de texto fica sempre liberado.

Se a sua conta tem os dois tipos de número, a regra depende do número de cada conversa. O selo de canal na lista mostra por qual número a conversa passa. Contas com um só número QRCode não veem contagem de tempo em nenhuma conversa.

## Como saber quanto tempo falta na janela

No topo da conversa de um número oficial aparece um indicador de tempo:

- Tempo restante, como "h restantes" ou "min restantes": a janela está aberta.
- "Expirado": a janela fechou, use um template.

A contagem parte da última mensagem recebida do contato. Em telas estreitas de celular esse indicador pode não aparecer; nesse caso, o campo de texto bloqueado mostra que a janela fechou. Uma conversa em que o contato nunca escreveu também aparece como expirada.

## O que muda quando a janela fecha

Quando a janela de 24 horas fecha em um número oficial, a conversa mostra o aviso "Sessão de 24 horas expirada. Use um template para reengajar." e o campo de texto traz "Sessão expirada - use um template".

Ficam bloqueados o texto livre, os anexos, o áudio, os emojis e o menu "Mais" (mensagem interativa e respostas rápidas). Continuam disponíveis o botão "Templates" e, quando houver outro número que possa receber a conversa, "Continuar por outro canal". O histórico da conversa continua visível.

## Como enviar um template para retomar a conversa

1. Abra a conversa e clique em "Templates" no aviso de janela fechada (o botão de template também fica junto ao campo de texto).
2. Escolha um template aprovado na lista.
3. Se o template tiver variáveis, preencha todos os campos e confira a "Pré-visualização".
4. Clique em "Enviar template".

A lista mostra apenas templates aprovados e da conta da Meta do número daquela conversa. A primeira variável do corpo costuma vir preenchida com o nome do contato: confira antes de enviar.

## Template sem variáveis é enviado na hora

Atenção ao escolher um template na janela "Enviar template": se o modelo não tem nenhuma variável, ele é enviado assim que você clica no nome, sem tela de confirmação. Modelos com variáveis abrem o formulário de preenchimento antes do envio.

Como os envios de template podem gerar cobrança da Meta e contam para a reputação do número, confira o nome e o texto antes de clicar. Uma mensagem já enviada pelo número oficial não pode ser retirada do celular do contato, apenas marcada como apagada no CRM.

## Aparece Nenhum template aprovado

Sintoma: a janela de templates mostra "Nenhum template aprovado".

Causas:

1. Não há modelo aprovado pela Meta para o número daquela conversa.
2. O modelo foi aprovado, mas o CRM ainda não foi sincronizado.
3. O modelo está em análise ou foi reprovado.

Como resolver:

1. Crie o template e aguarde a aprovação da Meta.
2. Em "Configurações" → "Templates", sincronize os modelos.
3. Abra a conversa de novo e escolha o template.

## Como continuar a conversa por outro canal

Se a conta tem mais de um número, dá para retomar o contato por outro número em vez de enviar template.

1. No aviso de janela fechada, clique em "Continuar por outro canal".
2. Escolha o número de destino e escreva a mensagem.
3. Clique em "Enviar e continuar por lá".

O contato recebe do novo número e a conversa segue por lá, na conversa daquele canal. A conversa antiga continua existindo. Só é enviado texto, sem anexo. O botão só aparece se houver número conectado e apto a receber a conversa.

## Cuidados ao falar por um número que o contato não conhece

Ao transferir a conversa para um número QRCode que o contato ainda não viu, a tela avisa que é um número não oficial e que o envio conta na cota de envio frio daquela instância. Use apenas para resgatar um contato em silêncio, e identifique a sua empresa logo na primeira frase, para evitar denúncia ou bloqueio.

Se o destino for outro número oficial, a janela de 24 horas daquele número também precisa estar aberta. Como o contato pode nunca ter escrito para ele, o sistema avisa que o envio de texto livre seria recusado.

## Não consigo continuar por outro canal

Sintoma: a transferência de canal mostra uma mensagem de erro.

- "Este contato optou por sair — não é permitido contatá-lo por outro número.": o contato pediu para não receber; respeite o pedido.
- "A janela de 24h desse canal está fechada — uma mensagem livre seria recusada.": escolha um número QRCode ou envie um template.
- "Esse canal não está conectado agora.": reconecte o número em "Configurações".
- "Nenhum canal pode receber esta conversa agora.": não há destino válido no momento.

## Falar pelo outro número a partir do painel do contato

Quando o mesmo contato tem conversas em mais de um número, o painel "Informações do contato" mostra a seção "Também neste contato". Para cada canal aparecem a quantidade de mensagens e a última data. Use "Abrir" para ir à outra conversa. Em um canal sem conversa, há o botão "Falar por este canal", que abre a janela de continuar por outro canal.

Esse caminho vale mesmo com a janela de 24 horas ainda aberta. O painel só aparece em telas largas, de computador.

## Começar uma conversa com quem nunca escreveu

Para falar primeiro com um contato em um número oficial:

1. Abra o contato na tela "Contatos" ou na aba "Contatos" da Caixa de entrada.
2. Clique em "Enviar template".
3. Escolha o canal, se houver mais de um, e o template aprovado.
4. Envie. A conversa passa a existir na Caixa de entrada.

Na tela não há botão para iniciar conversa com texto livre. Em número por QRCode, a conversa normalmente começa quando o contato escreve. Para enviar a muitos contatos, use "Disparos", em número oficial.

## Reengajar automaticamente antes de a janela fechar

As "Automações" têm o gatilho "Janela de 24h fechando", que envia uma mensagem a conversas que estão prestes a sair da janela. Há o modelo pronto "Reengajar antes da janela de 24h fechar".

1. Vá em "Automações" e crie a partir desse modelo.
2. Ajuste "Horas antes de a janela fechar" e o texto.
3. Ative a automação.

Ele só vale para números oficiais, age em conversas que já esperam o cliente e dispara uma vez por conversa. Valores acima de 12 horas reengajam quem acabou de falar com você.

## Horário de envio do reengajamento

No gatilho "Janela de 24h fechando" há a opção "Enviar a qualquer hora, ignorando o horário comercial". Ela vem ligada, porque a janela de 24 horas não espera: a mensagem pode sair à noite ou no fim de semana.

Se você desligar, o envio só acontece em dias úteis, das 09h às 20h, e algumas conversas podem perder a janela. Se a automação nunca disparar, confira se existe um número oficial conectado, se a automação está ativa e se há conversas esperando resposta do cliente.

## Regras de janela dentro das automações

Nas "Automações" há duas formas de lidar com a janela de 24 horas:

1. Condição "Janela de sessão de 24h", com as opções "Janela está aberta", "Janela está fechada" ou "Janela está prestes a fechar".
2. No passo de mensagem, a escolha "Quando a janela de sessão de 24h já tiver fechado": "Pular esta etapa", "Falhar esta etapa", "Enviar um template — cobrado pela Meta" ou "Enviar por outro canal — grátis, sem template".

Assim a automação não tenta mandar texto livre quando a Meta recusaria.

## Resultados do reengajamento

Nos registros de uma automação de reengajamento existe o quadro "Resultados do reengajamento", com os números "Enviados", "Responderam em 24h", "Falhas de envio" e "Descadastraram depois". Cobre os últimos 30 dias.

Se mais de 1 em cada 20 contatos pedir para sair depois da mensagem, a tela avisa. Nesse caso reescreva o texto para oferecer algo útil de verdade. A mensagem de janela não passa por revisão da Meta, então a reputação do número depende do conteúdo que você envia.

## É possível agendar uma mensagem na conversa

Não existe agendamento de uma mensagem dentro da conversa da Caixa de entrada. As alternativas são:

- "Disparos": uma campanha para vários contatos pode ser agendada para uma data e hora.
- "Automações": envios automáticos por gatilho ou por horário programado.
- Lembrete: mude a conversa para "Pendente" ou crie uma etiqueta para voltar depois.

Se o envio agendado for para um número oficial fora da janela de 24 horas, ele precisa usar um template aprovado.

## Mandei mensagem fora da janela e deu erro

Sintoma: a mensagem falha com aviso em inglês que começa com "Meta API error", ou fica com o ícone de alerta.

Causa: em número oficial, a Meta recusa texto livre depois de 24 horas sem mensagem do contato.

Como resolver:

1. Envie um template aprovado com o botão "Templates".
2. Aguarde o contato responder; a janela abre de novo.
3. Se o contato não responder, considere "Continuar por outro canal", com os cuidados do caso.

Não adianta reenviar o mesmo texto: ele será recusado de novo.
