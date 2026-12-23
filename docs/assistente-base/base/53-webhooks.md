# Webhooks de saída e de entrada

## O que são webhooks no ZAP CRM BR

Webhook é um aviso automático entre sistemas. No ZAP CRM BR há três coisas com esse nome, e vale não confundir:

- webhooks de saída: o CRM avisa o seu sistema quando algo acontece;
- webhook de entrada de contatos: o seu sistema envia um contato para dentro do CRM;
- "Repetidor do webhook da Meta": repassa o evento original da Meta para um endereço seu.

Os três pedem alguém que saiba programar ou uma ferramenta de integração, como o n8n. Para o caso comum de receber e responder mensagens, não é preciso configurar nenhum deles.

## Como criar um webhook de saída

Não existe tela para webhooks de saída: eles são cadastrados pela API pública. Passos para quem vai integrar:

1. Crie uma chave em "Configurações" → "Chaves de API" com a permissão do grupo "Webhooks".
2. Envie um pedido POST para /api/v1/webhooks com o endereço https de destino e a lista de eventos.
3. Guarde o segredo de assinatura devolvido: ele aparece só nessa resposta.

Para listar, alterar, pausar ou apagar, use o mesmo caminho /api/v1/webhooks. O endereço precisa ser https e público.

Também perguntam: quero um webhook que me avise quando chegar mensagem.

## Quais eventos os webhooks de saída avisam

Os webhooks de saída avisam sobre:

- mensagem recebida de um cliente;
- mudança no status de uma mensagem enviada (entregue, lida, falha);
- conversa nova criada;
- mudanças no plano da conta: troca de plano, vencimento próximo, vencido, cancelamento, renovação e mudança de período.

Os nomes técnicos exatos de cada evento estão na documentação técnica da API pública. Não existe evento para contato criado, negócio movido ou disparo concluído. Disparos não geram aviso de status de cada envio.

## Como o meu sistema confere a assinatura do webhook

Cada envio do webhook de saída leva um cabeçalho de assinatura, com o nome indicado na documentação técnica, no formato t=tempo,v1=assinatura. A assinatura é um HMAC-SHA256, em hexadecimal, feito com o segredo do webhook sobre o texto formado pelo tempo, um ponto e o corpo exato do pedido. O seu sistema deve recalcular, comparar e recusar pedidos com tempo antigo, por exemplo mais de 5 minutos. Outros dois cabeçalhos informam o tipo do evento e qual webhook enviou. Sem essa conferência, qualquer pessoa que descubra o endereço poderia enviar avisos falsos.

## Tentativas de envio e desativação automática

Cada evento do webhook de saída é enviado uma única vez, com espera máxima de 5 segundos. Não há fila nem nova tentativa: se o seu sistema estiver fora do ar, aquele aviso se perde. Redirecionamento não é seguido. Depois de 15 falhas seguidas, o webhook é desativado sozinho; um envio bem-sucedido zera a contagem. O seu sistema deve responder rápido e processar depois, e ignorar avisos repetidos usando o identificador que vem em cada um. Para reativar, altere o webhook pela API, ligando-o novamente.

## Meu webhook parou de receber avisos

Sintoma: o seu sistema deixou de receber eventos. Causas prováveis: o webhook foi desativado após 15 falhas, o destino demora mais de 5 segundos, responde com erro ou redireciona, ou a chave usada não era a certa na criação. Como resolver:

1. Consulte o webhook em /api/v1/webhooks e veja se está ativo e quantas falhas tem.
2. Corrija o destino para responder com sucesso rapidamente.
3. Reative o webhook pela API.

Lembre que avisos perdidos não são reenviados; consulte as conversas pela API para recuperar.

## O que é o Repetidor do webhook da Meta

O "Repetidor do webhook da Meta" reenvia, sem alterações, o evento original que a Meta manda para os seus números oficiais de WhatsApp Cloud API. O CRM continua processando tudo normalmente. Fica em "Configurações" → "Chaves de API", e só Proprietário e Admin o configuram. Há um destino por conta. Não vale para números conectados por QR Code, nem para eventos de modelo de mensagem ou da conta. Sem número oficial aparece "O repetidor só envia eventos de números WhatsApp Cloud API, e esta conta ainda não tem nenhum."

## Como configurar o repetidor do webhook

1. "Configurações" → "Chaves de API" → quadro "Repetidor do webhook da Meta".
2. Preencha a "URL de destino", começando com https e pública.
3. Clique em "Salvar" e copie a "Chave de assinatura", que aparece uma única vez.
4. Clique em "Testar conexão".
5. Ligue "Ativo".

