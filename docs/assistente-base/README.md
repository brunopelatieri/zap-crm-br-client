# Base de conhecimento do Assistente Virtual: guias do cliente (G-1 a G-9)

Rascunho de 2026-12-10, para revisão do mantenedor. Origem: [`spec-091-f0-estimativa-e-base.md`](../spec-091-f0-estimativa-e-base.md) §2.2 e §2.3.

Esta pasta guarda o **conteúdo-fonte** da base do Assistente Virtual: nove guias que faltavam para o cliente final, a avaliação de aceite e a lista do que ainda precisa de conferência. Nada aqui é carregado sozinho: o proprietário copia cada guia para o console `/admin/assistant`.

## Arquivos

| Arquivo                                                                        | Assunto                                     | Prioridade de carga |
| ------------------------------------------------------------------------------ | ------------------------------------------- | :-----------------: |
| [`g1-conectar-numero-whatsapp.md`](./g1-conectar-numero-whatsapp.md)           | G-1. Conectar o número (oficial e QRCode)   |          1          |
| [`g3-agendamentos-que-nao-disparam.md`](./g3-agendamentos-que-nao-disparam.md) | G-3. Agendamentos: por que não disparam     |          2          |
| [`g2-templates-de-mensagem.md`](./g2-templates-de-mensagem.md)                 | G-2. Templates e seus status                |          3          |
| [`g7-planos-cotas-e-vencimento.md`](./g7-planos-cotas-e-vencimento.md)         | G-7. Planos, cotas e vencimento             |          4          |
| [`g5-disparos-em-massa.md`](./g5-disparos-em-massa.md)                         | G-5. Disparos em massa                      |          5          |
| [`g6-automacoes-e-fluxos.md`](./g6-automacoes-e-fluxos.md)                     | G-6. Automações e Fluxos                    |          6          |
| [`g8-equipe-e-papeis.md`](./g8-equipe-e-papeis.md)                             | G-8. Equipe e papéis                        |          7          |
| [`g4-funis-de-vendas.md`](./g4-funis-de-vendas.md)                             | G-4. Funis de vendas                        |          8          |
| [`g9-conta-bloqueada.md`](./g9-conta-bloqueada.md)                             | G-9. Conta bloqueada                        |          9          |
| [`avaliacao-30-perguntas.md`](./avaliacao-30-perguntas.md)                     | Avaliação de aceite (30 perguntas)          |          —          |
| [`PENDENCIAS.md`](./PENDENCIAS.md)                                             | O que não foi confirmado e decisões do dono |          —          |

A ordem de carga segue a prioridade do F0 §2.3 (pela probabilidade de pergunta): G-1, G-3, G-2, G-7, G-5, G-6, G-8, G-4, G-9. Os três primeiros cobrem a maior parte dos "não funciona".

## Idioma

Só **pt-BR** na versão 1 (F0 §4, pergunta 8). O assistente responde no idioma da interface mesmo com a base em português, porque a busca por embeddings é multilíngue. Não há versão `en` destes guias.

## Antes de carregar qualquer guia (checklist do mantenedor)

1. **Resolva todo `[VERIFICAR]`** do guia (a lista está em [`PENDENCIAS.md`](./PENDENCIAS.md)) e apague a marca. Um `[VERIFICAR]` que chegasse à base viraria texto que o assistente poderia repetir ao cliente.
2. **Não copie a parte final do arquivo.** Cada guia termina com uma linha `---` seguida de `## Fontes (não carregar na base)`. Essa seção traz caminhos de arquivo do repositório e serve só à revisão. Copie do título `#` até a linha anterior ao `---`.
3. **Atualize a linha "Revisão:"** logo abaixo do título (data e responsável). O F0 pede que cada guia revisado tenha data e responsável no cabeçalho. Essa linha pode ir para a base.
4. Confira se o guia não afirma nada que mudou no produto depois de 2026-12-10.
5. Lembrete do próprio console: "O assistente só afirma o que está aqui. Nunca inclua documento interno, segredo ou dado de cliente."

## Como enviar cada guia pelo console

Caminho: `/admin/assistant`, aba **Conhecimento** (as abas são Configuração, Prompt, Conhecimento, Ferramentas, Conversas e Uso).

