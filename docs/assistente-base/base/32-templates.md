# Templates: modelos de mensagem do WhatsApp oficial

## O que é um template e quando ele é obrigatório

Template, ou modelo de mensagem, é um texto aprovado previamente pela Meta. Ele é obrigatório no WhatsApp oficial para falar com um contato fora da janela de 24 horas (quando o contato não escreveu nas últimas 24 horas) e para todo disparo em massa. Dentro da janela, você pode escrever texto livre na Caixa de entrada.

O canal WhatsApp QRCode não usa templates. Palavras que o cliente usa: modelo, mensagem aprovada, HSM, mensagem de campanha.

## Onde ficam os templates e quem pode gerenciar

Os templates ficam em "Configurações" → "Templates", na tela "Templates de mensagem". Nela estão os botões "Sincronizar da Meta" e "Novo template".

Só o Proprietário e o Admin têm permissão para gerenciar templates: criar, editar, excluir e sincronizar. Atendente e Visualizador só consultam a lista, com o aviso "Apenas proprietários e administradores podem criar, sincronizar, editar ou excluir templates." O Atendente pode enviar templates aprovados pela Caixa de entrada.

Antes de tudo, é preciso ter um número do WhatsApp oficial conectado com o ID da conta do WhatsApp Business.

## Como criar um template novo

1. Abra "Configurações" → "Templates" e clique em "Novo template".
2. Preencha "Nome do template", "Categoria" e "Idioma".
3. Escolha o "Cabeçalho" (opcional).
4. Escreva o "Texto do corpo" e, se houver variáveis, os "Valores de exemplo".
5. Se quiser, preencha o "Rodapé (opcional)" e os botões.
6. Clique em "Enviar para aprovação".

A tela avisa que o template foi enviado à Meta e que o tempo típico de revisão é de 24 horas. O status muda automaticamente quando a Meta responde.

## Regras para o nome do template

O "Nome do template" aceita só letras minúsculas, números e sublinhado, por exemplo confirmacao_pedido. A tela corrige sozinha maiúsculas, espaços e acentos e mostra o aviso "Ajustamos automaticamente". Sem nome, aparece "Informe um nome para o template."

Depois que o template existe na Meta, o nome e o idioma ficam fixos: para mudar, crie outro template. O mesmo nome pode existir em idiomas diferentes, cada um com sua própria aprovação. Não use em "Novo template" o nome de um template já existente no mesmo idioma: se a Meta recusar, o cartão atual pode virar "Rascunho". Nesse caso, clique em "Sincronizar da Meta".

## Categorias de template: Marketing, Utility e Authentication

A "Categoria" tem três opções, mostradas em inglês: Marketing, Utility e Authentication. Marketing é a opção inicial. Em geral, Marketing serve para ofertas e campanhas, e Utility para avisos sobre um pedido ou atendimento já em andamento. Quem classifica e aprova é a Meta, e o custo por mensagem é definido por ela.

Authentication não pode ser criada no ZAP CRM BR: a tela mostra um aviso e bloqueia o envio. Crie no gerenciador do WhatsApp da Meta e use "Sincronizar da Meta".

## Idioma do template

O campo "Idioma" usa o código da Meta. O padrão é pt_BR (português do Brasil). Há sugestões como pt_PT, en_US, en e es. O código precisa ser exatamente o da Meta: en_US e en são idiomas diferentes para ela.

Se o código for diferente do cadastrado na Meta, o envio falha com um erro dizendo que o nome do template não existe naquela tradução. Nesse caso, sincronize e confira o idioma no cartão do template.

## Variáveis no corpo do template

No "Texto do corpo", use {{1}}, {{2}} e assim por diante para os trechos que mudam, como o nome do cliente. O texto tem no máximo 1024 caracteres.

As variáveis precisam começar em {{1}} e seguir em ordem, sem pular. Para cada uma, preencha em "Valores de exemplo" um exemplo real, que a Meta usa na revisão. Se faltar exemplo, o envio para aprovação é recusado. O rodapé, com até 60 caracteres, não aceita variáveis.

## Cabeçalho de texto, imagem, vídeo ou documento

O "Cabeçalho" pode ser Nenhum, Texto, Imagem, Vídeo ou Documento.

- Texto: até 60 caracteres, com no máximo uma variável e um exemplo.
- Imagem: "Enviar imagem" (JPEG ou PNG, até 5 MB) ou link público HTTPS.
- Vídeo: link público HTTPS, sem botão de envio de arquivo.
- Documento: link público HTTPS de um PDF.

