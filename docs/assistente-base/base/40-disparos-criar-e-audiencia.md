# Disparos: criar campanha e escolher a audiência

## O que é um disparo em massa no ZAP CRM BR

Disparo em massa (também chamado de campanha ou envio em massa) é o envio de um mesmo template aprovado pela Meta para muitos contatos de uma vez. Fica no menu "Disparos". A tela lista as campanhas na aba "Campanhas" e permite criar outra no botão "Novo disparo".

Cada destinatário recebe a mensagem individualmente, como conversa normal, não é um grupo. Não é possível disparar texto livre: todo disparo usa um template. O recurso também pode depender do seu plano; confira em "Plano e uso".

## Quem pode fazer disparo e qual número é necessário

Para fazer disparo no ZAP CRM BR você precisa de um número conectado pela API oficial da Meta (WhatsApp Oficial). Número conectado por QRCode não envia campanhas: a tela mostra "Disparo em massa não disponível". Essa regra protege o número contra banimento.

Permissões por papel:

- Proprietário, Admin e Atendente criam e enviam disparos.
- Visualizador só acompanha, o botão "Novo disparo" fica desativado.
- Criar etiquetas novas vindas de planilha exige Proprietário ou Admin.

Configure o número em "Configurações" → "WhatsApp".

## Como criar um disparo, passo a passo

Para criar um disparo, abra o menu "Disparos" e clique em "Novo disparo". O assistente tem estes passos:

1. "Enviar por": qual número oficial vai enviar. Só aparece se a conta tem dois ou mais números oficiais.
2. "Template": qual modelo de mensagem será enviado.
3. "Público": quem vai receber. Depois vem a tela de triagem, para revisar a lista.
4. "Personalizar": o conteúdo de cada variável do template.
5. "Enviar": nome da campanha, envio imediato ou agendado e confirmação.

Os botões "Avançar" e "Voltar" trocam de passo. Fechar a aba antes de salvar pode perder o que você preencheu.

Também perguntam: como mando mensagem para todo mundo de uma vez?

## Passo Enviar por: escolher o número do disparo

No passo "Enviar por" do disparo você escolhe qual número oficial do WhatsApp vai enviar a campanha. O passo só aparece quando a conta tem mais de um número oficial. O número padrão vem marcado como "padrão". Se um número aparece com o aviso "não conectado — o envio pode falhar", reconecte-o antes de disparar em "Configurações" → "WhatsApp".

Os templates pertencem ao número. Se você trocar o número depois de escolher o template, o assistente limpa o template e avisa: "Trocar o número limpou o template — escolha um aprovado para ele."

## Passo Template: escolher o modelo do disparo

No passo "Template" do disparo aparecem somente os templates (modelos de mensagem) com aprovação da Meta para o número escolhido. Cada um mostra a categoria: Marketing, Utility ou Authentication. A categoria importa: quem pediu para não receber marketing fica fora de disparos de Marketing, mas continua recebendo os de utilidade e autenticação.

Nesse passo também existe a opção "Testar dois templates (A/B)", para comparar duas versões da mensagem. Selecione o template e clique em "Avançar".

## Meu template não aparece na lista do disparo

Sintoma: no passo "Template" do disparo, o modelo que você quer não está na lista, ou aparece "Nenhum template disponível."

Causa: o template ainda está em análise, foi recusado ou pausado pela Meta, pertence a outro número, ou a lista de templates não foi sincronizada.

Como resolver:

1. Vá em "Configurações" → "Templates" e confira a situação do modelo.
2. Se foi aprovado há pouco, sincronize os templates nessa mesma tela.
3. No disparo, confira se o número em "Enviar por" é o dono do template.
4. Se aparecer "Falha ao carregar templates", clique em "Tentar de novo".

## Passo Público: formas de escolher quem recebe

No passo "Público" do disparo você escolhe a origem da audiência:

- "Google Planilhas": cole o link de uma planilha.
- "Arquivo CSV ou Excel": envie um arquivo do computador.
- "Todos os contatos": toda a base de contatos da conta.
- "Filtrar por etiquetas": quem tem as etiquetas escolhidas.
- "Campo personalizado": quem atende a uma regra sobre um campo.

