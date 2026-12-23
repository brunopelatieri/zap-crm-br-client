# Conta bloqueada, suspensa ou login recusado

## Três situações parecidas que são diferentes

No ZAP CRM BR, "bloqueado" e "suspenso" podem significar três coisas:

- Tela "Acesso suspenso": o painel inteiro some e só essa tela abre. É um bloqueio de acesso feito pela equipe da plataforma.
- Status "Suspenso" ou "Pagamento pendente" em "Plano e uso": o painel abre normalmente; é uma situação do plano.
- Mensagem no login "Esta conta está temporariamente bloqueada. Fale com o suporte.": o serviço de acesso recusou a entrada daquele login.

Para saber qual é o seu caso, veja se você consegue entrar no painel e o que aparece na tela.

## A tela Acesso suspenso

A tela "Acesso suspenso" aparece quando o acesso foi bloqueado. Ela traz o texto: "O acesso a esta área de trabalho está suspenso. Seus dados NÃO foram apagados — nada foi removido, e tudo volta assim que o acesso for restabelecido." Quando quem bloqueou registrou um motivo, há o quadro "Motivo informado pelo operador:". No fim, a tela indica o e-mail para resolver ou, se não houver, manda falar com quem administra o servidor, e mostra o botão "Sair". Enquanto durar o bloqueio, nenhuma outra página do painel abre.

## Bloqueio da empresa toda ou só de uma pessoa

Existem dois alcances de bloqueio, e a tela "Acesso suspenso" é igual nos dois; ela não informa qual está valendo:

- Conta inteira: toda a equipe vê a tela.
- Um login específico: só aquela pessoa é bloqueada; os colegas continuam trabalhando.

Se um colega consegue entrar normalmente, o bloqueio provavelmente é só no seu usuário. Quem confirma é a equipe de suporte. O Proprietário ou um Admin da empresa não consegue desbloquear ninguém pelo painel, e o Assistente também não.

## Meus dados foram apagados com o bloqueio?

Não. O bloqueio é reversível e não apaga nada: contatos, conversas, funis, disparos, automações, formulários e configurações continuam guardados. Quando a equipe da plataforma libera o acesso, tudo volta a aparecer. As mensagens que os seus clientes enviam pelo WhatsApp durante o bloqueio continuam sendo recebidas e guardadas, e você as vê depois. As regras de retenção de histórico da conta continuam valendo, então mensagens muito antigas podem ser limpas como normalmente seriam.

## O que para de funcionar com a conta bloqueada

Quando o bloqueio é da conta inteira, param:

- disparos, inclusive os agendados;
- automações, fluxos e respostas automáticas da IA;
- o envio manual de mensagens pelo painel;
- a API pública, que passa a recusar as chaves;
- as páginas públicas de formulário;
- o acesso dos seus clientes à Área do contato;
- o repasse de eventos da Meta para outro sistema;
- o Assistente.

As mensagens recebidas continuam entrando. Quando o bloqueio é só de um usuário, apenas o acesso dele é afetado.

## O que acontece quando o bloqueio é retirado

Ao ser liberado o acesso, recarregue a página. Se a tela "Acesso suspenso" continuar, clique em "Sair" e entre de novo. Depois, revise a operação:

1. Em "Disparos", confira os agendados: os que ficaram parados podem sair quando o bloqueio acaba.
2. Automações que estavam esperando em um passo "Aguardar" e venceram durante o bloqueio não são retomadas.
3. Veja as conversas novas na Caixa de entrada, pois os clientes podem ter escrito sem resposta.
4. Confira se os canais de WhatsApp continuam conectados.

## Como pedir a liberação

O Assistente não aparece em conta ou usuário bloqueado, então o contato é pelo e-mail mostrado na tela "Acesso suspenso". Qualquer pessoa afetada pode escrever. Informe:

1. O nome da conta e o seu e-mail de login.
2. A data e a hora em que viu a tela.
3. O texto do "Motivo informado pelo operador", se aparecer.
4. Se os colegas também estão bloqueados.

A decisão é da equipe da plataforma, e não há prazo informado na tela. Se a tela não mostrar e-mail, use o contato de suporte recebido na contratação.

Também perguntam: desbloqueia a minha conta, libera o meu acesso.

## Status Suspenso no plano

O status "Suspenso" em "Plano e uso" não é a tela "Acesso suspenso". Você continua entrando no painel. A tela do plano avisa que envio e criação de novos registros estão bloqueados até resolver e pede para falar com o suporte. Nessa situação não dá para trocar de plano sozinho. O que fazer: fale com o suporte para saber o motivo e regularizar. Se uma ação específica falhar, anote a mensagem exata, porque a causa pode ser outra, como canal desconectado ou cota cheia.

## Login recusado: conta temporariamente bloqueada

Sintoma: na tela de login ou de cadastro aparece "Esta conta está temporariamente bloqueada. Fale com o suporte."

Causa: o serviço de acesso recusou aquele login. A tela não diz o motivo.

Como resolver:

1. Confira se você está usando o e-mail certo.
2. Peça a um colega para verificar se ele consegue entrar.
3. Fale com o suporte, informando o e-mail de login e a mensagem.

Criar um segundo cadastro com o mesmo e-mail não resolve. O painel não tem botão para desfazer essa recusa.

## Não consigo entrar, mas não é bloqueio

Sintoma: o login falha com outra mensagem.

- "E-mail ou senha inválidos.": use "Esqueceu a senha?" para redefinir.
- "Confirme seu e-mail antes de entrar.": abra o e-mail de confirmação, inclusive na pasta de spam.
- "Muitas tentativas em pouco tempo.": aguarde alguns minutos.
- "Este link expirou ou já foi utilizado.": peça um novo link e use só o mais recente.
- "Não foi possível entrar agora.": tente de novo em instantes; se persistir, fale com o suporte.

Nenhuma dessas é bloqueio de conta.

## Envio falhando não é bloqueio da conta

Se você entra normalmente no painel e só o envio falha, o problema não é a tela "Acesso suspenso". Causas comuns: o número de WhatsApp desconectado, o aviso "Envio bloqueado pela Meta" por cobrança da Meta, um modelo de mensagem não aprovado, a janela de 24 horas fechada na conversa ou uma cota do plano cheia. Cada caso tem solução própria: veja o canal em "Configurações" → "WhatsApp" e o uso em "Plano e uso". Também não confunda com o bloqueio de um contato na Área do contato, que afeta só aquele cliente.