1. Clique em **Adicionar texto**.
2. Em **Título**, digite o título do guia (a linha `# ...` do arquivo; no máximo 200 caracteres).
3. Em **Texto**, cole o conteúdo do guia, do título `#` até antes da linha `---` das Fontes. Mantenha os cabeçalhos `##` e `###`: o fatiamento da base parte o texto por eles (trechos de até 1.200 caracteres, cada um com o caminho de títulos como prefixo).
4. Em **Etiquetas (separadas por vírgula)**, use o código do guia e o assunto, por exemplo `g1, whatsapp, canal`. É opcional. Máximo de 20 etiquetas, 40 caracteres cada.
5. Em **Público**, deixe **Todos os planos** marcado (veja a seção abaixo).
6. Clique em **Salvar**. O documento aparece na lista com o estado **Aguardando**, depois **Indexando** e por fim **Pronto**. Se ficar em **Erro**, o motivo aparece na linha do documento e o botão de reindexar (ícone de atualizar, rótulo **Reindexar**) tenta de novo.
7. Se o console responder "Já existe um documento idêntico", o guia já foi carregado: edite o existente (botão **Editar**) em vez de criar outro.

O console também aceita **Enviar arquivo** (PDF, DOCX, TXT, MD ou CSV, até 10 MB). Para estes guias prefira **Adicionar texto**: mantém os cabeçalhos e dispensa a conversão. O limite de texto de um documento é de 500.000 caracteres, muito acima dos guias.

## Qual público (`audience`) usar

Todos os nove guias: **`all`** (a caixa **Todos os planos**).

Motivo: o público define para quais contas o documento é usado. Um guia restrito a alguns planos só responde às contas desses planos. Os guias G-5 (disparos), G-6 (fluxos) e G-7 (planos) falam de recursos que dependem do plano, e é justamente a conta de um plano que **não** inclui o recurso que precisa ouvir "o seu plano não inclui isso, veja em Plano e uso". Restringir esses guias a alguns planos deixaria essa conta sem resposta.

Quando usar uma lista: só para conteúdo que seja de fato exclusivo de um plano (por exemplo uma política comercial de um plano privado). Nesse caso, desmarque **Todos os planos** e marque os planos pelo código. Os códigos que o levantamento de 2026-11-26 registrou no banco são `free`, `essential`, `professional`, `unlimited`, `vn_personal` e `valen_ranch_personal`; os seeds também trazem `enterprise`. A lista que vale é a que o console mostra no seletor (`Nome (código)`); o console recusa um código que não exista, com a mensagem "Plano desconhecido".

## Depois de carregar: teste de recuperação

Ainda na aba **Conhecimento**, o cartão **Testar recuperação** pergunta à base sem chamar o modelo. Digite a pergunta, escolha o **Plano da conta** e clique em **Buscar**: o console mostra os trechos que o assistente receberia, com a origem (semântica, palavras ou ambas) e a distância.

Use-o para rodar a [avaliação das 30 perguntas](./avaliacao-30-perguntas.md) antes de ligar o widget. O limiar de distância (`0,55`) ainda aguarda reconferência em conta real; esta base é o primeiro caso real (F0 §2.3).

## Conteúdo da base que **não** está nesta pasta

Para o assistente não escalar tudo, o F0 prevê mais material, que depende de decisão do mantenedor ou de revisão própria:

- **Política comercial e suporte** (preços, reembolso, canais e horário de suporte): só o proprietário tem. Sem ela, toda pergunta comercial é escalada. Ver [`PENDENCIAS.md`](./PENDENCIAS.md).
- [`../teste-ab-disparos.md`](../teste-ab-disparos.md): único guia de cliente que já existe; o F0 recomenda incluir com revisão leve (os links para SPEC saem).
- [`../mcp.md`](../mcp.md), só o conjunto de conta: incluir depois de commitado, e nunca o conjunto `platform`.
- Resumo de `public-api.md` (cerca de 3 KB) e FAQ de formato de número brasileiro (uma página): reescritos, ainda não feitos.

## Regra de manutenção

Quando um recurso mudar (rótulo de menu, limite, comportamento), o guia correspondente muda junto e é reindexado (**Editar** e **Salvar**, ou **Reindexar**). A mudança em `messages/pt-BR.json` é o gatilho mais comum: os guias citam rótulos da interface.
