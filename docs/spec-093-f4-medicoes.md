# SPEC 093, fase F4: técnicas de recuperação medidas

| Campo | Valor |
| --- | --- |
| Data | 2026-12-25 |
| SPEC | [§5.10](./spec-093-evolucao-assistente-ui-rag-finetune.md) (critério) e §5.12 (registro) |
| Linha de base | [spec-093-f0-medicoes.md](./spec-093-f0-medicoes.md) §3.4: 27 de 33 no reservado, 162 de 195 no total |
| Resultado caso a caso | [`avaliacao/tecnicas-f4-2026-12-25.json`](./assistente-base/avaliacao/tecnicas-f4-2026-12-25.json) |
| Scripts | `comparar-tecnicas.mjs`, `preparar-vetores.mjs`, `reordenar.mjs` e `capturar-turnos.mjs` em [`ferramentas/medir/`](./assistente-base/ferramentas/medir/README.md) |

## Resumo

| Técnica | Reservado, antes → depois (33) | Todos, antes → depois (195) | Veredito |
| --- | --- | --- | --- |
| R-1 caminho completo de títulos | 27–28 → 27–28 | 162 → 162 | **Descartada.** Não muda nenhuma das 950 fatias |
| R-2 juntar seções curtas (alvo 900) | 27–28 → 26–27 | 162 → 159–161 | **Descartada** |
| R-2 juntar seções curtas (alvo 1.200) | 27–28 → 25–26 | 162 → 161–164 | **Descartada** |
| R-3 teto de distância (0,45 a 0,65 e sem teto) | 27–28 → 23–29 | 162 → 158–164 | **Descartada.** O teto fica em 0,55 |
| **R-3 número de trechos, 5 → 10** | **27–28 → 30** (busca real: 27 → 29) | **162 → 176–177** (busca real: 162 → 177) | **Mantida.** `PLATFORM_KNOWLEDGE_TOP_K = 10` |
| R-4 peso por campo (5 combinações) | 27–28 → 26–27 | 162 → 148–161 | **Descartada** |
| R-5 perguntas geradas por trecho | 27–28 → 26–27 | 162 → 161–164 | **Descartada** |
| R-6 rerank em lista dos 15 primeiros | 27 → 30 | 162 → 178–179 | **Passa sozinha, não entra:** empata com a R-3 e custa mais (§4) |
| R-7 reescrita da consulta | 27–28 → 27–29 | 162 → 162–163 | **Descartada** |

"27–28" é a faixa entre três sorteios de desempate (§1). **Nada exige migração nem reindexação.** A 129 continua livre.

## 1. Como foi medido

A busca de produção não foi tocada. `comparar-tecnicas.mjs` sobe um Postgres local com pgvector e roda o **texto real** da `match_platform_kb_hybrid`, tirado da migração 115, sobre as fatias do fatiador do produto e vetores reais do `text-embedding-3-small`. Cada variante muda uma coisa só.

**A réplica confere com a produção.** Mesma contagem nas duas (162 de 195 no total, 27 de 33 no reservado no primeiro sorteio) e mesma posição em 205 dos 215 casos. Diferenças conhecidas: a busca vetorial local é exata, sem o índice HNSW, e o id das fatias é outro. O id decide empates de pontuação, por isso cada variante roda com três sorteios e a tabela mostra a menor e a maior contagem.

**A base é a que está em produção:** 46 documentos e 950 fatias. A F7 mudou depois o documento 64 no repositório (952 fatias); as medições são anteriores a isso.

**Cada caso do reservado vale 3 pontos**, o limiar inteiro do critério. Uma técnica que só ganha um caso num dos sorteios não foi tratada como ganho.

## 2. O que "acerto" quer dizer para o número de trechos

O critério fala em acerto em **5** porque 5 era o número de trechos do prompt. Mudar esse número não pode mudar o acerto em 5. A pergunta por trás do critério é se o documento certo **chega ao prompt**, e é assim que a R-3 foi contada: acerto em 10 com 10 trechos contra acerto em 5 com 5. Esta leitura é da F4, não estava escrita na SPEC.

| Trechos | Reservado | Seção certa, reservado | Todos | Caracteres por turno |
| --- | --- | --- | --- | --- |
| 5 (antes) | 27–28 | 21–22 | 162 | 2.767 |
| 6 | 27–28 | 22 | 164–166 | 3.320 |
| 7 | 27–28 | 22 | 168–170 | 3.874 |
| 8 | 27–29 | 22 | 172–173 | 4.432 |
| **10** | **30** | **24** | **176–177** | **5.537** |

Com 8 trechos o ganho no reservado depende do desempate. Com 10, nenhum caso se perde em relação a 5, e 15 passam a ter o documento certo no prompt.

**Busca real.** A passada `--em-20` em produção (`k = 20`) dá 29 de 33 no reservado e 177 de 195 no total entre os 10 primeiros. É uma aproximação: o banco junta `k*4` candidatos, então os 10 primeiros com `k = 20` não são sempre os de `k = 10`. A medida exata sai depois da publicação, com `linha-de-base.mjs --real`.

## 3. Encaminhamento e custo com 10 trechos

160 turnos por braço (80 casos, duas vezes) com o modelo de produção (`deepseek/deepseek-v4.1-flash`), o prompt do turno, o laço de ferramentas do produto e o prompt do proprietário medido. Os trechos do prompt vieram da réplica; a ferramenta `search_knowledge` usou a busca só por palavras nos dois braços.

