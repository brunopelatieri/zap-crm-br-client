# API pública para integrações

## O que é a API pública do ZAP CRM BR

A API pública permite que um sistema seu, um programador ou uma ferramenta de integração use o CRM sem passar pelas telas: enviar mensagens de WhatsApp, cadastrar contatos, ler conversas, criar disparos, gerenciar formulários, automações, fluxos e o agente de IA. É uma API REST em /api/v1, autenticada por chave. Ela atende quem programa; para usar o CRM no dia a dia, não é preciso. Para pedir ações em linguagem natural a um assistente de IA, existe o MCP da conta.

## Como criar uma chave de API

Só Proprietário e Admin criam chaves.

1. Menu "Configurações" → "Chaves de API".
2. Clique em "Nova chave de API".
3. Dê um "Nome" que identifique a integração.
4. Em "Permissões", marque só o necessário.
5. Clique em "Criar chave".
6. Em "Copie sua chave de API", use "Copiar" e depois "Concluído".

A chave aparece uma única vez. Se perder, revogue e crie outra. Chaves criadas por essa tela não têm data de validade.

## Como revogar uma chave de API

Em "Configurações" → "Chaves de API", clique em "Revogar" na chave. O efeito vale já no próximo pedido daquela integração. A chave revogada continua na lista, com a situação "Revogada", como registro. Só Proprietário e Admin revogam; os demais veem a lista. A lista mostra quando cada chave foi criada e quando foi usada pela última vez, ou "nunca usada". Se uma chave vazar, revogue na hora, crie outra e atualize a integração.

## Permissões de uma chave de API

Cada chave só faz o que as permissões marcadas autorizam. Os grupos são: "Conta", "Mensagens", "Conversas", "Contatos", "Disparos", "Formulários", "Automações", "Fluxos", "Agente de IA", "Webhooks" e "Webhook de entrada". Ler, gravar, enviar e excluir são permissões separadas: poder gravar contato não dá direito a excluir. Uma chave sem permissões só consegue conferir se funciona. Chave antiga não ganha permissão nova: crie outra chave. Não dá para editar as permissões de uma chave pronta.

## Cuidado: a chave enxerga a conta inteira

Uma chave de API enxerga todas as conversas da conta, inclusive as atribuídas a outros atendentes, porque não representa um usuário. Trate a chave como senha de administrador: não coloque no código de um site ou aplicativo que roda no aparelho do cliente, não envie por WhatsApp ou e-mail, crie uma chave para cada integração e dê o mínimo de permissões. Ela só alcança a própria conta, nunca a de outra empresa.

## Como autenticar os pedidos

Envie a chave no cabeçalho Authorization, no formato Bearer seguido da chave. A resposta de sucesso vem dentro de "data"; a de erro, dentro de "error", com um código estável e uma mensagem. As mensagens de erro da API são em inglês por padrão. Para testar, chame GET /api/v1/me: ele devolve a conta, as permissões da chave, o plano, o uso e, se a chave puder enviar mensagens ou disparos, os números de WhatsApp disponíveis.

## Limites de requisição da API

Os limites da API pública são por chave:

- 120 pedidos por minuto no total;
- 20 por minuto para gravações de configuração (formulários, fluxos, automações, agente de IA, base de conhecimento e rascunhos de disparo);
- 5 por minuto para lançar ou agendar disparo de rascunho.

Passando do limite, a resposta é o erro 429, com o cabeçalho Retry-After informando em quantos segundos tentar. Distribua os envios no tempo em vez de disparar tudo de uma vez. O plano e o limite de envio da Meta também se aplicam.

## Principais endereços da API para mensagens e contatos

Caminhos mais usados:

- POST /api/v1/messages: enviar mensagem para um telefone, criando o contato se preciso;
- GET e POST /api/v1/contacts: listar e criar contatos;
- GET, PATCH e DELETE em /api/v1/contacts/{id}: ler, alterar e excluir;
- POST /api/v1/contacts/{id}/tags: etiquetar;
- GET /api/v1/conversations e /api/v1/conversations/{id}/messages: ler conversas;
- GET /api/v1/templates, /api/v1/tags, /api/v1/custom-fields, /api/v1/pipelines e /api/v1/members: consultar cadastros.

## Endereços da API para disparos e outros módulos

