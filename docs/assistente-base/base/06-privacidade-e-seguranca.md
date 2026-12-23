# Privacidade, segurança e LGPD no ZAP CRM BR

## Uma conta vê os dados de outra conta?

No ZAP CRM BR, cada empresa tem a sua própria conta, e os dados ficam separados por conta no banco de dados: contatos, conversas, mensagens, funis, disparos, formulários e configurações de uma conta não aparecem para outra. Essa separação vale também para as integrações feitas com chave de API, que só alcançam a conta que criou a chave. Um login pertence a uma conta por vez. Se você acha que viu dados de outra empresa, não compartilhe o que viu e fale imediatamente com o suporte.

## Quem dentro da minha empresa vê o quê

Os papéis do ZAP CRM BR limitam o que cada pessoa vê e faz:

- Proprietário e Admin: veem todas as conversas, o registro de atividade e administram a conta.
- Atendente: vê as conversas sem responsável e as dele; vê contatos e negócios da conta.
- Visualizador: só leitura.

A regra das conversas é aplicada no sistema, não só na tela. Contatos não são restritos por atendente: quem é da conta enxerga a lista. Exportar todos os contatos exige Proprietário ou Admin.

## Senhas, convites e chaves

Proteções do ZAP CRM BR para o acesso:

- a senha precisa ter 8 caracteres ou mais, com maiúscula, minúscula, número e caractere especial;
- o link de convite aparece uma única vez, expira e serve para uma pessoa;
- a chave de API é mostrada só na criação e pode ser revogada;
- os tokens de acesso do WhatsApp e as chaves de IA informadas pela conta são guardados de forma cifrada.

O sistema não tem verificação em duas etapas no login do painel.

## Onde ficam arquivos e fotos

No ZAP CRM BR, os anexos enviados nas conversas e nos fluxos, e os arquivos enviados pelos visitantes em formulários, ficam em armazenamento privado, abertos apenas por quem tem acesso, com link temporário. Fotos de perfil da equipe ficam em área de acesso aberto a quem tiver o endereço da imagem, então não use como foto um documento ou algo sigiloso. Arquivos que você baixa ou exporta passam a ficar no seu computador, e a proteção deles é responsabilidade sua.

## O que o sistema guarda

O ZAP CRM BR guarda o que você usa: contatos com etiquetas e campos, conversas e mensagens, negócios, disparos e destinatários, respostas de formulários, automações, configurações, membros da equipe e um registro de atividade. Se a sua conta usa o agente de IA, ficam também a configuração, a base de conhecimento e o histórico de ações dele, este por 90 dias. As conversas com o Assistente do painel ficam 90 dias; uma conversa encaminhada ao suporte e ainda em aberto pode durar mais, até 180 dias.

## Por quanto tempo as mensagens ficam guardadas

No ZAP CRM BR, contatos e conversas ficam guardados enquanto a conta existir, a não ser que alguém os apague. A plataforma pode ligar uma limpeza automática de mensagens antigas e do registro de atividade; os prazos dependem de como o seu serviço foi configurado, e não há tela para o cliente mudar. Mensagem marcada com "Favoritar" é protegida dessa limpeza. Se a sua empresa precisa de um prazo específico de guarda, confirme com o suporte e exporte o que não pode perder.

## Apaguei sem querer: tem backup ou lixeira?

No painel não há lixeira nem botão para restaurar o que foi excluído: contato, conversa, funil ou documento apagado não volta pela tela. Excluir um contato leva junto as conversas e mensagens dele.

Se apagou algo importante, fale com o suporte o quanto antes, dizendo o que sumiu e quando, sem contar com a recuperação. Para ter uma cópia própria, o Proprietário ou o Admin pode exportar os contatos de tempos em tempos, na tela "Contatos".

Também perguntam: vocês têm backup? Apaguei um monte de contato sem querer.

## LGPD: como exportar os dados de uma pessoa

Para atender um pedido de acesso a dados no ZAP CRM BR:

1. Contatos: em "Contatos", exporte em CSV (Proprietário e Admin).
2. Conversa: na conversa, use a exportação da conversa (Atendente, Admin ou Proprietário, dentro do que cada um vê).
3. Formulários: exporte as respostas na tela do formulário.

Não existe um botão único que junte tudo de uma pessoa. A responsabilidade de responder ao titular é da sua empresa; para dúvidas legais, consulte o seu responsável de privacidade.

## LGPD: como apagar os dados de um contato

Para apagar um contato no ZAP CRM BR, abra "Contatos" e exclua o contato. A exclusão apaga junto as conversas e mensagens dele, as notas, etiquetas, campos preenchidos, respostas de formulário e o acesso à área do contato. Os negócios ficam, como "Sem contato". Não há lixeira. Registros de atividade podem continuar mostrando o nome do contato, e o que você já exportou ou enviou a outros sistemas não é apagado. No celular e nos servidores da Meta, as mensagens também continuam.

## LGPD: consentimento e pedido para sair

O ZAP CRM BR registra o consentimento de marketing de cada contato. Quando o cliente manda uma mensagem que é inteira um pedido de saída, como sair, parar ou não quero mais, o contato vira "Pediu para sair" e fica fora dos disparos de marketing. A equipe também pode marcar à mão na ficha. Templates de utilidade e de autenticação continuam podendo ser enviados. Ter o contato salvo ou importado não significa que ele aceitou receber propaganda: obtenha a autorização antes.

## Para onde os dados saem

Alguns recursos do ZAP CRM BR enviam dados para fora:

- WhatsApp oficial: as mensagens passam pela Meta.
- WhatsApp QRCode: passam pelo serviço que mantém a conexão com o seu celular e pelo WhatsApp.
- Agente de IA da conta: trechos das conversas vão ao provedor de IA configurado.
- Assistente do painel: a sua pergunta vai ao provedor de IA, com dados pessoais reconhecidos ocultados antes.
- Integrações, webhooks e repetidor de webhook: enviam dados ao sistema que você indicar.

## Acesso da equipe da plataforma

A equipe que administra o ZAP CRM BR tem acesso administrativo para operar o serviço e dar suporte, como ajustar plano, bloquear uma conta ou trocar o e-mail de um usuário. Quando o suporte troca o e-mail de acesso, um aviso é enviado ao endereço antigo, se o envio de e-mail estiver configurado. Para saber exatamente o que a equipe pode ver, como são tratados os seus dados, onde ficam hospedados e se há cópias de segurança, peça a política de privacidade e as condições ao suporte.

## Boas práticas de segurança

Recomendações para usar o ZAP CRM BR com segurança:

1. Um login por pessoa; não divida senha.
2. Dê o menor papel que resolve: nem todo mundo precisa ser Admin.
3. Remova quem saiu da empresa em "Membros da equipe".
4. Perdeu um aparelho ou desconfia de acesso: use "Sair de todos os dispositivos" e troque a senha.
5. Revogue chaves de API que não usa.
6. Desconfie de e-mail ou mensagem pedindo senha ou código.
7. Cuide dos arquivos exportados.

## Nunca envie senha, token ou chave em conversas

Ao pedir ajuda sobre o ZAP CRM BR, seja ao suporte, ao Assistente ou a um colega, nunca mande senha, código recebido por e-mail ou WhatsApp, token de acesso da Meta, chave secreta do aplicativo, chave de API, chave de IA, número de cartão ou link de convite. Ninguém do suporte precisa da sua senha. Para descrever um problema, diga a tela, o horário, o que você fez e o texto do erro. Se já enviou algum segredo, troque-o ou revogue-o imediatamente.
