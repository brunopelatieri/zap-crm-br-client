# SPEC 091 — F0: estimativa de custo, base inicial, retenção e privacidade

| Campo    | Valor                                                                                                                                                                                                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status   | **Proposta para ratificação.** Documento de F0: não altera código, migração nem arquivo existente. As decisões A-1…A-18 e as pendências R-1, R-4 e R-5 seguem abertas até o mantenedor ratificar o quadro do §6.                                                                                                                     |
| Data     | 2026-12-09                                                                                                                                                                                                                                                                                                                           |
| SPEC     | [SPEC 091](./spec-091-assistente-da-plataforma-e-mcp-do-proprietario.md), F0 (§7), pendências R-1, R-4 e R-5 (§9)                                                                                                                                                                                                                    |
| Fontes   | `src/lib/ai/compose.ts`, `defaults.ts`, `chunk.ts`, `usage.ts`, `agent-loop.ts`, `openrouter-models.ts`, `tuning/mask.ts`; [`spec-089-f0-medicoes.md`](./spec-089-f0-medicoes.md); `supabase/setup/plans-seed*.sql`; [`planos-quotas-admin.md`](./context/planos-quotas-admin.md); catálogo público do OpenRouter lido em 2026-12-09 |
| Não lido | `.env*`, `.mcp.json`, `docs/deploy/` (regra do `AGENTS.md`). O banco `vn` **não** foi consultado: os nomes de plano vêm dos seeds e do levantamento da SPEC 089 F0 (2026-11-26)                                                                                                                                                      |
| Câmbio   | **US$ 1 = R$ 5,73** (cotação de referência de 2026-12-09, `open.er-api.com`: 5,7293). Não inclui IOF, spread do cartão nem imposto sobre a fatura do provedor. Todo valor em reais abaixo escala linearmente com o câmbio                                                                                                            |
| Preços   | **Todo preço de token abaixo está verificado**, com a fonte e a data na tabela do §1.2. O que **não** pôde ser verificado (taxa de recarga do OpenRouter, desconto de cache) está marcado "a confirmar" e fora das contas                                                                                                            |

---

## 1. Estimativa de custo (R-1)

### 1.1 Premissas, todas ajustáveis

Uma **mensagem** é uma pergunta do usuário e a resposta completa, com os passos de ferramenta que ela exigir. A quota `assistant_messages_month` conta **mensagens do usuário**, não chamadas ao modelo (proposta no §1.6).

| Parcela                                                     | Tokens | De onde vem                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt fixo (scaffold + prompt do dono + contexto da conta) |  1.500 | O scaffold da SPEC 089 (`buildSystemPrompt`) tem cerca de 2.500 caracteres em inglês, perto de 600 tokens. O scaffold do assistente (§5.2 da SPEC) é parecido. O prompt do proprietário tem teto de 20.000 caracteres (`AGENT_PROMPT_MAX_CHARS`); assumo ~2.000 caracteres em pt-BR (~600 tokens). O contexto da conta (plano, papel, idioma) soma ~200 |
| Definição das ferramentas                                   |  1.200 | `search_knowledge` mais cerca de 6 ferramentas de diagnóstico (A-8). A F0 da 089 mediu 597 tokens de entrada com **uma** ferramenta no Haiku (contra 144 no gpt-4.1-nano): o formato da Anthropic acrescenta ~450 de instrução fixa                                                                                                                     |
| Base recuperada                                             |  1.800 | `KNOWLEDGE_TOP_K = 5` trechos de até `DEFAULT_MAX_CHARS = 1200` caracteres (`chunk.ts`): até 6.000 caracteres, ~1.700 tokens em pt-BR, mais as marcas `<knowledge_excerpt>`                                                                                                                                                                             |
| Histórico da conversa                                       |  1.500 | O limite de código é 20 mensagens (`aiContextMessageLimit`). Média assumida: 3 trocas anteriores de ~150 tokens do usuário e ~350 da resposta. Pior caso: 3.000                                                                                                                                                                                         |
| Pergunta atual                                              |     60 | Pergunta curta em pt-BR                                                                                                                                                                                                                                                                                                                                 |
| Resposta final                                              |    350 | Teto de código `MAX_OUTPUT_TOKENS = 1024`. Média assumida: resposta de suporte de 4 a 6 frases                                                                                                                                                                                                                                                          |
| Passos de ferramenta de diagnóstico                         |    0,6 | Média de passos extras por mensagem: 50% das perguntas pedem um diagnóstico, 10% pedem dois. Cada passo extra reenvia o prompt inteiro mais a chamada (80 tokens) e o resultado (600). O código limita a 8 chamadas por resposta (`MAX_CALLS_PER_TURN`)                                                                                                 |
| Embedding da pergunta                                       |    150 | A pergunta mais uma segunda busca. `text-embedding-3-small`, US$ 0,02 por milhão: irrelevante                                                                                                                                                                                                                                                           |

**Resultado por mensagem (média):** entrada = 6.060 + 0,6 × 6.740 = **10.104 tokens**; saída = 350 + 0,6 × 80 = **398 tokens**; total **10.502 tokens**. Quase toda a conta é entrada, e a maior parcela é a base recuperada mais o histórico e as definições de ferramenta: é nelas que se corta custo, se for preciso.

**Pior caso** (histórico de 3.000 tokens, resposta de 1.024, 1,5 passo extra com resultado de 900): 20.370 de entrada e 1.144 de saída, **21.514 tokens**, o dobro da média.

### 1.2 Preços usados