Os links precisam continuar acessíveis depois do envio. Recomenda-se imagem a partir de 800×418 pixels, vídeo MP4 até 16 MB e PDF até 100 MB.

## Erros ao enviar a imagem do cabeçalho

- "A imagem do cabeçalho deve ser JPEG ou PNG.": converta o arquivo.
- Aviso de que a imagem passa do limite de 5 MB da Meta: reduza o tamanho.
- "Falha no envio.": tente de novo.
- "Não foi possível carregar a prévia da imagem. Confira o link ou envie a imagem de novo.": o link não é público ou o arquivo sumiu.
- "O arquivo do cabeçalho é de outra conta. Envie o arquivo de novo.": envie a imagem pela própria tela.

Se o envio do template falhar por causa do cabeçalho com "Unsupported post request", confira o "App ID" do número.

## Botões do template: tipos e limites

Em "Botões (opcional)", use "Adicionar botão". São até 10 botões:

- "Resposta rápida": o contato toca e responde com o texto do botão.
- "URL": abre um link; no máximo 2. Pode ter uma variável {{1}} no fim, com exemplo.
- "Telefone": liga para um número; no máximo 1.
- "Copiar código": copia um código; no máximo 1, com texto fixo em inglês e exemplo obrigatório.

O texto do botão tem até 25 caracteres. Botões de resposta rápida devem vir antes dos demais.

## Como sincronizar templates da Meta

Use "Sincronizar da Meta" para trazer templates criados no gerenciador do WhatsApp da Meta, atualizar status e trazer mudanças feitas lá.

1. Abra "Configurações" → "Templates".
2. Se você tiver mais de uma conta do WhatsApp Business, escolha em "Conta do WhatsApp Business".
3. Clique em "Sincronizar da Meta".

A tela informa quantos templates foram sincronizados, novos e atualizados. A sincronização não apaga templates que existam só no ZAP CRM BR.

## Meus templates sumiram ou a lista está vazia

Sintoma: a tela "Templates de mensagem" mostra "Ainda sem templates.", mas há templates na conta.

Causa: a lista mostra os templates que o seu usuário criou ou sincronizou por último. Templates criados ou sincronizados por outra pessoa da conta podem não aparecer para você, mesmo continuando disponíveis para envio. Depois que alguém sincroniza, eles passam para a lista dessa pessoa.

Como resolver:

1. Se você é Proprietário ou Admin, clique em "Sincronizar da Meta". Atendente e Visualizador não sincronizam; os templates aprovados aparecem para quem envia pela Caixa de entrada.
2. Se você usa mais de um número, escolha antes a conta do WhatsApp Business certa.

Para enviar, a Caixa de entrada e os disparos mostram os templates aprovados da conta.

## O que significa cada status de template

- "Rascunho": salvo no ZAP CRM BR, mas a Meta não aceitou o envio.
- "Pendente": em revisão na Meta.
- "Aprovado": pode ser usado em envios e disparos.
- "Rejeitado": a Meta recusou; o motivo aparece em vermelho no cartão.
- "Pausado": a Meta suspendeu o envio; veja o selo de qualidade.
- "Desativado": a Meta desativou o template.
- "Em recurso": há um recurso em análise na Meta.
- "Exclusão pendente": a Meta está excluindo o template.

Só "Aprovado" pode ser enviado. O cartão pode mostrar um selo de qualidade GREEN, YELLOW ou RED (verde, amarelo, vermelho).

## Template rejeitado: o que fazer

Sintoma: o cartão mostra "Rejeitado" e um quadro vermelho com o motivo informado pela Meta, geralmente em inglês.

Como resolver:

1. Leia o motivo no quadro vermelho.
2. Clique em "Reenviar".
3. Ajuste o texto, os exemplos ou os botões conforme o motivo.
4. Clique em "Salvar e reenviar".

O template volta para revisão. O ZAP CRM BR não sabe o motivo além do que a Meta informa: se ele não for claro, consulte as políticas de templates da Meta ou o gerenciador do WhatsApp.

Também perguntam: meu modelo foi recusado ou reprovado, por quê?

## Template pendente há muito tempo

Sintoma: o template continua "Pendente".

A revisão costuma levar até 24 horas. Como resolver:

1. Espere o prazo.
2. Clique em "Sincronizar da Meta" para atualizar o status.
3. Confira o mesmo template no gerenciador do WhatsApp da Meta.

