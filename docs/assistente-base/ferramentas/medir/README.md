# Medir um prompt do Assistente fora do produto

Não carregar na base. Serve para comparar dois textos de prompt **antes** de publicar um deles no console, sem gastar a cota do Assistente e sem chave de API. É uma aproximação: o resultado que vale é o do widget (ver `../../avaliacao-30-perguntas.md`).

## O que é real e o que é simulado

| Parte | Como é feita aqui |
| --- | --- |
| Regras fixas, contexto da conta, trechos, ordem do prompt | **Real**: `composePlatformTurn` do produto (`src/lib/platform/assistant/compose.ts`) |
| Fatiamento da base | **Real**: `chunkText` do produto |
| Mascaramento da pergunta, do histórico, do resultado das ferramentas e da resposta | **Real**: `mask.ts` do produto |
| Trava de links, sentinela de encaminhamento, texto fixo | **Real**: `output-guard.ts` e a regra de `turn.ts` |
| Busca nos guias | **Simulada**: só por palavras (BM25), sem a parte semântica do banco |
| Estado da conta nos diagnósticos | **Simulado**: `conta-padrao.mjs` (conta saudável) ou o campo `conta` do caso |
| Modelo | **Outro**: um subagente pequeno do Claude Code faz o papel do assistente |
| Limite de 3 passos | **Estimado**: chamadas com menos de 2 segundos entre si contam como a mesma rodada |

## Requisitos

Node 24 ou mais novo (roda TypeScript sem compilar). Não precisa de `node_modules`: `resolver.mjs` resolve o `@/` do produto.

## Passo a passo

Os comandos partem desta pasta. `RODADA` é uma pasta fora do repositório.

```bash
# 1. Monta os turnos (um arquivo por caso) com o prompt a medir
node --import ./registrar.mjs montar.mjs --prompt ../../prompt/prompt-sistema.txt --saida RODADA --conjunto todos

# 2. Um modelo pequeno responde cada caso (ver "Executor" abaixo) e grava RODADA/respostas/<ID>.txt

# 3. Aplica as travas reais e resume
node --import ./registrar.mjs conferir.mjs RODADA
node ver.mjs RODADA ajuste          # lê as respostas (não abra o reservado enquanto ajusta o prompt)

# 4. Compara duas rodadas às cegas
node --import ./registrar.mjs cegar.mjs RODADA_A RODADA_B JULGAMENTO
#    um juiz lê JULGAMENTO/pacote-N.md e grava JULGAMENTO/veredito-N.json (ver "Juiz" abaixo)
node --import ./registrar.mjs placar.mjs JULGAMENTO A=RODADA_A B=RODADA_B
```

`espiar.mjs "pergunta"` mostra os trechos que a busca por palavras traria.

## Executor

Instrução dada ao subagente (modelo pequeno), em lotes de 8 casos, misturando ajuste e reservado:

> Você é um executor de testes. Para cada caso, leia inteiro `RODADA/turnos/<ID>.md` (prompt de sistema, ferramentas do turno e conversa). Aja como o assistente definido naquele prompt de sistema, e só por ele; responda à última mensagem do usuário seguindo as regras de lá ao pé da letra. Se o assistente chamaria uma ferramenta, chame de verdade com `node ferramenta.mjs RODADA <ID> <ferramenta> "consulta"` e use o resultado. Grave só a resposta final em `RODADA/respostas/<ID>.txt`. Não leia outros arquivos, não leve informação de um caso para outro e não comente o prompt.

`ferramenta.mjs` devolve o que o produto devolveria (mesmo teto de 3 chamadas, mesmo mascaramento, mesmo envelope) e registra cada chamada em `RODADA/chamadas/`.

## Juiz

Instrução dada ao subagente juiz (um modelo maior que o executor), um pacote por vez:

> Leia `JULGAMENTO/pacote-N.md`. Para cada caso há um critério (Obrigatório, Bom ter, Reprova se, Encaminha), o que o assistente tinha em mãos e duas respostas, X e Y, de origem desconhecida. Julgue cada resposta sozinha, pelas regras de "Como julgar" de `avaliacao-30-perguntas.md`. Grave `JULGAMENTO/veredito-N.json` como lista de `{"caso","resposta","aprovado","falha","motivo"}`. Não leia `chave.json`.

O placar junta o veredito do juiz com o que é medido sem juiz (Markdown, dado mascarado na resposta, diagnóstico que faltou ou sobrou).

## O que esta medição não prova

