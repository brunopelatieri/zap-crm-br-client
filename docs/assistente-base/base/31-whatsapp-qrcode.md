# WhatsApp QRCode: conectar, reconectar e limites

## O que é o WhatsApp QRCode e onde fica

O WhatsApp QRCode é o canal não oficial do ZAP CRM BR: conecta um número lendo um QR Code com o celular, com a mesma tecnologia do WhatsApp Web. Não passa pela Meta e é independente do WhatsApp oficial. Fica em "Configurações" → "WhatsApp QRCode". Cada número conectado é uma instância, e cada instância aparece em um cartão com nome, status, telefone e botões.

Palavras que o cliente usa: conectar por QR, ler o código, número comum, WhatsApp normal, chip, aparelho conectado.

## Riscos do WhatsApp QRCode antes de conectar um número

O WhatsApp QRCode não é homologado pela Meta, e a própria tela avisa dos riscos:

- o número pode ser bloqueado ou banido a qualquer momento, sem aviso e sem recurso;
- não há garantia de disponibilidade nem suporte da Meta;
- atualizações do WhatsApp podem derrubar a conexão a qualquer momento.

Não use no número principal da empresa. O ZAP CRM BR não consegue recuperar um número banido pelo WhatsApp. Para um número de atendimento importante e para disparo em massa, use o WhatsApp oficial, em "Configurações" → "WhatsApp".

## Quem pode mexer no WhatsApp QRCode

No WhatsApp QRCode, somente o Proprietário e o Admin criam, conectam, desconectam, deslogam, editam e excluem instâncias, e ligam as opções "Verificar números" e "Importar contatos deste telefone".

O Atendente e o Visualizador abrem a tela e veem as instâncias, o status e o bloco "Limites em vigor", mas não veem os botões. Se não houver nenhuma instância, eles leem "Peça a um admin para conectar uma."

O Atendente usa normalmente, na Caixa de entrada, as conversas do número conectado. O Visualizador só lê.

## Como criar uma nova instância do WhatsApp QRCode

1. Abra "Configurações" → "WhatsApp QRCode".
2. Clique em "Nova instância".
3. Preencha o "Rótulo" (por exemplo Vendas ou Suporte). Ele só ajuda você a diferenciar os números e não aparece para os contatos. Tem no máximo 60 caracteres.
4. Clique em "Criar".
5. A janela "Conectar instância" abre em seguida, para ler o QR Code ou gerar o código de pareamento.

Se o botão "Nova instância" estiver apagado, o limite de instâncias foi atingido. Se ele não aparecer, o seu papel não é Proprietário nem Admin.

## Como conectar lendo o QR Code com o celular

1. Na janela "Conectar instância" (ou no botão "Conectar" do cartão), fique na aba "QR Code".
2. No celular, abra o WhatsApp e toque em "Aparelhos conectados" e em conectar um aparelho.
3. Aponte a câmera para o QR Code da tela.
4. Aguarde. Ao conectar, aparece "Instância conectada", a janela fecha e o cartão mostra "Conectado".

O QR Code vale 60 segundos (a tela conta "Expira em" e os segundos). Ao aparecer "QR Code expirado", clique em "Gerar novo QR Code". Se a instância já estiver ligada, aparece "Esta instância já está conectada".

## Como conectar com o código de pareamento

Use o código de pareamento quando não conseguir ler o QR Code, por exemplo quando o celular é o próprio aparelho em que você está.

1. Na janela "Conectar instância", abra a aba "Código de pareamento".
2. Em "Número de telefone", digite 55 + DDD + número, só algarismos.
3. Clique em "Gerar código de pareamento".
4. No celular: WhatsApp → Aparelhos conectados → Conectar com número de telefone.
5. Digite o código mostrado na tela do ZAP CRM BR.

A mensagem "Informe um telefone válido com DDI e DDD" significa que o número está incompleto.

## O que significa cada status do cartão da instância