Se o status não mudar sozinho, pode faltar inscrever, no app da Meta, o campo de webhook message_template_status_update. Sem ele, o status só atualiza com a sincronização. Depois de muito tempo, fale com o suporte.

## Template pausado ou desativado

"Pausado": a Meta suspendeu temporariamente o envio do template. Você pode usar "Reenviar" para ajustar o texto e mandar de novo para revisão. Antes de reenviar, revise o público e o conteúdo para reduzir bloqueios e reclamações.

"Desativado": a Meta desativou o template e o cartão não tem botão para editar. O caminho mais simples é criar um template novo, com outro nome e texto revisado. Em qualquer caso, disparos com um template que não está aprovado falham.

## Como editar um template aprovado

1. Em "Configurações" → "Templates", no cartão "Aprovado", clique em "Editar".
2. Altere o conteúdo. Nome e idioma não mudam.
3. Clique em "Salvar e reenviar".

Atenção: editar faz a Meta revisar de novo e o status volta para "Pendente". Enquanto isso, o template não pode ser usado, inclusive em disparos agendados. A Meta costuma revisar em até 24 horas. Se precisar manter o atual no ar, crie um template com outro nome.

## Template em Rascunho com erro

Sintoma: o template aparece como "Rascunho", com um texto de erro em vermelho, e só tem a lixeira.

Causa: o envio para a Meta falhou, por exemplo por texto, exemplo ou botão fora das regras, ou credencial do número inválida.

Como resolver:

1. Leia o erro no cartão.
2. Clique em "Novo template" e preencha de novo, com o mesmo nome e o mesmo idioma, já corrigido. Isso substitui o rascunho.
3. Ou exclua o rascunho pela lixeira e crie outro.

## Como excluir um template

1. No cartão do template, clique no ícone de lixeira.
2. Leia o aviso "Excluir template?" e clique em "Excluir".

Se o template já foi enviado à Meta, ele é excluído da Meta e do ZAP CRM BR, disparos ativos que o usam passam a falhar no próximo envio e não dá para desfazer. Um rascunho é excluído só no ZAP CRM BR. O template hello_world, marcado "Amostra da Meta", não pode ser editado nem excluído. Outros idiomas do mesmo nome são mantidos.

## Template de outra conta do WhatsApp Business

Sintoma: um template aparece apagado, ou não aparece na hora de enviar.

Causa: o template pertence à conta do WhatsApp Business (WABA) de um número, e só os números dessa conta podem usá-lo. O cartão explica: "Este template pertence a outra conta do WhatsApp Business — o número selecionado não pode usá-lo."

Como resolver: envie pelo número da mesma conta, ou crie o template na outra conta. Se aparecer "Sem conta do WhatsApp Business", clique em "Sincronizar da Meta".

## Como enviar um template para um contato

1. Na "Caixa de entrada", abra a conversa. Se passaram 24 horas, o campo de texto avisa: "Sessão de 24 horas expirada. Use um template para reengajar."
2. Clique em "Enviar template".
3. Escolha um template aprovado.
4. Preencha as variáveis e confira a "Pré-visualização".
5. Clique em "Enviar template".

Atenção: template sem nenhuma variável é enviado assim que você clica nele, sem prévia nem confirmação. Só aparecem templates aprovados da conta do número daquela conversa. O Visualizador não envia.

## Nenhum template aprovado para escolher

Sintoma: ao enviar, aparece "Nenhum template aprovado".

Como resolver:

1. Em "Configurações" → "Templates", verifique se há template "Aprovado".
2. Se foi criado na Meta, clique em "Sincronizar da Meta".
3. Confira se o template é da mesma conta do WhatsApp Business do número da conversa.
4. Se está "Pendente", espere a aprovação.

Se não houver nenhum, um Proprietário ou Admin precisa criar o primeiro, com "Novo template".

## Erros ao criar ou sincronizar template

As mensagens do servidor aparecem em inglês:

- "WhatsApp not configured": conecte o número oficial em "Configurações" → "WhatsApp".
- aviso de que falta o ID da WABA: preencha o ID da conta do WhatsApp Business no número e salve.
- "Body variables must be contiguous": as variáveis não estão em ordem.
- "Meta rate limit hit": mais de 100 templates criados em uma hora; tente depois.
- "Sync from Meta" no fim de um aviso: use "Sincronizar da Meta".

Se o erro persistir, envie o texto exato ao suporte.
