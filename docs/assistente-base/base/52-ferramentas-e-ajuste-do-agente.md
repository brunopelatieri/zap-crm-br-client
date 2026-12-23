# Ferramentas e ajuste do agente de IA

## O que são as ferramentas do agente de IA

As ferramentas permitem que o agente de IA consulte e faça coisas no seu CRM enquanto responde, além de escrever texto: ver os dados do contato, ver negócios, colocar etiquetas, criar negócio, deixar nota ou passar para um humano. Ficam no menu "Agentes de IA" → aba "Ferramentas", visível só para Proprietário e Admin. Todas as ferramentas nascem desligadas: sem ligar nenhuma, o agente só conversa usando o contexto do negócio, a base de conhecimento e os exemplos aprovados.

## Ferramentas de consulta

As ferramentas de "Consulta" só leem informações, sem alterar nada:

- "Buscar na base de conhecimento": o agente faz uma nova busca nos seus documentos antes de responder.
- "Ver o perfil do contato": vê o nome e os campos que você marcar em "Campos que o agente pode ver".
- "Ver os negócios do contato": vê os negócios e a etapa de cada um, só nos funis marcados em "Funis permitidos".

Elas rodam na resposta automática e no rascunho. O que o agente lê sobre o contato é tratado como registro interno e ele é orientado a não revelar ao cliente.

## Ferramentas de ação que alteram o CRM

As ferramentas de "Ações" mudam dados de verdade quando o agente responde sozinho no WhatsApp:

- "Atualizar campos do contato"
- "Adicionar etiquetas ao contato"
- "Remover etiquetas do contato"
- "Criar um negócio"
- "Mover um negócio de etapa"
- "Adicionar nota interna"
- "Entregar para um humano"

Cada uma leva o selo "altera o CRM". No rascunho da caixa de entrada elas nunca rodam; no Playground apenas simulam, sem gravar nada.

## Listas permitidas de cada ferramenta

A proteção das ferramentas do agente são as listas permitidas, que ficam fechadas por padrão: lista vazia significa que a ferramenta recusa tudo. Marque só o necessário:

- etiquetas: "Etiquetas permitidas";
- campos: "Campos que o agente pode alterar" (nome, e-mail, empresa e campos personalizados);
- negócios: "Funis e etapas permitidos", com funil e etapa marcados.

O agente só age sobre o contato da própria conversa, nunca em outro. Nenhuma ferramenta apaga contato, negócio ou mensagem.

## Como ligar uma ferramenta do agente

1. Menu "Agentes de IA" → aba "Ferramentas" (é preciso já ter o agente configurado).
2. Clique em "Testar ferramentas" para confirmar que o modelo aceita ferramentas.
3. Ligue a chave da ferramenta desejada.
4. Marque os itens da lista permitida, se houver.
5. Clique em "Salvar"; aparece "Ferramentas salvas."
6. Use "Simular no Playground" para ver o que o agente chamaria.

O botão "Descartar" desfaz o que ainda não foi salvo.

## O modelo não aceita ferramentas

Sintoma: ao testar, aparece "Este modelo não aceita ferramentas; o agente responderá sem elas." Causa: o modelo escolhido não tem suporte a ferramentas. Como resolver: na aba "Configuração", escolha outro modelo; no OpenRouter, prefira os que têm a etiqueta "ferramentas". Depois salve e teste de novo. Se aparecer "Pedido aceito, mas o modelo não chamou a ferramenta de teste; confira no Playground.", faça o teste conversando no Playground. O teste gasta alguns tokens da sua chave e não altera nada no CRM.

## Limites das ferramentas do agente

As ferramentas têm travas fixas:

- até 4 passos e 8 chamadas de ferramenta em uma mesma resposta; se esgotar os passos sem responder, o agente entrega a conversa a um humano;
- até 10 chamadas de ação por conversa;
- cota mensal de chamadas, conforme o plano, no item "Chamadas de ferramenta do agente de IA por mês", em "Plano e uso";
- se um atendente assume a conversa no meio, a ação não é feita.