- "Conectado" (ponto verde): o número está no ar, recebendo e enviando.
- "Conectando…" (ponto amarelo): a conexão está em andamento. Se não sair disso, clique em "Conectar" e leia um QR Code novo.
- "Desconectado" (ponto vermelho): o número saiu do ar. Tente "Reconectar" e, se não voltar, "Conectar".
- "Erro" (ponto vermelho): a conexão falhou. O motivo aparece ao lado do status. Clique em "Conectar" para tentar de novo.
- "Canal removido" (ponto cinza): a exclusão foi iniciada e não terminou. Sobra apenas o botão "Excluir".

O cartão mostra também o telefone conectado.

## Botões do cartão da instância QRCode

Os botões do cartão mudam conforme o status, e só Proprietário e Admin os veem:

- "Conectar": aparece quando o número não está conectado. Abre o QR Code e o código de pareamento.
- "Desconectar": aparece quando está conectado. Pausa a sessão.
- "Reconectar": aparece quando está desconectado. Retoma a sessão pausada sem novo QR Code.
- "Deslogar": aparece quando está conectado ou conectando. Desvincula o aparelho.
- "Editar": muda só o "Rótulo"; a tela confirma com "Rótulo atualizado".
- "Excluir": apaga a instância, pedindo o nome para confirmar.

## Como reconectar um número QRCode que desconectou

Sintoma: o cartão mostra "Desconectado" ou "Erro" e as mensagens param de chegar ou de sair.

1. Abra "Configurações" → "WhatsApp QRCode".
2. Com status "Desconectado", clique em "Reconectar", que retoma a sessão sem novo QR Code. Em "Erro" esse botão não aparece.
3. Se não voltar em alguns instantes, ou o status for "Erro", clique em "Conectar" e leia um QR Code novo com o mesmo celular.
4. Confira no celular, em "Aparelhos conectados", se a sessão não foi encerrada e se o celular tem internet.

Depois de "Deslogar" no ZAP CRM BR, ou de encerrar a sessão pelo celular, "Reconectar" não resolve: só um QR Code ou código novo.

## Diferença entre Desconectar e Deslogar

No WhatsApp QRCode, "Desconectar" e "Deslogar" não são a mesma coisa.

"Desconectar" apenas pausa a sessão. O aparelho continua vinculado e o botão "Reconectar" volta sem novo QR Code. Use para parar temporariamente.

"Deslogar" desvincula o aparelho do ZAP CRM BR. A tela avisa que é preciso um novo QR Code ou código de pareamento para reconectar. Use quando for trocar de celular ou de número, ou quando não quiser mais aquele aparelho ligado.

Nenhum dos dois apaga conversas nem libera vaga no limite de instâncias. Para liberar a vaga é preciso "Excluir".

## Como excluir uma instância QRCode

1. Em "Configurações" → "WhatsApp QRCode", clique em "Excluir" no cartão.
2. Na janela "Excluir instância", digite o nome da instância exatamente como está no cartão.
3. Clique em "Excluir".

A exclusão apaga a instância do servidor e da conta e libera a vaga no limite. As conversas existentes são preservadas como somente leitura e recebem o selo "canal removido": nada é apagado do histórico. Só Proprietário e Admin excluem. Se aparecer "Falha ao excluir instância" ou uma mensagem em inglês, tente de novo depois de um minuto.

Também perguntam: excluí a instância sem querer, perdi tudo?

## Instância com status Canal removido

Sintoma: um cartão de instância aparece com o status "Canal removido" e só com o botão "Excluir".

Causa: uma exclusão anterior parou no meio. O canal já foi desligado, mas a instância ainda está registrada e pode continuar ocupando vaga no limite.

Como resolver:

1. Clique em "Excluir" nesse cartão.
2. Digite o nome da instância para confirmar.
3. Espere a mensagem de que a instância foi excluída.

Se o erro se repetir, fale com o suporte.

## Recriei a instância: o histórico de conversas volta?

No WhatsApp QRCode, o histórico fica preso ao número de telefone. Se você excluir uma instância, criar outra e conectar o mesmo número, o ZAP CRM BR reconhece o telefone e, no momento em que conecta, volta a usar o canal antigo, com as conversas anteriores. O rótulo novo substitui o antigo.

Isso acontece quando o canal novo ainda não tem conversa nenhuma. Se você conectar um número diferente, as conversas antigas continuam somente leitura, com o selo "canal removido".

## Limite de instâncias QRCode da conta