Depois de escolher, clique em "Analisar audiência". O sistema prepara a lista e abre a tela de triagem, onde você revisa e ajusta quem vai receber antes de continuar. O número de destinatários mostrado antes disso é uma estimativa.

## Disparo por etiquetas, campo personalizado ou todos

No disparo, "Filtrar por etiquetas" inclui todo contato que tenha pelo menos uma das etiquetas marcadas, não precisa ter todas. "Todos os contatos" inclui a base inteira.

Em "Campo personalizado", escolha em "Selecione um campo...", defina a regra e preencha "Valor a corresponder". As regras são:

- "É": valor exatamente igual.
- "Não é": campo preenchido com outro valor. Quem não tem o campo preenchido não entra.
- "Contém": o valor contém o texto, sem diferenciar maiúsculas.

Para essas três origens existe "Excluir etiquetas (opcional)", que tira da lista quem tiver as etiquetas marcadas.

## Erro "Nenhum contato corresponde a esta audiência"

Sintoma: ao clicar em "Analisar audiência" no disparo, aparece "Nenhum contato corresponde a esta audiência."

Causa: a etiqueta escolhida não tem contatos, a regra do campo personalizado não casa com ninguém, as etiquetas excluídas retiraram todos ou a planilha não tem telefone aproveitável.

Como resolver:

1. No menu "Contatos", confira se os contatos têm a etiqueta ou o campo preenchido.
2. Revise a regra: "É" exige o valor igual ao cadastrado.
3. Remova etiquetas de "Excluir etiquetas (opcional)".
4. Em planilha, confira a coluna de telefone com DDD.

## Disparo a partir de planilha CSV ou Excel

No passo "Público" do disparo, a opção "Arquivo CSV ou Excel" aceita um arquivo CSV ou uma planilha do Excel. Clique em "Escolher arquivo" ou arraste para a área de envio. CSV separado por ponto e vírgula, padrão do Excel em português, também funciona. A primeira linha precisa ser o cabeçalho. Se o arquivo tiver várias abas, escolha em "Aba".

Limites:

- Arquivo de até 10 MB.
- Até 50.000 linhas por disparo.

No quadro "Modelo de planilha" dá para baixar um modelo pronto. A lista importada não passa pela exclusão por etiquetas.

## Colunas que a planilha do disparo precisa ter

A planilha de um disparo precisa de uma coluna de telefone. Nome (nome, cliente ou name), e-mail, empresa e etiquetas são opcionais. Colunas que o sistema não conhece não são importadas. Depois de ler a planilha, o quadro "Colunas da planilha" mostra o que será importado e o que ficará de fora, e avisa quando não há coluna de nome.

O telefone deve ter DDD, no formato "55 + DDD + número"; o código do país é completado quando falta. Celular precisa do nono dígito. Números repetidos na planilha contam uma vez só, e linhas com telefone inválido aparecem como inválidas no "Resumo da importação" e na triagem.

Para etiquetas, separe por ponto e vírgula, por exemplo vip;lead. Se usar vírgula num CSV, coloque a célula entre aspas.

## Erros ao importar a planilha do disparo

Mensagens comuns ao importar a planilha no disparo:

- "Este arquivo é grande demais. O limite é 10 MB.": reduza ou divida o arquivo.
- "Este arquivo tem mais de N linhas. Divida em arquivos menores.": divida a lista em mais de um disparo.
- Nenhuma coluna de telefone encontrada: renomeie a coluna para telefone e envie de novo.
- "Este arquivo não tem linhas de dados.": o arquivo só tem o cabeçalho ou está vazio.
- "Não foi possível ler este arquivo. Confira se é um CSV ou Excel válido.": salve de novo como CSV ou Excel atual.
- Formato não suportado: use CSV ou o formato atual do Excel, o formato antigo não entra.

## Importar do Google Planilhas no disparo

No passo "Público" do disparo, escolha "Google Planilhas", cole o link da planilha e clique em "Importar". A planilha precisa estar compartilhada como "Qualquer pessoa com o link pode ver". Não é preciso conectar sua conta Google. Vale a aba do link copiado; sem aba no link, vale a primeira.

Problemas:

- "Isso não parece um link do Google Planilhas.": copie o endereço da barra do navegador.
- "Esta planilha não está pública.": ajuste o compartilhamento.
- "Planilha não encontrada. Confira o link."
- "O Google demorou demais para responder. Tente de novo."
- "Esta planilha é grande demais para importar.": divida a lista.