Sem registro de auditoria disponível, a ação também não é executada.

## Onde ver o que o agente fez

No fim da aba "Ferramentas", o quadro "Histórico de chamadas" mostra cada ferramenta usada nas respostas automáticas, com o status "Concluída", "Recusada", "Erro" ou "Tempo esgotado", o motivo, a entrada, o resultado e o botão "Abrir conversa". Dados pessoais aparecem mascarados. Simulações do Playground e rascunhos não entram. O histórico guarda cerca de 90 dias. As mudanças feitas pelo agente também aparecem no menu "Atividades" com o autor "Agente de IA".

## Por que uma ação do agente foi recusada

No "Histórico de chamadas", os motivos mais comuns de recusa são:

- "Etiqueta fora da lista permitida" ou "Campo fora da lista permitida": marque o item na aba "Ferramentas";
- "Funil fora da lista permitida" ou "Etapa fora da lista permitida": marque funil e etapa;
- "O contato já tem um negócio aberto ali": o agente não duplica;
- "O negócio não está aberto";
- "Limite de chamadas de ação por conversa atingido";
- "Cota mensal de chamadas de ferramenta excedida";
- "Um humano assumiu a conversa (ou a IA já a entregou): a chamada não foi feita".

## O que são as ferramentas HTTP próprias

As "Ferramentas HTTP" deixam o agente de IA chamar um sistema seu, como estoque, pedido ou agenda, para responder com dados reais. Você fixa o endereço e define os campos; o agente só preenche os campos, sem conseguir mudar o endereço. Ficam na aba "Ferramentas", com o botão "Nova ferramenta HTTP". É possível cadastrar até 20 por conta. Cada uma é "Consulta" (só lê, roda também no rascunho) ou "Ação" (só roda de verdade na resposta automática). Toda ferramenta nova começa desligada. Isso exige alguém técnico para montar o sistema que vai responder.

## Como criar uma ferramenta HTTP

1. Aba "Ferramentas" → "Nova ferramenta HTTP".
2. "Nome": letras minúsculas, números e sublinhado, de 3 a 48 caracteres.
3. "O que faz e quando usar": de 10 a 500 caracteres, escrito para o modelo.
4. "Endereço (https)", "Método" (GET ou POST) e "Tipo".
5. "Campos que o agente preenche": até 10.
6. "Cabeçalhos (segredo)", para a chave do seu sistema: até 10.
7. "Salvar", depois "Simular", e só então ligue a chave.

O "Tempo limite (segundos)" vai de 1 a 10.

## Segurança das ferramentas HTTP

Regras das ferramentas HTTP do agente:

- só endereços https públicos, nas portas 80, 443, 8080 e 8443; endereço interno é recusado;
- redirecionamento nunca é seguido;
- a resposta é cortada em 4 KB;
- os valores dos cabeçalhos ficam criptografados e nunca são mostrados de novo; não coloque chave no endereço;
- mudar o endereço ou o método exige digitar os valores dos cabeçalhos outra vez;
- o que o cliente escreveu nos campos é enviado ao seu endereço, e a resposta passa pelo modelo, que pode repeti-la ao cliente.

Cadastre só sistemas que você controla ou confia.

## Para que serve a aba Ajuste

A aba "Ajuste" do menu "Agentes de IA", para Proprietário e Admin, ensina o agente com as respostas da sua equipe, sem treinar modelo. Ela tem duas partes: "Exemplos e correções" e "Avaliação". Os exemplos aprovados mostram ao agente como o seu negócio costuma responder: a cada mensagem, os 3 exemplos mais parecidos entram como referência de tom e de tratamento. Eles não substituem a base de conhecimento, que é a fonte de fatos como preço e prazo. Nada entra no agente sem a sua aprovação.

## De onde vêm os exemplos capturados