| Modelo                          | Papel na comparação | US$ por milhão (entrada / saída) | Fonte e data da verificação                                                                                                                                                                                |
| ------------------------------- | ------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deepseek/deepseek-v4-flash`    | Barato (OpenRouter) | 0,09 / 0,18                      | Catálogo público `GET /api/v1/models` do OpenRouter, lido em 2026-12-09. Confere com a medição da 089 F0 de 2026-11-26                                                                                     |
| `anthropic/claude-haiku-5.5`    | Família Haiku       | 0,10 / 0,50                      | Skill `claude-api` (tabela de 2026-11-03: `claude-haiku-5-5`, vale até 100 mil tokens de prompt; acima disso 0,50 / 2,50, fora do nosso uso) **e** catálogo do OpenRouter de 2026-12-09. Os dois coincidem |
| `openai/gpt-5.4-mini`           | Intermediário       | 0,75 / 4,50                      | Catálogo público do OpenRouter, lido em 2026-12-09. É o modelo padrão do provedor `openai` em `defaults.ts`                                                                                                |
| `anthropic/claude-sonnet-5.5`   | Referência de teto  | 2,00 / 10,00                     | Skill `claude-api` (2026-11-03) e catálogo do OpenRouter (2026-12-09). Não é candidato; só mostra o que custa subir de patamar                                                                             |
| `openai/text-embedding-3-small` | Embeddings          | 0,02 / n/a                       | `GET /api/v1/embeddings/models`, 2026-12-09                                                                                                                                                                |

Limites do que "verificado" quer dizer: o catálogo público do OpenRouter traz o **preço de tabela** do roteador, não o que a fatura mostrará. O custo real de cada chamada é o `usage.cost` que a API devolve (SPEC 089 §1.2), e é ele que a tela de uso do console deve somar. **A confirmar** (nenhum entra nas contas): (a) taxa do OpenRouter na recarga de crédito, (b) IOF e spread do cartão na recarga em dólar, (c) desconto de cache de prompt, que o catálogo lista (Haiku 5.5: US$ 0,01 por milhão lido do cache) mas que não medi em chamada real.

### 1.3 Custo por mensagem

| Modelo                                     | US$ por mensagem (média) | R$ por mensagem (média) | R$ por mensagem (pior caso) |
| ------------------------------------------ | -----------------------: | ----------------------: | --------------------------: |
| `deepseek/deepseek-v4-flash`               |                 0,000984 |                  0,0056 |                      0,0117 |
| `anthropic/claude-haiku-5.5`               |                 0,001212 |                  0,0069 |                      0,0150 |
| `openai/gpt-5.4-mini`                      |                 0,009372 |                  0,0537 |                      0,1171 |
| `anthropic/claude-sonnet-5.5` (referência) |                 0,024191 |                  0,1386 |                      0,2990 |

O embedding soma US$ 0,000003 por mensagem e já está incluído.

Duas leituras que decidem o modelo:

1. **O "barato" quase não é mais barato que o Haiku**: 19% a menos por mensagem (R$ 0,0013), porque a entrada pesa quase igual nos dois (US$ 0,09 contra US$ 0,10) e a saída é pequena. Em contrapartida, na medição da 089 F0 o DeepSeek inventou preço sem base e o Haiku foi o único que não inventou. Para um assistente cuja regra é "só afirmar o que está na base" (A-7), a economia de R$ 0,0013 por mensagem não paga o risco.
2. **O intermediário custa 7,7 vezes o Haiku.** O gpt-5.4-mini só se justifica se o teste de recuperação da F3 mostrar que o Haiku erra o diagnóstico. Também não passou pelos testes de alucinação e de ferramentas da 089 F0: precisaria deles antes de ser padrão.

### 1.4 Custo por conta e por mês, em três cenários

Cenários: **10** mensagens (uso baixo, uma dúvida por semana), **60** (médio, duas por dia) e **300** (alto, dez por dia). Média das premissas do §1.1; valores em reais a R$ 5,73 por dólar.

| Modelo                                     | 10 msgs/mês | 60 msgs/mês | 300 msgs/mês |
| ------------------------------------------ | ----------: | ----------: | -----------: |
| `deepseek/deepseek-v4-flash`               |     R$ 0,06 |     R$ 0,34 |      R$ 1,69 |
| `anthropic/claude-haiku-5.5`               |     R$ 0,07 |     R$ 0,42 |      R$ 2,08 |
| `openai/gpt-5.4-mini`                      |     R$ 0,54 |     R$ 3,22 |     R$ 16,11 |
| `anthropic/claude-sonnet-5.5` (referência) |     R$ 1,39 |     R$ 8,32 |     R$ 41,58 |

Em dólar, para quem prefere a base de cobrança do provedor: Haiku US$ 0,012 / 0,073 / 0,364; gpt-5.4-mini US$ 0,094 / 0,562 / 2,812.

Para comparar com a receita: o plano Essencial custa R$ 149 por mês no seed genérico (R$ 500 no `plans-seed-vn.sql`). Uma conta no uso alto (300 mensagens) com Haiku custa R$ 2,08, ou 1,4% de R$ 149.

### 1.5 Sensibilidade

| Variação                                                                          | Efeito no Haiku, por mensagem                                                                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pior caso do §1.1                                                                 | R$ 0,0150 (2,2 vezes a média)                                                                                                                    |
| Raciocínio ligado (`default_effort: medium`, ~95 tokens extras medidos na 089 F0) | +US$ 0,00005 (+4%). A 089 recomenda desligar com `reasoning: { enabled: false }`; vale repetir aqui                                              |
| Câmbio a R$ 6,30 (+10%)                                                           | +10% em todos os valores em reais                                                                                                                |
| Cache de prompt no prefixo fixo (prompt + ferramentas, ~2.700 tokens)             | Economia estimada de US$ 0,00039 por mensagem (32%) **se** o OpenRouter repassar o desconto ao Haiku 5.5. **A confirmar**; não conta nos números |
| Cortar a base recuperada de 5 para 3 trechos                                      | −1.080 tokens de entrada (−10%); piora a cobertura                                                                                               |

### 1.6 Proposta

**Modelo padrão:** `anthropic/claude-haiku-5.5` via OpenRouter, o mesmo da SPEC 089 (`OPENROUTER_DEFAULT_MODEL`), com raciocínio desligado e `provider: { data_collection: 'deny' }` (089 D-5). Reaproveita o adaptador, a medição de custo (`usage.cost`) e o resultado da F0 da 089. O modelo continua texto livre no console.

**`assistant_messages_month` por plano.** Nomes de plano que existem: `free` (Grátis), `essential` (Essencial), `professional` (Profissional) e `enterprise` (Empresarial) nos seeds; no `vn`, segundo o levantamento de 2026-11-26, existem `free`, `essential`, `professional`, `unlimited` (Inicial, inativo), `vn_personal` e `valen_ranch_personal`. `enterprise` está comentado no `plans-seed-vn.sql` e não existe no `vn`.

| Plano (`code`)                                               | `platform_assistant_enabled` | `assistant_messages_month` | Custo máximo por conta/mês (Haiku, média) |
| ------------------------------------------------------------ | ---------------------------- | -------------------------: | ----------------------------------------: |
| `free` (Grátis)                                              | `true`                       |                         20 |                                   R$ 0,14 |
| `essential` (Essencial)                                      | `true`                       |                        100 |                                   R$ 0,69 |
| `professional` (Profissional)                                | `true`                       |                        300 |                                   R$ 2,08 |
| `enterprise` (Empresarial; só nos seeds, não no `vn`)        | `true`                       |                      1.000 |                                   R$ 6,95 |
| `unlimited` (Inicial), `vn_personal`, `valen_ranch_personal` | `true`                       |                        300 |                                   R$ 2,08 |

Por que o Grátis entra: é o plano que mais precisa de ajuda para conectar o primeiro número, e custa menos de R$ 0,15 por conta no teto. Os três planos privados ganham 300 porque são contas do círculo do mantenedor; ajustável sem código.

**Orçamento diário de tokens da plataforma (A-6):** **1.000.000 de tokens por dia** (entrada mais saída, somados de todas as contas). São ~95 mensagens por dia, quase 3 vezes a soma das quotas de hoje (960 mensagens por mês, 32 por dia). Regra para reajustar: **3 vezes a soma diária das quotas**, revista quando o número de contas crescer. Para ~100 contas (60 Grátis, 25 Essencial, 12 Profissional, 3 Empresarial, quotas somando 10.300 mensagens por mês) o valor seria **3.000.000 por dia**.

**Limite por usuário:** **10 mensagens por minuto** (A-6) e **40 mensagens por dia** por usuário, no máximo R$ 0,28 por usuário por dia com o Haiku. O limite diário pega o abuso dentro de uma conta de quota alta antes da quota mensal.

**Teto externo na chave do provedor:** a chave do OpenRouter do assistente deve ser **dedicada** (nunca a da 089 nem a de uma conta) e ter **limite de crédito de US$ 5 por mês** no começo (o teto teórico do orçamento diário é US$ 3,64, §1.7). A F0 da 089 já mostrou que o OpenRouter recusa com 402, sem cobrar, quando o limite da chave acaba. É a trava que vale mesmo se a regra de quota do código falhar.

**Regra de contagem:** uma mensagem do usuário consome **1 unidade** de quota, qualquer que seja o número de passos de ferramenta. O que protege contra o laço longo é o orçamento diário de tokens, não a quota.

**Falhar fechado quando a quota não existe no plano.** O padrão das quotas de uso do projeto é "chave ausente = ilimitado" (por exemplo `knowledge_documents` e `ai_tool_calls_month`). Para uma quota que gera custo isso é perigoso: um plano com `platform_assistant_enabled` ligado e sem `assistant_messages_month` ficaria ilimitado. A recomendação para a F1 é que `assistant_messages_month` ausente valha **0** (nenhuma mensagem) ou um padrão de código baixo. A decisão é do mantenedor (§4, pergunta 3); o ponto exato a conferir é `src/lib/limits/registry.ts`.

### 1.7 Custo mensal máximo resultante

"Máximo" quer dizer: toda conta gasta toda a quota, todo dia gasta todo o orçamento. Valem **dois tetos, e o menor prevalece**: a soma das quotas e o orçamento diário.

| Situação                                                                         |     Mensagens | Haiku (média) | DeepSeek | gpt-5.4-mini |
| -------------------------------------------------------------------------------- | ------------: | ------------: | -------: | -----------: |
| **Hoje**: 3 contas Grátis (20) e 3 privadas (300) = 960/mês                      |           960 |   **R$ 6,67** |  R$ 5,41 |     R$ 51,55 |
| Teto do **orçamento diário de 1 milhão** de tokens (pior mix de tokens)          | 1.390 a 2.860 |  **R$ 20,87** | R$ 16,31 |    R$ 163,22 |
| ~100 contas, soma das quotas = 10.300/mês, orçamento de 3 milhões/dia (pior mix) | 4.180 a 8.570 |  **R$ 62,61** | R$ 48,94 |    R$ 489,66 |

Leitura: com o Haiku, o custo máximo hoje é **R$ 6,67 por mês** pelas quotas, e **nunca passa de R$ 20,87** pelo orçamento diário, mesmo que alguém escreva um laço. Com cem contas, o teto de R$ 62,61 por mês. O gpt-5.4-mini multiplicaria tudo por 7,8. O pior mix de tokens é o do §1.1 (21.514 tokens por mensagem); o custo por milhão de tokens fica em US$ 0,121 no Haiku, 0,095 no DeepSeek e 0,950 no gpt-5.4-mini.

### 1.8 Como refazer a conta

Custo por mensagem (US$) = `(entrada × preço_entrada + saída × preço_saída) / 1.000.000 + embedding`, com `entrada = fixo + ferramentas + base + histórico + pergunta + passos_extra × (esse total + 80 + 600)` e `saída = resposta + passos_extra × 80`. Troque as premissas do §1.1 pelos números reais do `platform_assistant_usage` depois do primeiro mês: as colunas `tokens`, `custo` e `passos` da SPEC (§5.1) bastam para recalibrar. O custo real vem do `usage.cost` do OpenRouter, não desta estimativa.

---

## 2. Inventário da base inicial (R-4)

### 2.1 O que existe em `docs/`

Achado principal: **quase nada em `docs/` foi escrito para o cliente final.** O único guia de uso pensado para quem opera uma conta é `teste-ab-disparos.md`. Os demais guias são do operador do SaaS, do desenvolvedor ou do agente de código. Por isso a base inicial é, na prática, **escrita nova** (§2.2), com os `docs/` atuais como fonte de fatos.

"Segredo ou detalhe de deploy?" quer dizer: nome de variável de ambiente com função de segredo (`PLATFORM_ADMIN_SECRET`, `AUTOMATION_CRON_SECRET`, `service_role`), cabeçalho `x-admin-secret`, SQL de operação, acesso à VPS, Traefik/Swarm, ou o contorno técnico que só o operador deve conhecer. O critério foi uma busca por esses termos, mais a leitura do cabeçalho e do sumário de cada arquivo; não li todos os arquivos por inteiro.

| Caminho                                                                                                                                           | Público                           | Segredo ou detalhe de deploy?                                              | Recomendação                                  | Motivo                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/teste-ab-disparos.md`                                                                                                                       | Cliente final (operador de conta) | Não                                                                        | **Incluir** (revisão leve)                    | Único guia de cliente que existe. Sem marcador sensível. Revisar: o cabeçalho aponta para a SPEC 044 e há um "roteiro de validação" de 5 minutos que serve de exemplo para o usuário, mas os links para SPEC saem                                                                |
| `docs/mcp.md`                                                                                                                                     | Cliente técnico / integrador      | Não (só placeholders de chave)                                             | **Incluir**, só o conjunto de conta           | Responde "como conecto o Claude Desktop ao meu CRM". Sem marcador sensível. Quando o conjunto `platform` da SPEC 091 for documentado ali, essa parte **não pode** entrar na base (público errado). Hoje o arquivo tem alterações locais não commitadas: ingerir depois do commit |
| `docs/public-api.md`                                                                                                                              | Desenvolvedor / integrador        | Não                                                                        | **Reescrever** (resumo de ~3 KB)              | 129 KB, uma referência de endpoint por endpoint. Ingerida inteira, vira ~110 trechos que diluem a busca e brigam com os guias de uso. Um resumo cobre chaves, escopos, limites e webhooks de saída; o detalhe fica com o link do guia                                            |
| `docs/guia-console-do-proprietario.md`                                                                                                            | Operador (proprietário do SaaS)   | **Sim**: variáveis de ambiente (§14), `PLATFORM_*`, mapa de arquivos (§18) | **Excluir** (aproveitar §10 e §11 como fonte) | O cliente não vê o `/admin`. 65 KB de operação interna. As seções "autosserviço do cliente" (§10) e "vencimento de plano" (§11) são a fonte do guia de planos do cliente, reescrito                                                                                              |
| `docs/guia-operacao-planos-e-quotas.md`                                                                                                           | Operador                          | **Sim**: `x-admin-secret`, SQL de operação, `platform_settings`            | **Excluir** (aproveitar o §12 como fonte)     | O §12 ("o que acontece quando um limite é atingido") é a melhor fonte para o guia de cotas do cliente, mas o arquivo mistura isso com o segredo de operador                                                                                                                      |
| `docs/comandos-desenvolvimento.md`                                                                                                                | Desenvolvedor                     | Sim (`.env`, validação)                                                    | **Excluir**                                   | Comandos `npm`; nenhuma pergunta de cliente cai aqui                                                                                                                                                                                                                             |
| `docs/context/*.md` (20 arquivos, ~330 KB; `status.md` sozinho 151 KB)                                                                            | Desenvolvedor e agente de código  | Sim (RLS, cron, `AUTOMATION_CRON_SECRET`, VPS, Docker)                     | **Excluir**                                   | Roteamento interno para quem edita código. Os fatos de produto neles (por exemplo as 8 regras do bloqueio em `planos-quotas-admin.md`) vão para os guias novos, reescritos para o cliente                                                                                        |
| `docs/references/mobile_number_brasil_guide.md`                                                                                                   | Desenvolvedor                     | Não                                                                        | **Reescrever** (FAQ de 1 página)              | 25 KB com regex, DDDs e código. O cliente só precisa de "como digitar o número, nono dígito, formato com 55"                                                                                                                                                                     |
| `docs/references/EVOLUTION_GO_REFERENCE.md`, `evolution-go-multitenant-chat-integration.md`, `evolution_go_crm_spec.md`                           | Desenvolvedor                     | Sim (infra da VPS, instâncias)                                             | **Excluir**                                   | Detalhe de infraestrutura do QRCode. O que o cliente precisa saber sobre o QRCode vai no guia "Conectar o número"                                                                                                                                                                |
| `docs/references/guia_consumo_webhook_repetidor_meta.md`, `example_webhook_whatsapp_meta_cloud_api.md`                                            | Desenvolvedor / integrador        | Não (1 marcador)                                                           | **Excluir**                                   | Repetidor do webhook da Meta (SPEC 088) e exemplo de payload. Pergunta rara de cliente técnico; pode virar um item do resumo da API se aparecer nas conversas                                                                                                                    |
| `docs/references/flows-forms-lib-architecture.md`                                                                                                 | Desenvolvedor                     | Não                                                                        | **Excluir**                                   | Arquitetura de código                                                                                                                                                                                                                                                            |
| `docs/references/agentes-ia/*` e `docs/references/mcp/*`                                                                                          | Desenvolvedor                     | Sim (SQL, scripts, código)                                                 | **Excluir**                                   | Guias de reprodução do código dos módulos                                                                                                                                                                                                                                        |
| `docs/templates_email_send/*`                                                                                                                     | Operador / desenvolvedor          | Não                                                                        | **Excluir**                                   | Modelos de e-mail do Supabase Auth e o prompt que os gerou                                                                                                                                                                                                                       |
| `docs/deploy/*` e `docs/plano-implantacao-vps-zap-local-ia-br.md`                                                                                 | Operador                          | **Sim**                                                                    | **Excluir, sem ler**                          | Acesso à VPS e plano de implantação. `docs/deploy/` é vedado pelo `AGENTS.md`; o plano foi classificado pelo nome e por 19 ocorrências de termos de infraestrutura                                                                                                               |
| `docs/plano-implantacao-spec-065.md`                                                                                                              | Operador                          | Não verificado                                                             | **Excluir**                                   | Plano de implantação de uma SPEC passada                                                                                                                                                                                                                                         |
| `docs/spec-*.md`, `docs/prd-*.md`, `*-teste-manual*` (69 arquivos)                                                                                | Desenvolvedor e mantenedor        | Parte sim (SPECs de cron, VPS, exclusão de conta)                          | **Excluir; usar como fonte**                  | Desenho técnico, não instrução de uso. Mas contêm os fatos para os guias novos (lista no §2.2). Os roteiros de teste manual têm passo a passo de tela, boa matéria-prima                                                                                                         |
| `docs/issues_resolved/*` (inclui SQL de recuperação de 2026-10-06)                                                                                | Desenvolvedor                     | **Sim** (SQL e rastro de dados de clientes)                                | **Excluir, firme**                            | O SQL de recuperação da cascata de 1.627 contatos pode trazer identificadores de dados reais. Nunca na base                                                                                                                                                                      |
| `docs/prompt*` (5 arquivos mais `docs/prompt/`), `docs/i18n-implementation-report.md`, `docs/spec-089-f0-fixtures/`, `docs/spec-089-f4-fixtures/` | Agente de código / desenvolvedor  | Fixtures anonimizadas, o resto não                                         | **Excluir**                                   | Prompts de sessão, relatório e fixtures de teste                                                                                                                                                                                                                                 |