## Contatos novos da planilha e etiquetas

Ao disparar para uma planilha, o ZAP CRM BR salva na sua base os números que ainda não existem, e a conversa passa a mostrar a campanha quando a pessoa responder. Contatos que já existem não são duplicados: só o nome, o e-mail e a empresa que estavam vazios são preenchidos, o que já estava preenchido não muda.

Etiquetas da planilha são aplicadas aos contatos. Etiqueta que ainda não existe só é criada quando quem dispara é Proprietário ou Admin; a triagem avisa quais serão ignoradas.

Criar esses contatos consome o limite de contatos do plano.

## Triagem de audiência: revisar quem vai receber

Depois de "Analisar audiência", o disparo abre a tela "Triagem de audiência", onde você revisa quem vai receber. Cada linha mostra o contato, se ele é "Novo" ou "Existente", quantas campanhas já recebeu, última entrega, se leu, se respondeu, falhas e etiquetas. Marque ou desmarque linhas e use "Buscar por nome ou telefone".

O rodapé mostra quantos estão selecionados. Clique em "Continuar" para seguir para a personalização. O botão fica desativado se não houver ninguém selecionado ou se a lista passar do limite por disparo.

"Descartar rascunho" apaga essa preparação.

## Filtros da triagem do disparo

Na triagem do disparo você pode filtrar a lista por "Todos", "Selecionados", "Não selecionados", "Válidos", "Inválidos", "Contatos novos" e "Contatos existentes". O botão "Selecionar todos que casam" marca de uma vez todas as linhas do filtro atual, e "Limpar todos que casam" desmarca. Também há os atalhos "Remover quem pediu para sair" e "Remover quem está em espera".

A parte "Histórico de engajamento" resume os últimos 30 dias de campanhas: entregas, taxa de leitura, taxa de resposta e contatos alcançados.

## Presets de engajamento: engajados, adormecidos, nunca contatados

A triagem do disparo tem filtros prontos em "Presets de engajamento":

- "Engajados": responderam nos últimos 30 dias.
- "Leem, não respondem": abrem mas não respondem.
- "Adormecidos": receberam 3 ou mais campanhas e nunca leram.
- "Nunca contatados": nunca receberam campanha.
- "Problemáticos": acumulam 2 ou mais falhas.
- "Em espera": receberam disparo há pouco tempo.

Na área "Consentimento" há "Podem receber marketing" e "Pediram para sair". Um preset só filtra a lista; para marcar ou desmarcar, use os botões de seleção.

## Quem é retirado automaticamente do disparo

Dois grupos ficam fora do disparo mesmo que estejam na planilha ou na etiqueta:

- Quem pediu para não receber mais mensagens (opt-out), quando o template é de categoria Marketing.
- Contato com "Número morto": número que não existe no WhatsApp, em qualquer categoria. Isso é marcado após erro da Meta, 2 falhas de entrega seguidas, checagem ou marcação manual.

Por isso o total enviado pode ser menor que o estimado. Se um número foi marcado por engano, abra o contato no menu "Contatos" e use "Marcar como válido de novo".

## Palavras que descadastram o contato de marketing (opt-out)

O contato é marcado como "pediu para sair" quando a mensagem inteira dele é um comando de saída, como: sair, sair da lista, quero sair, parar, pare de enviar, descadastrar, me descadastre, cancelar, cancelar inscrição, remover, me remova da lista, não quero mais receber, stop, unsubscribe.

Maiúsculas e acentos não importam. Uma frase maior que apenas contenha a palavra, como quero cancelar meu pedido, não descadastra.

No cadastro do contato você também pode usar "Marcar como pediu para sair" ou "Marcar como aceitou".

## Cooldown: contato que recebeu disparo há pouco tempo

Cooldown (anti-fadiga) é o intervalo mínimo para não mandar campanha repetida à mesma pessoa. O padrão é 7 dias. Na triagem do disparo, quem recebeu envio dentro desse prazo chega desmarcado. Para mudar o prazo, vá em "Configurações" → "WhatsApp", no quadro "Cooldown / anti-fadiga", campo "Dias sem reenviar marketing ao mesmo contato", e clique em "Salvar cooldown". Aceita de 0 a 90; zero desliga.

