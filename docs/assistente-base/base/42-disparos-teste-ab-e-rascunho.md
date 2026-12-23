# Disparos: teste A/B e rascunho

## O que é o teste A/B de disparo

O teste A/B de disparo divide por sorteio a mesma audiência entre dois templates aprovados, para você descobrir qual texto funciona melhor. São criadas duas campanhas com o mesmo nome, marcadas como "Variante A" e "Variante B". A divisão é exata: em 50% de 1.000 contatos, são 500 para cada lado.

Os dois templates precisam ser diferentes e da mesma categoria, por exemplo dois de Marketing. São exatamente duas versões; não existe teste com três ou mais. Mude uma coisa por vez entre A e B para saber o que fez diferença.

## Como criar um teste A/B

Para criar um teste A/B, comece um novo disparo no menu "Disparos":

1. No passo "Template", escolha o template A.
2. Marque "Testar dois templates (A/B)".
3. Escolha o "Template da variante B".
4. Em "Divisão da audiência", escolha a parte de A: 50, 60, 70, 80 ou 90 por cento.
5. Monte o público e a triagem normalmente.
6. No passo "Personalizar", preencha as variáveis de cada aba, uma por variante.
7. No passo "Enviar", confira a divisão e envie ou agende.

Cada variante tem as próprias variáveis e o próprio arquivo de cabeçalho.

## Não aparece template B para o teste A/B

Sintoma: ao marcar o teste A/B no disparo, aparece "Nenhum outro template aprovado na categoria" ou não há o que escolher para a variante B.

Causa: o teste compara dois textos da mesma categoria, e o número só tem um template aprovado naquela categoria.

Como resolver:

1. Crie outro template da mesma categoria em "Configurações" → "Templates".
2. Aguarde a aprovação da Meta e sincronize.
3. Volte ao passo "Template" do disparo.

Outra mensagem possível: "Audiência pequena demais para dividir em dois braços.", quando há menos de 2 contatos válidos.

## Qual o tamanho de audiência para um teste A/B

Para o teste A/B de disparo apontar um vencedor, cada lado precisa de pelo menos 300 mensagens enviadas. Abaixo disso, a tela mostra "Amostra pequena": as taxas aparecem, mas não decidem nada. Na prática, planeje pelo menos 600 contatos em uma divisão 50/50.

Com 300 por lado só dá para perceber diferenças grandes, perto de 11 pontos. Diferenças pequenas exigem milhares de envios. A divisão 90/10 demora muito mais para chegar a um resultado, porque o lado menor fica pequeno; para decidir entre dois textos, use 50/50.

## Como ler o resultado do teste A/B

Abra qualquer uma das duas campanhas do teste A/B no menu "Disparos". A parte "Teste A/B" mostra os dois funis e uma tabela com as taxas e a "Diferença (B − A)" em pontos. O selo no alto pode ser:

- "Variante A venceu em" ou "Variante B venceu em" seguido da métrica: diferença confiável, com amostra suficiente.
- "Amostra pequena": menos de 300 enviadas em algum lado.
- "Sem diferença significativa": a diferença pode ser só acaso.

As taxas são calculadas sobre as mensagens enviadas. O vencedor é definido pela taxa de leitura, a métrica marcada como "principal"; entrega e resposta aparecem para consulta.

## O que acontece depois do teste A/B

O teste A/B de disparo não envia automaticamente o vencedor para o resto da base. Para usar o texto que ganhou, crie um disparo novo com o template vencedor.

Limitações do teste A/B:

- Não dá para salvar como rascunho; a tela explica que o rascunho guarda um só template. Dá para agendar.
- Não funciona com "Verificar estes números no WhatsApp".
- Apagar a variante A apaga o teste inteiro, incluindo a B.
- Apagar só a variante B é possível, e a A vira uma campanha comum.
- Números mortos são retirados antes do sorteio; quem pediu para sair também é retirado quando os templates são de Marketing.

## Rascunho de disparo: como salvar

Um rascunho é uma campanha preparada e ainda não enviada. No passo "Enviar" do disparo, preencha "Nome do disparo" e clique em "Salvar como rascunho"; a mensagem "Rascunho salvo" confirma. O botão fica desativado sem nome.

Ao clicar em "Analisar audiência", o sistema já cria um rascunho para guardar a triagem. Por isso pode aparecer na lista um disparo com status "Rascunho" que você não salvou, com o nome do template. Se não for usar, abra-o e clique em "Excluir".

## Como continuar ou editar um rascunho de disparo

Para continuar um rascunho, abra o menu "Disparos" e clique em "Editar" na linha com status "Rascunho", ou abra a campanha e clique em "Continuar edição". A tela "Editar rascunho" abre no passo do template.

No passo do público aparece a "Audiência atual", com dois caminhos:

- "Rever triagem": marcar e desmarcar contatos da mesma lista.
- "Trocar audiência": escolher outra origem.

Para gravar, use "Salvar alterações". Se sair sem salvar, a tela pergunta "Descartar alterações não salvas?". Atendente, Admin e Proprietário editam; Visualizador não.

## Trocar a audiência de um rascunho

Ao usar "Trocar audiência" em um rascunho de disparo, o sistema pergunta "Trocar a audiência desta campanha?". Confirmando, as linhas já preparadas e a seleção da triagem são descartadas. O template, as variáveis e o nome são preservados. Depois é preciso clicar em "Analisar audiência" e revisar a nova lista.

Se aparecer "Não foi possível salvar a nova audiência — a anterior foi perdida. Importe novamente.", faça a importação de novo antes de enviar.

## Avisos ao abrir um rascunho de disparo

Ao abrir um rascunho de disparo podem aparecer:

- "O template deste rascunho não está mais disponível neste canal. Escolha outro para continuar.": o modelo foi removido, pausado ou pertence a outro número.
- "Este rascunho não existe mais ou já foi enviado.": outra pessoa ou outra aba já enviou ou excluiu; confira a lista.
- "O arquivo do cabeçalho não é desta conta. Envie-o de novo aqui.": informe de novo o endereço do arquivo no passo "Personalizar".
- "Rascunho não encontrado": o endereço aberto não vale mais.

## Por que não consigo editar uma campanha

Somente campanhas com status "Rascunho" podem ser editadas. As demais mostram um aviso:

- "Esta campanha já está agendada": para mudar, exclua e crie outra.
- "Esta campanha está sendo enviada" ou "Esta campanha já foi enviada": não há edição.
- "Esta campanha já foi executada": inclusive quando falhou.
- "Esta campanha está sendo checada antes de disparar": aguarde terminar.
- "Isto é um funil de webhook": é alimentado por sistema externo.

Alguns avisos falam em cancelar ou duplicar a campanha, mas não existem esses botões: exclua ou crie um disparo novo.

## Como duplicar ou repetir um disparo

Não existe botão para duplicar, clonar ou repetir um disparo. Para mandar de novo:

1. Abra a campanha anterior e anote o template e o público.
2. Se quiser a mesma lista, clique em "Exportar CSV".
3. Crie um disparo com "Novo disparo".
4. Escolha o mesmo template e, no público, "Arquivo CSV ou Excel" ou a mesma etiqueta.
5. Preencha as variáveis e envie.

Para repetir por público, vale marcar os contatos com uma etiqueta. Disparo recorrente automático também não existe.