A tela mostra uma barra com o uso, no formato "1 de 3 instâncias usadas". O limite depende do plano e aparece também em "Plano e uso", como "Instâncias WhatsApp QRCode".

- "Limite da conta atingido": a sua conta já usa todas as instâncias permitidas. Exclua uma que não usa ou mude de plano.
- "Limite do deployment atingido": o teto geral do servidor foi alcançado. Só o suporte resolve.

Com o limite atingido, o botão "Nova instância" fica desativado. Desconectar ou deslogar não libera vaga; só excluir.

## O que o canal WhatsApp QRCode não faz

O canal WhatsApp QRCode não tem:

- templates da Meta;
- botões e listas de opções (mensagens interativas);
- disparo em massa (campanhas só pelo WhatsApp oficial);
- janela de 24 horas nem limite de envio da Meta;
- mensagem de voz gravada: o áudio chega ao contato como anexo;
- conversas de grupo: mensagens de grupo não entram na Caixa de entrada;
- painel de consumo e cobrança da Meta.

Na tela de disparos, escolher um número QRCode não é possível: "Disparo em massa só está disponível no WhatsApp Oficial."

## O que o canal WhatsApp QRCode permite

Pelo canal WhatsApp QRCode dá para atender na Caixa de entrada com texto, imagem, vídeo, áudio, documento, respostas com citação e reações. Mensagens enviadas pelo próprio celular também aparecem na conversa. O botão "Apagar" permite revogar a mensagem também no WhatsApp do contato, o que o número oficial não permite.

Como não há janela de 24 horas, você pode escrever texto livre a qualquer momento, respeitando o limite de envio frio. Use só com pessoas que aceitaram receber mensagem.

## Envio frio: o que é e quais são os limites

Envio frio é a mensagem do número QRCode para quem não está conversando: contato que nunca escreveu ou cuja última mensagem tem 24 horas ou mais. Responder quem acabou de escrever não conta.

O ZAP CRM BR limita o envio frio para proteger o número. Por padrão: 60 por dia, 12 por hora e pelo menos 45 segundos entre um e outro, contados nas últimas 24 horas e na última hora. O administrador do sistema pode definir outros valores. Os que valem para você aparecem no cartão, em "Limites em vigor".

No cartão, "Envio frio" mostra o usado e o teto. O selo "Aquecendo" indica instância nova, com teto reduzido que sobe ao longo de 14 dias.

## Quando o limite de envio frio é atingido

O limite de envio frio do WhatsApp QRCode age de forma diferente conforme quem envia:

- Pessoa escrevendo na Caixa de entrada: não é bloqueada. O envio conta no total do dia.
- Automações, Fluxos e Agente de IA: a mensagem fria não sai e a execução fica registrada como pulada, com o motivo do limite.
- API pública: o envio é recusado com o código 429.

Sintoma comum: "a automação não mandou a mensagem pelo número QR". Veja o "Envio frio" no cartão. Não tente contornar o limite: ele existe para reduzir o risco de banimento.

## Verificar números no WhatsApp pelo canal QRCode

A opção "Verificar números", no cartão da instância, faz o ZAP CRM BR perguntar ao WhatsApp se o número de um contato existe. Nenhuma mensagem é enviada.

1. Conecte a instância. Sem conexão a opção fica desativada, com "Conecte esta instância primeiro".
2. Ligue "Verificar números".
3. Ao importar contatos, marque "Verificar estes números no WhatsApp".

A verificação roda aos poucos, respeitando os limites. Número que não existe aparece como "Não encontrado no WhatsApp". Verificar em massa também tem risco: mantenha o volume baixo em número novo.

## Limites de checagem e o bloco Limites em vigor

Cada cartão de instância QRCode mostra o bloco "Limites em vigor" com "Envios frios / dia", "Envios frios / hora", "Checagens / dia" e "Checagens / hora". Ao lado de cada valor aparece a origem:

- "valor próprio": definido só para esta instância;
- "herdando da conta": definido para a conta;
- "padrão do sistema": o valor de fábrica ou do servidor.

O valor "bloqueado" significa que aquele tipo de envio ou checagem está desligado. Esses limites não são editáveis na tela da conta. Para pedir mudança, fale com o suporte.