A chave serve para o destino conferir a assinatura que vai no cabeçalho de cada entrega. Se perder, use "Gerar nova chave": a antiga deixa de valer na hora. "Remover" apaga o endereço e a chave.

## Problemas no repetidor do webhook

No "Testar conexão" as respostas possíveis são "O destino não respondeu a tempo", "O destino não é um endereço público", "Não foi possível conectar ao destino" ou uma resposta de erro do destino. Após 15 falhas seguidas o repetidor desliga sozinho e mostra um aviso de desativado automaticamente: corrija o destino e ligue de novo. Não há nova tentativa: evento perdido não é reenviado. Atenção: o destino recebe nome, telefone e texto das mensagens dos clientes; aponte só para sistema seu e que respeite a LGPD.

## O que é o webhook de entrada de contatos

O webhook de entrada permite que um sistema externo, como formulário do site, loja virtual, anúncio ou n8n, envie um contato para o CRM. O contato é criado ou atualizado, com nome, e-mail, empresa, etiquetas, notas e campos personalizados, e opcionalmente recebe um modelo de mensagem aprovado pelo WhatsApp. O caminho é POST /api/v1/ingest/contact, usando uma chave com a permissão do grupo "Webhook de entrada". Cada envio aceito também alimenta um funil acumulado, identificado pelo número do webhook.

## Quais dados o webhook de entrada exige

No webhook de entrada são obrigatórios:

- webhook_id: identificador escolhido por você, só com números e com no mínimo 16 dígitos;
- webhook_name: nome de até 120 caracteres;
- phone: telefone válido, de preferência no formato 55 + DDD + número; número de outro país vai com o código do país.

Opcionais: name, email, company, tags, notes, custom_fields, template_id, template_params e channel_id. As etiquetas são somadas às que o contato já tem, e as novas são criadas. A nota sempre é acrescentada. Campo personalizado com nome que não existe é ignorado com aviso.

## Como enviar um modelo de mensagem pelo webhook de entrada

Para disparar um modelo junto com o contato, envie template_id com o identificador de um modelo aprovado e, se o modelo tiver variáveis, template_params na ordem das variáveis. Use channel_id para escolher o número de envio. Esse envio não confere quem pediu para não receber marketing nem o horário: filtre antes no seu sistema. Se o modelo não estiver aprovado, o canal não puder enviá-lo ou a Meta recusar, o contato é criado mesmo assim e a resposta vem como aceita, com avisos. Por isso, não reenvie automaticamente o mesmo pedido só porque há aviso: isso pode duplicar o envio. Confira o "Log de webhook".

## Onde vejo os contatos que chegaram pelo webhook de entrada

Os contatos aparecem no menu "Contatos". Os envios por webhook também formam um funil acumulativo em "Disparos", no filtro "Funis de webhook", um para cada webhook_id. O número "Enviados" do funil conta cada tentativa de envio, e não pessoas diferentes: o mesmo contato pode ser alcançado de novo em outro pedido. Funil de webhook não tem passo de audiência para editar. Sucessos não aparecem no "Log de webhook": ele mostra só rejeições e avisos.

## O que mostra o Log de webhook

O "Log de webhook" fica em "Configurações" e lista só os pedidos do webhook de entrada que foram rejeitados ou processados em parte. Dá para filtrar por "Erros", "Avisos" ou por webhook e abrir "Ver payload", que mostra o conteúdo recebido, cortado em 8 KB, e pode conter dados pessoais. Proprietário e Admin podem usar "Limpar log", que apaga tudo e não afeta contatos já criados. Pedido sem chave de API ou com chave inválida não aparece. Ele não mostra webhooks de saída.

## Erros comuns do webhook de entrada

No "Log de webhook" os motivos mais comuns são:

- "Telefone inválido": falta DDD ou o número está errado; envie 55 + DDD + número;
- "webhook_id inválido": precisa ter só números, no mínimo 16;
- "webhook_name inválido": está vazio;
- "Template não encontrado" ou "Template não aprovado": confira o modelo e o status dele em "Configurações" → "Templates";
- "Canal não pode enviar isto": o número escolhido não envia modelos;
- "Falha no envio": a Meta recusou;
- "Campo personalizado não encontrado": crie o campo antes.

Outros erros: falta de permissão da chave ou limite de contatos do plano.