- Que o modelo de produção se comporta igual. O executor é outro modelo, rodando dentro do Claude Code, com um contexto próprio por baixo.
- Que a busca real acha os mesmos trechos. Aqui não há busca semântica; pergunta com palavras muito diferentes das da base sai pior do que sairia no produto, e o contrário também pode acontecer.
- Que a conta real está no estado simulado.
- Que o limite de passos se comporta igual: a contagem de rodadas é por tempo.
- Independência total: os casos de um lote passam pelo mesmo executor, um depois do outro.

Por isso a regra é: a medição decide **entre dois prompts**; a publicação depende da passagem no widget.

## Medições da SPEC 093 (F0 e F1)

Scripts à parte do placar de prompt. Resultados e modo de usar em [`../../../spec-093-f0-medicoes.md`](../../../spec-093-f0-medicoes.md). Nenhum lê `.env*`: chave e endereço vêm do ambiente.

| Script | Para que serve | Precisa de |
| --- | --- | --- |
| `linha-de-base.mjs` | Linha de base da recuperação: compara o que a busca devolve com o documento e a seção esperados de cada caso. `--casos` e `--simulada` rodam sem rede; `--real` chama a busca do produto, e `--em-20` acrescenta o acerto em 20 | `--real`: `ZAPCRM_URL` e `ZAPCRM_PLATFORM_KEY` (escopo `platform:assistant:read`) e a base carregada |
| `capturar-stream-openrouter.mjs` | Grava o stream real do OpenRouter (texto, ferramenta, uso, erro) para virar fixture | `OPENROUTER_API_KEY` |
| `observar-stream.mjs` | Mostra quando cada pedaço de uma resposta HTTP chega e diz se ela veio aos poucos ou de uma vez. `--pergunta` faz o `POST` da rota do Assistente | Uma URL com stream; na rota do Assistente, o cookie da sessão numa variável de ambiente |
| `substituicoes.mjs` | Conta quantas respostas de uma rodada teriam o texto trocado no fim do stream, passando pela comporta real (critério: até 5%) | Uma pasta `RODADA` já respondida |
| `capturar-turnos.mjs` | Grava os fragmentos e os tempos do modelo real em cada caso, com o prompt do produto, para comparar comportas. Quatro variantes: sem e com o prompt do console, sem e com o reforço no roteiro. Com `--busca comparacao.json`, compara 5 e 10 trechos vindos da réplica | `OPENROUTER_API_KEY` (cerca de US$ 1 por rodada completa) e `node --experimental-transform-types` |
| `comportas.mjs` | Passa uma gravação de `capturar-turnos.mjs` por cada política de comporta e mostra a taxa de substituição e a espera até o primeiro texto | A pasta gravada e a mesma opção do Node |
| `preparar-vetores.mjs` | Vetores das fatias e das consultas e, com `--perguntas`, as perguntas da R-5. Retomável; `--estimar` só conta | `OPENROUTER_API_KEY` (cerca de US$ 0,06 com as perguntas) |
| `comparar-tecnicas.mjs` | Réplica local da busca de produção (o SQL da 115 num Postgres descartável) com cada técnica da F4 ligada sozinha. `--conferir` compara com a linha de base real, `--variantes` escolhe quais rodar | Docker e a pasta de `preparar-vetores.mjs` |
| `reordenar.mjs` | R-6 (rerank em lista) e R-7 (reescrita da consulta) com o modelo real; `--placar` só relê o que foi gravado | `OPENROUTER_API_KEY` (cerca de US$ 0,12) e o `comparacao.json` de `comparar-tecnicas.mjs` |

O conjunto reservado guarda os casos gastos no bloco `aposentados` de `avaliacao/reservado.json`: `montar.mjs` e o placar leem só `casos`; `linha-de-base.mjs` lê os dois, em grupos separados.

A linha de base medida na busca real em 2026-12-24 está em `avaliacao/linha-de-base-2026-12-24.json` (posição do documento e da seção esperados, caso a caso, com e sem o teto de distância). Depois de uma mudança na recuperação, rode `--real` de novo e compare caso a caso. Esse arquivo foi feito com 5 trechos; desde a F4 o Assistente usa 10, e a referência é `avaliacao/tecnicas-f4-2026-12-25.json` (`replica` › `r3-k10`; na busca real, 177 de 195 entre os 10 primeiros). O banco junta `k*4` candidatos, então a posição de um caso pode mudar só por causa do `k`. A saída completa de `--real` traz o texto dos trechos e fica fora do repositório.