- /api/v1/broadcasts: criar disparo de modelo e acompanhar; rascunhos têm agendar, enviar e cancelar;
- /api/v1/forms: formulários, publicação, respostas e links;
- /api/v1/automations e /api/v1/flows: automações e fluxos;
- /api/v1/agent: prompt, ferramentas, exemplos e teste do agente de IA;
- /api/v1/knowledge/documents: base de conhecimento;
- /api/v1/webhooks: webhooks de saída;
- /api/v1/ingest/contact: entrada de contatos.

O envio imediato de disparo aceita até 1.000 destinatários por pedido e não confere quem pediu para não receber mensagens, a janela de horário nem o limite da Meta. Para ter essas conferências, envie o pedido com draft igual a true e depois agende ou envie o rascunho.

## Como enviar uma mensagem pela API

Envie POST /api/v1/messages com "to" no formato internacional, somando o sinal de mais, o código do país, o DDD e o número, "type" e "text". Também aceita modelo aprovado, botões, lista, imagem, vídeo, documento e áudio por endereço de mídia. Valem as mesmas regras do WhatsApp: fora da janela de 24 horas, na API oficial, só modelo aprovado. Para escolher o número de envio, use channel_id; sem ele, sai pelo número padrão. Canal desconectado ou tipo que o canal não suporta devolve erro. Esse envio não confere quem pediu para não receber marketing: filtre no seu sistema.

## Como evitar mensagens duplicadas pela API

Se o seu sistema não souber se o pedido chegou, repita o mesmo pedido com o cabeçalho Idempotency-Key, com um identificador único que você gera. O servidor executa uma vez e devolve a mesma resposta nas repetições, por 24 horas. Vale para enviar mensagem, criar contato, disparo, formulário, fluxo, automação, documento e exemplo. A mesma chave com pedido diferente é recusada. Algumas gravações de configuração também aceitam simulação com dry_run igual a true, que confere sem gravar.

## Listas longas na API

As listas da API pública vêm em páginas: por padrão 50 itens, no máximo 100 por pedido, usando o parâmetro limit. Para a página seguinte, envie o valor de next_cursor recebido na resposta no parâmetro cursor. Quando não vier próximo cursor, acabou. Em contatos, dá para filtrar por busca (search), por etiqueta (tag, com o identificador dela) e por data de atualização (updated_since), útil para sincronizar só o que mudou.

## Erros comuns da API: chave e permissão

- 401 unauthorized: chave ausente, digitada errado, revogada ou expirada. Confira o cabeçalho Authorization.
- 403 forbidden: falta a permissão. Crie uma chave com ela.
- 403 feature_not_in_plan: o plano não inclui o módulo; veja "Plano e uso".
- 403 quota_exceeded: limite do plano atingido.
- 403 account_blocked: a conta foi bloqueada; fale com o suporte, repetir não adianta.
- 429 rate_limited: pedidos demais; espere o tempo indicado.

## Erros comuns da API: dados e envio

- 400 bad_request ou validation_failed (422): campo errado ou faltando; a mensagem diz qual.
- 404 not_found: o item não existe nessa conta.
- 409 outside_send_window: fora do horário de envio de disparos.
- 409 messaging_limit_exceeded: público maior que o limite de 24 horas do número na Meta.
- 409 not_configured: agente de IA não configurado.
- 409 duplicate_content: documento idêntico já está na base.
- 502 provider_error: o provedor de IA recusou (chave ou saldo).
- 500 internal: falha no servidor; se repetir, fale com o suporte.

## O que a API pública não faz

A API pública não cria nem revoga chaves de API, não convida nem remove membros, não muda plano nem cobrança, não exclui a conta, não conecta números de WhatsApp, não cria modelos de mensagem, não cria nem move negócios do funil e não atribui nem fecha conversas. Também não cria etiquetas ou campos personalizados soltos: etiquetas novas são criadas ao etiquetar um contato. Para essas tarefas, use as telas do sistema.

## Onde está a documentação completa da API

A documentação completa, com todos os campos, exemplos e códigos de erro, é a documentação técnica da API pública do ZAP CRM BR, com especificação OpenAPI também em português. Ela é publicada junto ao projeto e à instalação. O assistente não informa endereços: peça o link ao suporte ou ao seu desenvolvedor. Para testar com segurança, comece por GET /api/v1/me e use uma chave só com permissões de leitura.