Resumo: **2 guias entram** (`teste-ab-disparos.md`, `mcp.md`), **3 são reescritos em resumo** (`public-api.md`, `mobile_number_brasil_guide.md` e o item "chaves e webhooks" para o cliente técnico), e **todo o resto sai**. A base de produto nasce com os guias novos do §2.2.

### 2.2 Guias de cliente que faltam

Cada guia: um arquivo de 2 a 5 KB, em pt-BR, sem nome de variável de ambiente, sem SQL, sem nome de arquivo do repositório. Fala com o dono da conta ("você"), nomeia as telas como elas aparecem na interface. Pergunta que o guia não responde é a que o assistente deve escalar.

Sugestão de local para o fonte versionado: `docs/guias-cliente/NN-<assunto>.md`, carregados no console `/admin/assistant` (ou pelo MCP do proprietário, F4). A F0 não cria esses arquivos.

**G-1. Conectar o número de WhatsApp (oficial e QRCode)**
Fontes: `context/whatsapp-cloud.md`, `context/canais-e-qrcode.md`, `prd-047`, `spec-048`, `spec-064`.

1. Os dois tipos de canal: WhatsApp oficial (Cloud API, da Meta) e QRCode; o que cada um permite e o que o seu plano inclui.
2. Conectar o número oficial: o que preparar na Meta (conta WhatsApp Business, número, token) e onde colar em Configurações.
3. Conectar por QRCode: escanear, quanto tempo vale o código, o que fazer se expirar.
4. Mais de um número: cada número é um canal, com a própria credencial; qual canal responde em cada conversa.
5. O número caiu ou desconectou: sintomas, como reconectar e quando o QRCode precisa ser escaneado de novo.
6. Pagamento pendente na Meta (erro `131042`): o que significa, que a cobrança é da Meta e como regularizar.
7. Perguntas rápidas: formato do número, limite de números do plano, trocar o número de canal.

