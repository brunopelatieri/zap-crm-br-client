# Área do contato: acesso do seu cliente

## O que é a área do contato

A área do contato é um espaço na web em que o seu cliente (o contato) entra com o número de WhatsApp e uma senha, separado do painel da sua equipe. O contato não vira usuário da conta e não vê o CRM. Hoje, depois de entrar, ele vê uma saudação, o nome da sua conta, um aviso "Em breve" de que novos recursos vão aparecer, e a página "Minha conta" para ver os próprios dados, trocar a senha e sair. Não há ainda boletos, pedidos, histórico de conversa, documentos nem atendimento dentro dessa área.

## Quem pode usar a área do contato

A área do contato depende do plano. Quando o plano não inclui, a tela mostra "A área do contato não está incluída no seu plano. Fale com o proprietário da plataforma para liberar." e o cartão da ficha não aparece; veja em "Plano e uso". Só Admin e Proprietário ligam e configuram a área. O Atendente pode enviar o acesso a um contato pela ficha. Bloquear, desbloquear e encerrar sessões exige Admin ou Proprietário.

## Como ligar a área do contato

1. Abra "Configurações" → "Área do contato".
2. Ligue "Área do contato ligada".
3. Em "Canal que envia os códigos", escolha um canal conectado ou deixe "Canal padrão da conta".
4. Se usa o número oficial da Meta, escolha o "Template de autenticação (número oficial)".
5. Ajuste a "Palavra-chave de autoatendimento", se quiser.
6. Clique em "Salvar".
7. Copie o "Endereço da área para divulgar" com o botão "Copiar" e envie aos seus clientes.

## Como o contato faz o primeiro acesso

1. Abre o endereço da área que você divulgou e clica em "Primeiro acesso".
2. Informa o número de WhatsApp e clica em "Enviar código".
3. Recebe um código de 6 dígitos no WhatsApp.
4. Digita o código, cria a senha, marca que aceita os termos de uso e clica em "Salvar e entrar".

A tela sempre responde "Se este número tiver acesso, enviamos um código pelo WhatsApp.", mesmo quando não há contato, por segurança. Só recebe código quem já está cadastrado como contato na sua conta e não está bloqueado.

## Como enviar o acesso pela ficha do contato

1. Em "Contatos", abra o contato.
2. Na aba "Detalhes", no cartão "Área do contato", clique em "Enviar acesso".
3. Aparece "Código de acesso enviado pelo WhatsApp".

O convite enviado por você vale por 24 horas. O código que o próprio contato pede vale 10 minutos. O cartão mostra a situação: "Sem acesso", "Convite enviado", "Ativo" ou "Bloqueado", e o último acesso ou "Nunca entrou".

## Palavra-chave para o contato pedir o código

Com a palavra-chave ligada (o padrão é SENHA), o contato manda essa palavra sozinha para o seu número de WhatsApp e recebe o código na mesma conversa, sem precisar de template, porque foi ele que escreveu. A mensagem precisa ser só a palavra; maiúsculas e acentos não importam. Essa mensagem continua aparecendo na Caixa de entrada, mas não dispara automações, fluxos nem a IA. A palavra pode ter de 2 a 32 caracteres e pode ser desligada. O código não fica visível no histórico.

## Template de autenticação no número oficial

No número oficial da Meta, fora da janela de 24 horas, o código só pode ser enviado por um template da categoria Autenticação aprovado. Cada envio desse template pode ser cobrado pela Meta na sua conta. Esse tipo de template não é criado pelo painel: crie no Gerenciador do WhatsApp da Meta e depois use "Sincronizar da Meta" em "Configurações" → "Templates". Sem template, o envio pela ficha falha e avisa, mas a palavra-chave continua funcionando. O QRCode não usa template.

## Por que o acesso não foi enviado

A mensagem de erro no cartão explica:

- "Este contato pediu para não receber mensagens, então o convite não é enviado.": o contato está como "Pediu para sair".
- "O acesso deste contato está bloqueado.": desbloqueie primeiro.
- "Um código acabou de ser enviado. Tente de novo em um minuto.": aguarde.
- "Não há canal conectado para enviar o código.": conecte um número.
- "Fora da janela de 24 horas o número oficial precisa de um template de Autenticação aprovado.": escolha o template nas configurações.
- "O canal QRCode chegou ao limite de primeiras mensagens.": espere ou use outro canal.
- "O telefone deste contato não pode receber o código.": corrija o número.

## O contato diz que não recebe o código

Confira, nesta ordem:

1. A área está ligada e o plano inclui o recurso.
2. O número que ele digitou é o mesmo do cadastro dele em "Contatos", com DDD e nono dígito.
3. Ele não está como "Bloqueado" na ficha.
4. O canal de envio está conectado.
5. No número oficial, há template de Autenticação escolhido.
6. Ele não pediu códigos demais: há um intervalo de 1 minuto e um teto de 5 por hora por telefone.

Peça também para mandar a palavra-chave no WhatsApp.

## Senha, tentativas e sessões da área do contato

A senha precisa ter pelo menos 8 caracteres, com letra maiúscula, letra minúscula, número e caractere especial. Cada código aceita até 5 erros. Muitas tentativas de senha erradas bloqueiam novas tentativas por alguns minutos, com o aviso "Muitas tentativas. Espere alguns minutos e tente de novo.". Depois de entrar, a sessão dura até 30 dias no aparelho. Trocar a senha desconecta os outros aparelhos. Se o contato esqueceu a senha, use "Esqueci minha senha" na tela de entrada. Sua equipe não vê nem define a senha dele.

## Como bloquear o acesso de um contato

Na ficha do contato, no cartão "Área do contato", Admin e Proprietário podem:

1. "Bloquear acesso": o contato não entra nem pede código. "Desbloquear acesso" desfaz.
2. "Encerrar sessões": desconecta os aparelhos de um contato ativo, sem bloquear.

Desligar a área nas configurações corta todos os contatos da conta na hora; as senhas ficam guardadas para quando religar. Excluir o contato também remove o acesso. Se aparecer "A área está ligada, mas os contatos não conseguem entrar", o plano não inclui o recurso ou a conta está bloqueada.

## Se o mesmo telefone é cliente de duas contas

Quando um mesmo número de WhatsApp está cadastrado em mais de uma conta da plataforma, e a senha dele abre mais de uma área, aparece a tela "Escolha a conta" para ele decidir em qual entrar, e depois o botão "Trocar de conta". Cada acesso mostra o nome da conta. Se o contato entrou pelo endereço que você divulgou, ele já chega direto na área da sua conta. Uma conta nunca enxerga os dados de outra.