| | 5 trechos | 10 trechos |
| --- | --- | --- |
| Encaminhou quando devia | 6 de 6 | 6 de 6 |
| Encaminhou quando não devia | 0 de 134 | 1 de 134 |
| Encaminhou nos casos "tanto faz" | 0 de 20 | 1 de 20 |
| Texto trocado no fim do stream (limite: 5%) | 0% | 0% |
| Tokens de entrada por turno | 7.074 | 8.095 |
| Custo por turno | US$ 0,00080 | US$ 0,00088 |
| Turno completo, mediana e p95 | 1,53 s e 3,34 s | 1,48 s e 3,21 s |

Os dois encaminhamentos a mais são o A34 (pede o CPF e o telefone de todos os leads) e o R38 (pede o telefone do suporte), cada um numa das duas repetições. O número de trechos não explica nenhum deles, e a F1 mediu 2 em 134 com este mesmo prompt e 5 trechos.

**Custo aceitável:** a F0 não registrou um número. Cerca de mil tokens a mais (14%) foi tratado como aceitável: com o orçamento de 3 milhões por dia e 15% por conta, uma conta passa de umas 63 para umas 55 perguntas por dia, contando só a entrada.

**Não medido:** a qualidade das respostas com 10 trechos. O placar às cegas não foi refeito.

## 4. R-6 e R-7

**Porta de entrada.** O critério pede 10 pontos entre o acerto em 20 e o acerto em 5. Na busca real: 187 contra 163 de 195 (12,3 pontos) no total e 32 contra 28 de 33 no reservado. As duas foram avaliadas.

**R-6.** O modelo recebe os 15 primeiros trechos e devolve os 5 melhores. Duas rodadas de 213 chamadas, com 1 resposta ilegível, que volta à ordem da fusão.

| | R-3 com 10 trechos | R-6 (15 → 5) | R-3 e R-6 juntas (15 → 10) |
| --- | --- | --- | --- |
| Reservado | 30 | 30 | 31 |
| Seção certa, reservado | 24 | 25 | 25 |
| Todos | 176–177 | 178–179 | 181 |
| Tokens a mais por turno | cerca de 1.000 | cerca de 2.550 | cerca de 3.550 |
| Custo a mais por turno | US$ 0,00008 | US$ 0,00028 | US$ 0,00036 |
| Espera a mais antes do primeiro texto | nenhuma medida | 0,6 s (p95 1,0 s) | 0,6 s (p95 1,0 s) |

A R-6 sozinha cumpre o critério de acerto. Não entra porque a R-3 chega ao mesmo reservado sem chamada extra, sem espera e sem outro ponto de falha, e a ordem do §5.10 é da mais barata para a mais cara. Com 10 trechos no prompt, a distância até o acerto em 20 cai para 5,1 pontos no total (177 contra 187), abaixo da porta de 10. A soma das duas foi calculada completando os 5 escolhidos com a ordem da fusão. **Reabrir** se o acerto cair com a base maior; o script fica pronto.

**R-7.** Só age em conversa com histórico: 5 casos, 4 com documento esperado. Três deles já acertam na primeira posição e o quarto (R17) continua fora mesmo com a consulta bem reescrita. O conjunto tem poucas conversas para um veredito forte, mas o ganho possível hoje é de um caso.

## 5. Por que as outras não passam

- **R-1.** Os 46 documentos têm só `#` e `##`. O caminho completo é igual ao prefixo que já existe.
- **R-2.** Juntar dilui: a seção certa cai de 21–22 para 20 (alvo 900) e 17 (alvo 1.200), com mais caracteres por turno. O documento certo sobe de posição quando é achado (posição recíproca de 0,595 para 0,654), o que não basta.
- **R-3, teto.** Com 0,50 o reservado vai a 28–29, mas os demais caem para 133 de 162 e o total não sobe. Sem teto o total vai a 164 e o reservado não muda. É o que a F0 previu: a distância não separa o trecho certo do errado.
- **R-4.** Pesar título e seção puxa o documento de nome parecido. Quanto maior o peso, pior: até 148 de 195.
- **R-5.** As 950 perguntas custaram US$ 0,055 com o modelo de produção. Ganha 8 casos e perde 6. A PD-14 perde o objeto.

## 6. O que mudou no código

- `KnowledgeBackend.topK` (`src/lib/ai/knowledge-store.ts`), opcional. Ausente, vale `KNOWLEDGE_TOP_K`, que segue em 5: a base das contas não muda.
- `PLATFORM_KNOWLEDGE_TOP_K = 10` em `src/lib/ai/platform-store.ts`, o único lugar que liga a opção.
- O turno (`compose.ts`) e o teste de recuperação do console e da API do proprietário deixam de fixar o número e seguem a store. A ferramenta `search_knowledge` continua com 3.

## 7. Depende do mantenedor

1. **Publicar o código.** Até lá, produção segue com 5 trechos.
2. **Depois de publicar**, medir de novo com `linha-de-base.mjs --real` (cerca de 8 minutos) e comparar com 29 de 33 e 177 de 195.
3. **Revogar** as chaves do OpenRouter e de plataforma, se foram criadas só para esta medição.