**G-2. Templates de mensagem e seus status**
Fontes: `context/whatsapp-cloud.md`, `src/lib/template-status.ts`, issues resolvidas de 2026-07 (só para saber os erros comuns).

1. Para que serve o template e quando ele é obrigatório (conversa fora da janela de 24 horas, disparos).
2. Criar um template: categoria (Marketing, Utilidade, Autenticação), variáveis, cabeçalho com imagem, botões.
3. Status e o que fazer: rascunho, em análise, aprovado, rejeitado, pausado, desativado, em recurso, em exclusão.
4. Por que a Meta rejeita e como reescrever.
5. O template pertence à conta WhatsApp Business do número: por que ele não aparece (ou dá "template não existe") ao trocar de canal.
6. Quanto tempo leva a aprovação e o que fazer enquanto espera.
7. Janela de 24 horas: o que dá para enviar dentro e fora dela.

**G-3. Agendamentos: por que não disparam**
Fontes: `context/automacoes-cron.md`, `spec-046`, `spec-045`, `context/whatsapp-cloud.md` (§Disparos). A causa de agendador parado é do operador: o guia manda escalar, sem detalhe de infraestrutura.

1. O que é "Agendado": disparos, automações com espera e gatilhos por horário.
2. Verificação em 5 passos, na ordem: canal conectado, template aprovado, conta com plano em dia, horário permitido de envio, audiência com contatos válidos.
3. O horário permitido de envio (o sistema bloqueia fora dele) e o fuso.
4. Limite do número (tier da Meta) e cota do plano: quando o disparo para sozinho.
5. Janela de 24 horas em reengajamento e em automações.
6. "Está agendado e nunca saiu, sem erro nenhum": é do lado da plataforma; o que levar ao suporte (nome do disparo, horário previsto, canal).
7. Como ver o resultado e o histórico depois que sai.