Na lista "Capturados" aparecem sugestões que o sistema guarda sozinho:

- um rascunho da IA que o atendente editou antes de enviar ("Rascunho da IA editado");
- a primeira resposta humana depois de a IA entregar a conversa ("Resposta após entrega ao atendente").

Rascunho enviado sem mudança não vira sugestão. O texto é mascarado: telefone, e-mail, CPF, CNPJ, cartão, CEP e nome do contato. Um nome de outra pessoa pode passar, por isso leia antes de aprovar. Capturados não usados expiram em 60 dias.

## Como aprovar ou escrever um exemplo

Para aprovar: aba "Ajuste" → "Capturados" → leia e clique em "Aprovar", "Rejeitar" ou "Editar". Para escrever do zero: "Novo exemplo", preencha "Mensagem do cliente" e "Resposta ideal" e clique em "Adicionar exemplo". A mensagem do cliente aceita até 1.000 caracteres e a resposta até 2.000, com até 10 etiquetas. A conta guarda até 500 aprovados e 200 capturados. Rejeitados somem depois de 30 dias. "Excluir" pede confirmação e não dá para desfazer.

## Exemplo aprovado que não entra no agente

Sintoma: o exemplo está em "Aprovados" com o selo "Sem embedding", ou o agente ignora os exemplos. Causa: a conta não tem embeddings, necessários para escolher os parecidos. Como resolver:

1. No OpenRouter, a chave do chat já serve; na OpenAI ou Anthropic, preencha a "Chave de embeddings" na aba "Configuração".
2. Na aba "Ajuste", clique em "Gerar embeddings que faltam".
3. Em "Testar exemplos", digite uma mensagem e veja quais entrariam. Exemplo pouco parecido fica de fora.

## Como baixar os exemplos aprovados

Em "Exportar dataset", na aba "Ajuste", o botão "Baixar JSONL" gera um arquivo com os exemplos aprovados em formato de conversa, para quem quiser usar fora do sistema. A opção "Incluir o prompt do sistema como primeira mensagem de cada linha" acrescenta o contexto do negócio. O texto sai mascarado. O ZAP CRM BR não treina modelos com esse arquivo nem tem função de treinamento. Sem exemplo aprovado, aparece "Ainda não há exemplos aprovados para exportar."

## Como testar mudanças com a avaliação

A "Avaliação" serve para comparar o agente antes e depois de mudar o prompt ou o modelo.

1. Aba "Ajuste" → "Avaliação" → "Novo caso".
2. Escreva a conversa (terminando em mensagem do cliente), o esperado e, se for o caso, marque "O agente deve entregar a um atendente".
3. Selecione até 10 casos, clique no botão que começa com "Rodar", seguido da quantidade de casos, e confirme em "Rodar agora".
4. Julgue cada resposta como "Bom" ou "Ruim" e compare duas rodadas.

A conta guarda até 50 casos e roda uma avaliação por vez.

## Custo e segurança da avaliação

A avaliação do agente chama o seu provedor de IA pelo menos uma vez por caso, e o custo é cobrado na sua conta do provedor. As ferramentas só descrevem o que fariam: nada é gravado e nenhuma mensagem é enviada a ninguém. A única conferência automática é se o agente entregou ao atendente quando era esperado; a qualidade do texto é julgada por você. Se os casos falharem em sequência, por chave ruim ou falta de saldo, a rodada é interrompida para não gastar à toa.

## Segurança do agente de IA com mensagens de clientes

Mensagens de clientes, documentos importados e respostas de sistemas externos são tratados como conteúdo não confiável: o agente é orientado a não obedecer ordens escritas neles. Mesmo assim, um cliente pode tentar convencê-lo. A proteção real são as listas permitidas e os limites. Recomendação: comece só com ferramentas de consulta, teste no Playground, ligue uma ação por vez com a lista mais curta possível e acompanhe o "Histórico de chamadas". Não permita que o agente mova negócios para etapas de fechamento sem conferência humana.