## Importar contatos do telefone conectado

A opção "Importar contatos deste telefone" traz a agenda do celular conectado para uma fila de triagem. Nada entra nos seus contatos sem você aprovar.

1. No cartão da instância conectada, ligue a opção.
2. Se quiser, preencha "Teto desta instância" (quantos contatos no máximo). Vazio usa o padrão da conta; a tela mostra o "Teto máximo".
3. A importação acontece aos poucos, em lotes, por padrão durante a madrugada. O cartão mostra quantos foram importados.

Ao aparecer "Teto atingido", aumente o teto para continuar.

## Triagem de contatos importados do telefone

Os contatos trazidos pelo WhatsApp QRCode ficam em "Contatos", na aba "Importados do telefone". Proprietário e Admin escolhem "Adicionar como contato" ou "Ignorar".

A tela avisa que essas pessoas nunca falaram com a sua empresa: quem for promovido entra com consentimento desconhecido, e isso não significa que aceitou receber marketing.

Se o limite de contatos do plano for atingido, a tela informa quantos foram adicionados e quantos ficaram de fora. A lista vazia mostra "Nenhum contato esperando revisão".

## Tela WhatsApp QRCode não configurado

Sintoma: a tela mostra "O WhatsApp QRCode não está configurado neste deployment", sem o botão "Nova instância".

Causa: o canal QRCode não foi habilitado no servidor desta instalação. Não é problema da sua conta nem do seu celular, e a própria pessoa não resolve pela tela.

Como resolver: peça a quem administra o servidor, ou ao suporte, para habilitar o WhatsApp QRCode e depois recarregue a página. Enquanto isso, o WhatsApp oficial, em "Configurações" → "WhatsApp", continua disponível.

## Erros ao criar a instância QRCode

- "Dê um rótulo para a instância": o campo "Rótulo" está vazio.
- "Instância criada, mas o passo inicial de conexão falhou": a instância existe. Clique em "Conectar" no cartão para tentar de novo.
- "account instance limit reached": limite de instâncias da conta atingido. Exclua uma ou mude de plano.
- "deployment instance limit reached": teto do servidor atingido. Fale com o suporte.
- "Rate limit exceeded": muitas tentativas seguidas. Espere um minuto.
- "Não foi possível conectar ao servidor": confira a sua internet e recarregue a página.

## Erros ao carregar o QR Code ou gerar o código

Sintoma: aparece "Falha ao carregar o QR Code", "Falha ao gerar o código de pareamento" ou um texto começando com "Evolution API error".

Como resolver:

1. Clique em "Gerar novo QR Code".
2. Espere um minuto e tente de novo, sem clicar várias vezes seguidas.
3. Teste a outra forma: "Código de pareamento" no lugar do QR, ou o contrário.
4. Feche a janela e clique em "Conectar" novamente.

Se continuar, o servidor do QRCode pode estar fora do ar. Fale com o suporte, informando o texto exato do erro e o nome da instância.

## Mensagens não aparecem ou não saem no canal QRCode

Sintoma: o contato escreveu, mas a mensagem não apareceu na Caixa de entrada, ou o envio falha.

1. Veja o status no cartão. Se não for "Conectado", use "Reconectar" ou "Conectar".
2. Confira se o celular está ligado, com internet e com a sessão ativa em "Aparelhos conectados".
3. Lembre que mensagens de grupo não entram no ZAP CRM BR.
4. Veja se a conversa tem o selo "canal removido": ela é somente leitura.
5. Para envio por automação, confira o "Envio frio" do cartão.

Se o número está "Conectado" e as mensagens continuam sem chegar, fale com o suporte.

## Quando chamar o suporte sobre o WhatsApp QRCode

Fale com o suporte nos casos de tela "não está configurado", "Limite do deployment atingido", erro que se repete ao excluir, número conectado sem receber mensagens, ou pedido para mudar os limites de envio frio e de checagem.

Informe o nome (rótulo) da instância, o status do cartão, o texto exato do erro, quando começou e o que mudou antes. Não envie senhas, o código de pareamento nem imagens do QR Code.

Banimento do número pelo WhatsApp não é resolvido pelo suporte do ZAP CRM BR: a decisão é do WhatsApp.