**G-4. Funis de vendas (pipelines)**
Fontes: `context/inbox-atribuicao.md`, `spec-043`, `spec-inbox-kanban-integration`.

1. O que é um funil e uma etapa; criar e ordenar etapas.
2. Negócios (cards): criar, mover, valor, responsável.
3. Ligar o negócio ao contato e à conversa do inbox.
4. Etiquetas e campos personalizados no funil.
5. Quem vê o quê: papéis e escopo de contatos.
6. Mover etapa dispara automação? (ligação com o guia de automações).
7. Limites do plano relacionados.

**G-5. Disparos em massa**
Fontes: `context/whatsapp-cloud.md`, `teste-ab-disparos.md`, `spec-069`, `spec-070`, `spec-044`.

1. Antes de disparar: plano com disparo liberado, canal oficial, template aprovado, opt-out.
2. Montar a audiência: filtros, importação de planilha, segmentos.
3. "Checar antes de disparar": o que a checagem de números faz e como ler o resultado.
4. Rascunho, edição, agendamento e envio.
5. Limites: tier da Meta por disparo, horário permitido, cota diária.
6. Teste A/B (resumo e remissão ao guia existente).
7. Resultado: entregues, lidos, falhas, e o que cada erro comum quer dizer.
8. Boas práticas para não ser bloqueado (frequência, qualidade, opt-out).

**G-6. Automações e Flows**
Fontes: `context/automacoes-cron.md`, `context/flows.md`, `spec-046`, `spec-045`, `spec-049`.

1. Quando usar automação e quando usar Flow.
2. Gatilhos: mensagem recebida, palavra-chave, horário, janela de 24 horas.
3. Passos: enviar mensagem, esperar, aplicar etiqueta, mudar etapa do funil, chamar a IA.
4. Teste antes de ligar e como ver a execução.
5. A automação ativa tem prioridade sobre a resposta automática da IA da conta (o agente só responde quando nenhuma automação ativa casa).
6. Canal alternativo quando o principal falha.
7. Por que uma automação travou numa espera (resumo e escalada).

**G-7. Planos, cotas e vencimento**
Fontes: `context/planos-quotas-admin.md`, `guia-operacao-planos-e-quotas.md` §12, `guia-console-do-proprietario.md` §10 e §11, `prd-058`.