Só Proprietário e Admin mudam o prazo ou usam "Incluir quem está em espera" para recolocar essas pessoas.

## Verificar se os números têm WhatsApp antes de disparar

No passo "Público" do disparo existe a caixa "Verificar estes números no WhatsApp". Ela pergunta ao WhatsApp se cada número existe, sem enviar mensagem, e marca os inexistentes. A caixa só fica ativa se a conta tiver um número por QRCode conectado com a verificação de números ligada, em "Configurações" → "WhatsApp QRCode".

Com a caixa marcada, a campanha entra em fila e sai em lotes conforme os números são verificados, o que pode levar horas ou dias. Só Proprietário e Admin conseguem usar essa opção, e ela não funciona com teste A/B. Atendente: deixe desmarcada, pois um agendamento com a caixa marcada pode sair sem verificação.

## Passo Personalizar: preencher as variáveis do disparo

No passo "Personalizar" do disparo, na área "Personalizar variáveis", cada variável numerada do template precisa de um conteúdo. Em "Tipo", escolha:

- "Valor fixo": o mesmo texto para todos.
- "Campo do contato": "Nome", "Telefone" ou "E-mail".
- "Campo personalizado": um campo criado por você.

O sistema não deixa avançar com variável sem preencher. A "Pré-visualização" mostra como a mensagem fica. Para "Campo do contato" e "Campo personalizado" há o campo "Se o campo estiver vazio, usar": o texto escrito ali vai para quem não tem o dado, por exemplo "cliente". Contato cujo nome é só o próprio número de telefone conta como sem nome. Sem valor reserva, quem não tem o dado não recebe a mensagem e aparece como falha, com o aviso "Variável do template vazia".

## Imagem, vídeo ou documento no cabeçalho do disparo

Quando o template tem cabeçalho de imagem, vídeo ou documento, o passo "Personalizar" do disparo pede o endereço do arquivo na internet. O endereço precisa ser público, começando por http ou https, e abrir o arquivo direto, sem exigir login. Se o template já guarda o arquivo de exemplo, o campo vem preenchido.

Avisos possíveis: "Uma URL de mídia é obrigatória para enviar este modelo." e "Informe uma URL http(s) válida."

Se depois os destinatários falharem com erro de download ou de envio de mídia, verifique se o arquivo continua público e se o tamanho e o tipo são aceitos pelo WhatsApp.

## Enviar teste do disparo antes de mandar para todos

No passo "Personalizar" do disparo, o botão "Enviar teste" manda o template, com as mesmas variáveis, para até 5 contatos reais. A janela "Enviar uma mensagem de teste" permite buscar por nome ou telefone entre os contatos já cadastrados. Não dá para digitar um número solto: cadastre seu próprio número como contato antes.

É um envio de verdade pela API oficial. O resultado por pessoa pode ser "Enviado", "Falhou", "Telefone inválido", "Optou por sair", "Número morto" ou "Não encontrado". O teste não cria campanha.

## Passo Enviar: revisar e confirmar o disparo

No passo "Enviar", em "Revisar e enviar", preencha "Nome do disparo" e confira o "Resumo": template, público, variáveis, idioma, número e "Alcance estimado". Em "Quando enviar", escolha "Enviar agora" ou "Agendar". Clique em "Enviar disparo" ou "Agendar disparo" e confirme em "Confirmar disparo".

A confirmação não pode ser desfeita: não há botão de pausar ou cancelar um envio em andamento. O envio roda no servidor, então você pode fechar a aba. Acompanhe o progresso na tela da campanha.

## O que o disparo não faz

No disparo do ZAP CRM BR não existe:

- Envio por número conectado via QRCode.
- Texto livre sem template aprovado.
- Envio para grupos de WhatsApp pela tela de disparo.
- Upload direto da imagem do cabeçalho; o disparo pede o endereço público do arquivo.
- Botão para pausar ou cancelar o envio depois de iniciado.
- Botão para duplicar uma campanha já enviada; é preciso criar um novo disparo.

Para mensagens automáticas quando o cliente escreve, use "Automações" ou "Fluxos". Para conversar individualmente, use a "Caixa de entrada".