1. O que cada plano inclui e onde ver o seu uso (aba "Plano e uso").
2. O que são as cotas (contatos, membros, canais, formulários, respostas, mensagens do assistente) e como o uso é contado.
3. O que acontece quando uma cota acaba: a ação é recusada com uma mensagem clara, nada é apagado.
4. Pedir troca de plano: como, quanto demora e o que muda.
5. Vencimento: o que acontece no dia, o que muda com o plano "suspenso" e o que continua funcionando.
6. Recursos que dependem do plano (IA, Flows, API, disparos, formulários, área do contato) e como saber se o seu inclui.
7. Pagamento: como é registrado e onde ver (a política comercial é conteúdo do proprietário, §2.3).

**G-8. Equipe e papéis**
Fontes: `context/auth-e-conta.md`, `spec-041`, `spec-042`.

1. Os quatro papéis: titular (`owner`), administrador, atendente e leitor; o que cada um faz.
2. Convidar alguém por link e o que acontece quando o convite expira.
3. Mudar o papel ou remover um membro.
4. Limites de membros por papel no plano.
5. Atribuir conversas e contatos; o que o atendente enxerga.
6. Segurança: senha forte, redefinição de senha, e-mail confirmado.
7. Quem pode usar o assistente (hoje titular e administrador, A-4).

**G-9. Conta bloqueada**
Fontes: `context/planos-quotas-admin.md` (regras 6 e 7), `spec-062`, `prd-061`. Cuidado de conteúdo: o guia **não** dá o motivo de nenhum bloqueio específico e **não** detalha o que o proprietário vê.

1. O que é a tela "conta bloqueada" e por que você a vê.
2. Bloqueio da conta inteira e bloqueio de um usuário: a diferença.
3. O que continua e o que para: os dados ficam guardados e nada é apagado; as mensagens recebidas continuam chegando; os envios param.
4. Como pedir a revisão do bloqueio: o contato do suporte e o que informar.
5. Plano vencido ou suspenso não é bloqueio.
6. Bloquear não é excluir: a exclusão da conta é outra ação, do titular, sem desfazer.
7. O assistente não aparece em conta bloqueada (A-4/§5.4).

### 2.3 Quem escreve, em que ordem

- **Ordem de prioridade**, pela probabilidade de pergunta: G-1, G-3, G-2, G-7, G-5, G-6, G-8, G-4, G-9. Os três primeiros cobrem a maior parte dos "não funciona".
- **Quem escreve:** rascunho de um modelo, a partir dos documentos de fonte listados em cada guia; **revisão do mantenedor** antes de entrar na base. Recomendo o Sonnet 5.5 para os rascunhos (tarefa de escrita com fonte, sem decisão de arquitetura) e o Opus 5.5 só para a revisão cruzada dos guias G-3 e G-9, que tocam em causa interna e em bloqueio. Cada guia revisado tem data e responsável no cabeçalho.
- **Além dos guias**, a base precisa de **conteúdo que só o proprietário tem**: preços e política de reembolso, canais e horário de suporte, e uma FAQ comercial. Sem isso o assistente vai escalar toda pergunta comercial.
- **Teste de aceitação da base**: 30 perguntas reais de clientes, com a resposta esperada, rodadas no "teste de recuperação" do console antes de ligar o widget. O limiar de distância `KNOWLEDGE_MAX_DISTANCE = 0,55` foi calibrado em base sintética e ainda aguarda reconferência numa conta real (089 F3); a base do produto é o primeiro caso de uso real.

---

## 3. Retenção e privacidade (R-5)

Nada neste capítulo é parecer jurídico. A LGPD e o texto da política de privacidade do SaaS pedem revisão de quem responde por ele (§4, pergunta 13).

### 3.1 Prazo de retenção

**Confirmo os 90 dias** da A-11 para o **conteúdo** das conversas (`platform_assistant_threads` e `platform_assistant_messages`), contados da **última mensagem** do fio. Razões: bate com o prazo que o projeto já usa para dado operacional da IA (`ai_tool_calls` sai com 90 dias, `purge_ai_tool_calls`); basta para o proprietário ler o que foi escalado e melhorar a base; e é curto o bastante para um dado que pode conter, por descuido do usuário, informação de terceiros.

Ajustes que proponho:

| Dado                                                               | Retenção proposta                                                                                                                                                                        | Motivo                                                                                                                                     |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Conteúdo das conversas (`threads`, `messages`)                     | **90 dias** desde a última mensagem. A limpeza roda numa fase do cron existente (como `purge_ai_tool_calls`)                                                                             | A-11                                                                                                                                       |
| Registro de escalada (resumo mascarado, estado)                    | **90 dias** depois de resolvido. Rede de segurança (S-1, migração 118): a aberta sai com **180 dias**, e a que perdeu o fio (usuário apagou a conversa) sai **90 dias** depois de aberta | Precisa sobreviver ao fio apagado pelo usuário (§3.4), para o suporte não perder o pedido em andamento                                     |
| Uso (`platform_assistant_usage`: tokens, custo, passos, sem texto) | **13 meses**                                                                                                                                                                             | Não tem conteúdo. Precisa cobrir o comparativo ano contra ano e a revisão de quotas. Mantém `account_id` com `SET NULL` ao excluir a conta |
| Conversas da conta excluída                                        | Apagar **junto** (cascata, já prevista no §5.1 da SPEC)                                                                                                                                  | Exclusão da conta é eliminação                                                                                                             |

### 3.2 Rascunho do aviso do widget

Mostrado na primeira abertura e sempre disponível por um link "Privacidade" no rodapé do painel. Não é caixa de aceite obrigatória: é informação.

**pt-BR**

> O Assistente responde com base nos guias do ZAP CRM BR e no estado da sua conta. As conversas ficam guardadas por 90 dias para a equipe do produto melhorar as respostas, e dados pessoais reconhecidos (e-mail, telefone, CPF, CNPJ) são ocultados antes de irem ao provedor de IA. Não digite senhas nem dados de clientes finais. Você pode apagar esta conversa quando quiser.

**English**

> The Assistant answers from the ZAP CRM BR guides and the state of your account. Conversations are kept for 90 days so the product team can improve the answers, and recognised personal data (e-mail, phone, CPF, CNPJ) is hidden before it reaches the AI provider. Do not type passwords or your customers' personal data. You can delete this conversation at any time.

Chaves sugeridas: `Assistant.privacyNotice`, `Assistant.privacyLink`, `Assistant.deleteThread` nos dois dicionários.

### 3.3 O que é mascarado antes de ir ao provedor

Reaproveitar `maskPersonalData` (`src/lib/ai/tuning/mask.ts`), já testado e usado na SPEC 089 F7, aplicado:

- à **pergunta do usuário** antes de ir ao provedor **e** antes de gravar;
- ao **resultado de cada ferramenta de diagnóstico** antes de voltar ao modelo (um resultado nunca deve trazer dado de contato; as ferramentas devolvem contagens, estados e códigos, não nome nem telefone);
- passando o **nome do usuário logado** em `knownNames`.

| Mascarado (marca)               | Como                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| E-mail (`[e-mail]`)             | Padrão de endereço, em qualquer ponto do texto e dentro de links                                                                 |
| Telefone (`[telefone]`)         | Qualquer sequência de 8 ou mais dígitos, com pontuação ou espaço (conservador de propósito)                                      |
| CPF (`[cpf]`) e CNPJ (`[cnpj]`) | CNPJ com ou sem pontuação; CPF com pontuação, ou 11 dígitos que passam nos dígitos verificadores                                 |
| Outros                          | RG, cartão (validado por Luhn), CEP, endereço de rua, placa, link `wa.me` ou `api.whatsapp.com`, nome conhecido e "meu nome é …" |
| Preservado                      | UUID, números com menos de 8 dígitos, datas com ponto ou traço                                                                   |

O que **não** se consegue mascarar: nome de um terceiro digitado em texto livre, dado sensível descrito em palavras, e identificadores curtos. Por isso o aviso diz "reconhecidos" e pede ao usuário para não digitar dado de cliente final.

Efeito colateral aceito: um número longo digitado pelo usuário que **não** é telefone (um identificador da Meta de 15 dígitos, por exemplo) também vira `[telefone]`. As ferramentas de diagnóstico buscam esses identificadores no banco pela sessão do usuário, então o modelo não precisa do dígito digitado.

**Decisão de armazenamento (recomendada):** gravar **só o texto mascarado**, o mesmo que foi ao provedor. O console mostra ao proprietário o que ele precisa para melhorar a base, sem dado pessoal. Preço: o histórico que o usuário vê ao reabrir o painel traz as marcas (`[telefone]`) no lugar do valor. Dentro da mesma sessão a interface mantém o texto original no navegador.

Reaproveitar também a opção do provedor `provider: { data_collection: 'deny' }` (089 D-5), para que o OpenRouter só roteie para endpoints que não guardem dado para treino.

### 3.4 O usuário apagar a própria conversa

Recomendo **permitir**: botão "Apagar esta conversa" no widget, que apaga `threads` e `messages` do fio (apagamento real, não marca).

| Prós                                                                               | Contras                                                                                                                  |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Atende o direito de eliminação da LGPD sem processo manual do mantenedor           | O proprietário perde material para melhorar a base e para reproduzir uma resposta errada                                 |
| Dá confiança para o usuário perguntar sem medo de ficar registrado                 | Some a prova do que o assistente disse (um cliente pode alegar que o assistente prometeu um recurso que o plano não tem) |
| Custo de desenvolvimento baixo: uma rota `DELETE` por fio, com a sessão do usuário | Apagar um fio **já escalado** não recolhe o resumo que já foi para o e-mail ou o webhook do suporte (A-10)               |

Mitigações propostas: (1) a linha de **uso** (tokens e custo, sem texto) permanece, então nenhuma disputa de custo se perde; (2) o **registro de escalada** com o resumo mascarado sobrevive ao apagamento do fio, e o aviso do botão diz isso quando o fio foi escalado ("o resumo já enviado ao suporte não é apagado"); (3) a rota de apagamento só aceita o fio do próprio usuário logado (sessão por cookie, sem `service_role` no navegador); o console do proprietário não ganha botão de apagar fio alheio; (4) a exclusão registra uma linha em `platform_audit_log` só com o identificador do fio e da conta, sem texto.

---

## 4. Perguntas em aberto para o mantenedor

Cada pergunta traz a minha recomendação. Marcadas `[R-1]`, `[R-4]`, `[R-5]` quando respondem a uma pendência da SPEC.

1. **[R-1] Modelo padrão.** Recomendo `anthropic/claude-haiku-5.5` via OpenRouter, o mesmo da 089: 19% mais caro que o "barato" (R$ 0,0013 por mensagem) e o único que não inventou fato sem base na medição da 089 F0. Alternativa: o DeepSeek, se o custo for decisivo. Não recomendo o gpt-5.4-mini como padrão (7,7 vezes o custo, sem medição de alucinação).
2. **[R-1] Quotas por plano.** Recomendo Grátis 20, Essencial 100, Profissional 300, Empresarial 1.000 e os três planos privados 300 (§1.6). Concorda, e o Grátis deve mesmo ter o assistente?
3. **[R-1] Quota ausente.** Recomendo que `assistant_messages_month` ausente valha **0** (falha fechada), em oposição ao "ausente = ilimitado" de `knowledge_documents` e `ai_tool_calls_month`. A F1 confere o `registry.ts`. Aceita a exceção?
4. **[R-1] Orçamento diário e limite por usuário.** Recomendo 1.000.000 de tokens por dia (3.000.000 perto de 100 contas), 10 mensagens por minuto e 40 por dia por usuário.
5. **[R-1] Chave do provedor.** Recomendo uma chave do OpenRouter **dedicada ao assistente**, com limite de US$ 5 por mês no início, separada da chave usada nas medições da 089 (essa deve ser revogada, como a F0 da 089 já pedia). Quem recarrega e com que cartão?
6. **[R-1] Raciocínio e cache.** Recomendo raciocínio desligado no assistente e medir o cache de prompt do Haiku na F1 (economia estimada de 32%, **a confirmar**). Autoriza a F1 a medir?
7. **[R-4] Quem escreve e revisa os guias.** Recomendo rascunho por modelo a partir das fontes do §2.2 e revisão do mantenedor, na ordem G-1, G-3, G-2, G-7, G-5, G-6, G-8, G-4, G-9. Há prazo desejado para ligar o widget?
8. **[R-4] Idioma da base.** Recomendo **só pt-BR** na versão 1. O assistente responde no idioma da interface (`NEXT_LOCALE`) mesmo com a base em pt-BR, porque o embedding é multilíngue. Revisitar se houver conta em inglês com volume.
9. **[R-4] Conteúdo comercial.** Quem fornece preços, política de reembolso, contato e horário de suporte? Sem esse texto, o assistente escala toda pergunta comercial. Recomendo um documento único "Política comercial e suporte", escrito pelo mantenedor, de 1 página.
10. **[R-4] `mcp.md` e `public-api.md`.** Recomendo incluir `mcp.md` (só o conjunto de conta) depois de commitado e reescrever `public-api.md` em resumo de ~3 KB. Concorda em manter o conjunto `platform` **fora** da base para sempre?
11. **[R-5] Retenção.** Confirmo 90 dias para o conteúdo, 90 dias para o registro de escalada resolvido e 13 meses para o uso (§3.1). Ratifica?
12. **[R-5] Armazenar só o texto mascarado**, com o custo de o histórico reaberto mostrar marcas (§3.3). Aceita, ou prefere guardar o original e mascarar só ao ir ao provedor e no console?
13. **[R-5] Aviso e política de privacidade.** Recomendo aviso informativo na primeira abertura e link permanente (§3.2), sem caixa de aceite. A política de privacidade do SaaS precisa citar o assistente, o provedor de IA e o prazo; quem revisa o texto jurídico?
14. **[R-5] Apagar a própria conversa.** Recomendo permitir, com as mitigações do §3.4. Ratifica?
15. **Avaliação antes de ligar.** Recomendo não ligar o widget em plano nenhum antes da base passar nas 30 perguntas reais do §2.3 e da revisão de segurança da F6. Concorda em tornar isso um critério de saída da F3, não só da F6?

---

## 5. O que esta F0 não cobre

- Não cria nem altera migração, quota, plano, seed ou arquivo da base. Os valores do §1.6 são proposta; aplicar no `vn` exige a confirmação do mantenedor (regra do `AGENTS.md`).
- Não mediu alucinação nem ferramentas em modelo nenhum. As conclusões de qualidade vêm da 089 F0, que testou Haiku 5.5, gpt-4.1-nano, `deepseek-v4-flash`, Mistral Small e Gemini 2.5 Flash Lite. O `gpt-5.4-mini` não passou por esse teste.
- Não leu o `vn`: o número de contas e os nomes de plano de hoje são os de 2026-11-26 e podem ter mudado.
- Nenhuma chamada paga foi feita. O catálogo do OpenRouter e a cotação são endpoints públicos sem chave.

---

## 6. Decisão proposta × quem ratifica

Todas as ratificações são do **mantenedor** (Bruno Pelatieri). A coluna "Quem ratifica" distingue quem **além dele** precisa opinar antes, quando há.

| Item                                                             | Decisão proposta pela F0                                                                                                                                                                                               | Quem ratifica                                                        |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **R-1** modelo padrão                                            | `anthropic/claude-haiku-5.5` via OpenRouter, raciocínio desligado, `data_collection: 'deny'`                                                                                                                           | Mantenedor                                                           |
| **R-1** quotas por plano (A-5)                                   | Grátis 20, Essencial 100, Profissional 300, Empresarial 1.000, privados 300; ausente = 0                                                                                                                               | Mantenedor (é decisão comercial)                                     |
| **R-1** orçamento e limites (A-6)                                | 1.000.000 tokens por dia (3.000.000 perto de 100 contas); 10 por minuto e 40 por dia por usuário                                                                                                                       | Mantenedor                                                           |
| **R-1** chave do provedor (A-3)                                  | Chave dedicada, limite US$ 5 por mês, cifrada como as de conta, nunca devolvida por rota                                                                                                                               | Mantenedor (quem paga e recarrega)                                   |
| **R-1** custo máximo aceito                                      | R$ 6,67 por mês hoje; teto de R$ 20,87 pelo orçamento diário (Haiku, R$ 5,73 por dólar)                                                                                                                                | Mantenedor                                                           |
| **R-4** base inicial (A-7)                                       | 2 guias entram, 3 viram resumo, o resto sai; 9 guias de cliente novos, em ordem de prioridade (§2)                                                                                                                     | Mantenedor (revisa cada guia antes de entrar)                        |
| **R-4** conteúdo comercial                                       | Documento "Política comercial e suporte" fornecido pelo mantenedor                                                                                                                                                     | Mantenedor                                                           |
| **R-5** retenção (A-11)                                          | 90 dias para conteúdo e escalada resolvida; 13 meses para uso                                                                                                                                                          | Mantenedor; texto da política: quem responde juridicamente pelo SaaS |
| **R-5** mascaramento                                             | `maskPersonalData` na pergunta, nos resultados de ferramenta e antes de gravar; só texto mascarado armazenado                                                                                                          | Mantenedor                                                           |
| **R-5** aviso do widget                                          | Texto do §3.2, informativo, sem caixa de aceite                                                                                                                                                                        | Mantenedor; revisão jurídica do texto                                |
| **R-5** apagar a própria conversa                                | Permitir, com as mitigações do §3.4                                                                                                                                                                                    | Mantenedor                                                           |
| A-10 escalar para o suporte                                      | Sem objeção. O resumo enviado é mascarado e o registro de escalada sobrevive ao apagamento do fio                                                                                                                      | Mantenedor                                                           |
| A-1, A-2, A-4, A-8, A-9, A-12 a A-18 (arquitetura, acesso e API) | Fora do escopo da F0. Nada na estimativa, no inventário ou na privacidade conflita com elas. A-8 ganha uma regra de privacidade: ferramenta de diagnóstico devolve contagens, estados e códigos, nunca dado de contato | Mantenedor, na sessão de controle                                    |
| A-19 (sem exclusão por MCP ou API de plataforma)                 | Já ratificada em 2026-11-26. Este documento não toca nela                                                                                                                                                              | —                                                                    |

---

## Comando de commit (manual, pelo mantenedor)

```powershell
git add docs/spec-091-f0-estimativa-e-base.md
git commit -m "docs(spec-091): F0 - estimativa de custo, inventario da base, retencao e privacidade do assistente" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
