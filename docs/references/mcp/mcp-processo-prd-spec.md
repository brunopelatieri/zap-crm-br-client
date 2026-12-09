# Servidor MCP de gestão — processo de PRD, SPEC e implementação

> **O que é este documento.** O processo que levou a SPEC 090 do ZAP CRM BR de um pedido de uma linha ("pelo MCP, criar, gerenciar, editar e excluir os recursos") à produção em nove dias de calendário (2026-11-26 a 2026-12-04), escrito para ser **repetido em outro projeto**: os modelos de PRD, SPEC, inventário e roteiro manual, a ordem das fases, a escolha de modelo por etapa, os prompts prontos e o que economiza tokens e retrabalho. A arquitetura está em [`mcp-referencia.md`](./mcp-referencia.md) ("seção N" daqui em diante é **deste** arquivo; "referência, seção N" é daquele).
>
> **De onde vem.** Da SPEC 090, do inventário da F0, do roteiro manual e do registro da F8 do original, lidos em 2026-12-04, e das lições de implementação do mantenedor. Datas e números são do original e servem de ordem de grandeza, não de meta.

---

## Sumário

1. [Por que um processo próprio](#1-por-que-um-processo-próprio)
2. [O ciclo, de ponta a ponta](#2-o-ciclo-de-ponta-a-ponta)
3. [Qual modelo em cada etapa](#3-qual-modelo-em-cada-etapa)
4. [Modelo de PRD](#4-modelo-de-prd)
5. [Modelo de SPEC](#5-modelo-de-spec)
6. [Fases e definição de pronto](#6-fases-e-definição-de-pronto)
7. [Um serviço, duas portas: extrair sem mudar comportamento](#7-um-serviço-duas-portas-extrair-sem-mudar-comportamento)
8. [As decisões que a SPEC precisa tomar](#8-as-decisões-que-a-spec-precisa-tomar)
9. [Modelo do inventário (F0)](#9-modelo-do-inventário-f0)
10. [Revisão de segurança e de código](#10-revisão-de-segurança-e-de-código)
11. [Modelo de roteiro de teste manual](#11-modelo-de-roteiro-de-teste-manual)
12. [Rollout e publicação](#12-rollout-e-publicação)
13. [Prompts prontos](#13-prompts-prontos)
14. [Economia de tokens, tempo e retrabalho](#14-economia-de-tokens-tempo-e-retrabalho)
15. [Lições do original](#15-lições-do-original)

---

## 1. Por que um processo próprio

Um servidor MCP de gestão parece uma tarefa de integração ("embrulhar a API em ferramentas"). No original, o MCP foi a menor parte. **Como o MCP só faz o que a API pública faz, a SPEC de MCP é, na prática, a ampliação da API pública**, com o MCP acompanhando endpoint a endpoint (SPEC 090 §1). O custo real esteve em:

- descobrir **onde mora a regra** de cada recurso (parte estava dentro de rotas de 180 linhas) e extraí-la para um serviço sem mudar o comportamento do painel;
- funções e gatilhos do banco que dependiam da sessão do usuário e **quebram** com a credencial de máquina;
- estados reais dos recursos (não havia estado "cancelado" para disparo, por exemplo) e corridas com agendadores;
- decisões de segurança que não têm resposta técnica única (o que pode ser ligado por um assistente? o que só o painel faz?).

Por isso o processo põe **decisão e inventário antes de código**, e uma fase por recurso depois de uma fundação comum.

---

## 2. O ciclo, de ponta a ponta

```text
 Pedido ─► (PRD, se houver produto a decidir)
        ─► SPEC proposta  ── decisões M-n com motivo ── pendências Q-n
        ─► Ratificação pelo responsável (aceita, altera ou rejeita cada M-n)
        ─► F0 Inventário (sem código) ── propostas de ajuste P-n
        ─► Aprovação das P-n (incorporadas na SPEC)
        ─► F1 Fundação (API + MCP)
        ─► F2…Fk  um recurso por fase, do menos ao mais arriscado
        ─► Revisão de segurança + revisão de código (achados → Q-n)
        ─► Correção das Q-n que bloqueiam
        ─► Roteiro manual com chave real
        ─► Rollout (migrações → deploy → roteiro → publicação do pacote)
```

No original: SPEC em 2026-11-26; 18 decisões ratificadas em 2026-11-27 (15 como propostas, 3 alteradas); F0 em 2026-12-03 com 25 propostas aprovadas no mesmo dia; F1 a F8 no código em 2026-12-04; 29 pendências registradas (9 deixadas como trabalho futuro, 19 resolvidas, 1 de riscos aceitos); migrações aplicadas e deploy no mesmo dia.

**Três identificadores, três papéis.** `M-n` são decisões de desenho (ratificadas, alteradas ou rejeitadas pelo responsável). `P-n` são propostas de ajuste que o inventário levanta. `Q-n` são pendências: o que ficou de fora, o que a revisão achou, o que espera decisão. Cada um tem coluna de **Estado** com data. Isso faz a SPEC servir de memória entre sessões: um agente novo lê o cabeçalho e as tabelas e sabe onde o trabalho está, sem reler a conversa.

---

## 3. Qual modelo em cada etapa

Recomendação por **nível** de modelo, com a principal vantagem e o principal custo. O nível é o que vale entre projetos e provedores: **forte** (raciocínio de arquitetura e adversarial), **intermediário** (implementação guiada por padrão) e **barato** (busca e conferência em paralelo). Os nomes entre parênteses são exemplos da Anthropic em 2026-12-04, usados no original; confirme o catálogo atual.

<!-- prettier-ignore -->
| Etapa | Nível (exemplo) | Por quê | Custo de errar a escolha |
| --- | --- | --- | --- |
| PRD e SPEC (decisões M-n) | Forte (Opus 5.5) | Decisão de arquitetura e de segurança; um erro aqui se multiplica em todas as fases | Modelo mais fraco produz SPEC plausível com decisões rasas, que reaparecem como Q-n caras |
| F0 inventário | Forte (Opus 5.5), com subagentes de busca | Precisa cruzar código, banco e SPEC e propor ajustes | Inventário raso = fase que descobre o problema no meio |
| F1 fundação: padrão de serviço, idempotência, guardas | Forte (Opus 5.5) | Padrão que todas as fases copiam | Um defeito no padrão se replica em N recursos |
| F1 restante (escopos, registro do MCP, empacotamento) | Intermediário (Sonnet 5.5) | Mecânico, com modelo no Anexo | — |
| Fases de recurso (CRUD, ferramentas, testes) | Intermediário (Sonnet 5.5) | Seguir o padrão da F1 e o Anexo | Modelo forte aqui é custo sem ganho proporcional |
| Extração de serviço de rota grande | Forte (Opus 5.5) | Refatoração sem mudar comportamento, com regra escondida | Regressão no painel |
| Fase da ação de impacto (envio real, cobrança) | Forte (Opus 5.5) | Toca dinheiro, reputação e concorrência | Envio em dobro, corrida com agendador |
| Revisão de segurança e de código | Forte (Opus 5.5), em sessão nova e de preferência outro modelo que não o que escreveu | Raciocínio adversarial sem o viés de quem decidiu | Achados perdidos; quem escreveu a SPEC tende a confirmar as próprias decisões |
| Documentação, README, tradução de contrato | Intermediário (Sonnet 5.5) | Escrita guiada pelo código | — |
| Buscas amplas, contagens, conferências de lista | Barato (Haiku 5.5) ou subagente de busca | Barato e paralelo; devolve só a conclusão | Gastar contexto do modelo principal com arquivos inteiros |

---

## 4. Modelo de PRD

Use PRD só quando há **produto** a decidir (quem usa, para quê, o que fica fora). Se o pedido já é técnico ("expor a API pelo MCP"), vá direto à SPEC. Um PRD de MCP cabe em uma página:

```markdown
# PRD <nº> — Operar <produto> por assistentes de IA (MCP)

| Campo       | Valor                         |
| ----------- | ----------------------------- |
| Status      | Proposta / Aprovado em <data> |
| Responsável | <quem decide>                 |

## Problema

<Quem perde tempo com o quê hoje. Um parágrafo.>

## Quem usa

<Perfis (dono do inquilino, operador, integrador) e em que cliente MCP.>

## Casos de uso (em linguagem natural)

1. "<pergunta de leitura>"
2. "<criação que deve nascer desligada>"
3. "<ação de impacto que exige aprovação>"

## Fora do escopo

- Segredos, chaves, usuários, cobrança: só no painel.
- <o que mais>

## Dados pessoais

<Que dados de terceiros (clientes finais) o assistente vai ler; por qual
cliente MCP e provedor de modelo eles passam; o que fica gravado e por quanto
tempo; base legal e aviso ao usuário (ex.: LGPD).>

## Riscos de negócio

<O que um assistente errando pode causar ao cliente final; custo; reputação.>

## Métrica de sucesso

<Ex.: tarefas X e Y feitas pelo assistente sem abrir o painel; zero ação
de impacto sem aprovação registrada.>
```

---

## 5. Modelo de SPEC

Este é o esqueleto da SPEC 090, sem o CRM. Cada seção diz **por que existe**; não a apague, escreva "não se aplica" e o motivo.

```markdown
# SPEC <nº> — API pública e MCP: <verbo> os recursos de <produto>

| Campo        | Valor                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Status       | <proposta / decisões ratificadas em <data> / Fn concluída em <data> / em produção desde <data>. Mantenha ATUALIZADO: é a memória entre sessões> |
| Data         | <data>                                                                                                                                          |
| Escopo       | <pastas e arquivos que a SPEC toca>                                                                                                             |
| Depende de   | <outras SPECs>                                                                                                                                  |
| Migração     | <números reservados e situação de cada um: escrita / aplicada em <data> / conferida por <script>>                                               |
| Dependências | <pacotes novos, ou "nenhuma">                                                                                                                   |
| i18n         | <o que ganha tradução; mensagens da API ficam em inglês>                                                                                        |

## 1. Contexto

<O que o MCP e a API fazem hoje; o pedido; a frase "o MCP só faz o que a
API faz, então esta SPEC é a ampliação da API".>

## 2. Objetivo

<3 a 5 itens numerados.>

### Não-objetivos

<Lista explícita. Remoto/OAuth, segredos, chaves, usuários, cobrança,
operações em massa, o que mais. Cada um com o motivo ou a SPEC que trata.>

## 3. Estado de partida (medido em <data>)

| Fato | Onde |
<Uma linha por fato que DECIDE o contrato, com arquivo:linha ou consulta.
Inclua: rotas existentes, escopos existentes, quem cria o recurso hoje
(rota? navegador direto?), o cliente de banco da API (ignora RLS?), funções
e gatilhos que dependem da sessão, estados reais de cada recurso, feature
flags e o que o catálogo de planos real tem.>

## 4. Contrato proposto

Regra: cada endpoint atualiza, na mesma alteração, a documentação da API e
os arquivos OpenAPI.

### 4.1 Escopos novos

| Escopo | Dá direito a |

### 4.2 … 4.k Um subtítulo por recurso

| Método e caminho | Escopo | Observação |

### 4.(k+1) Catálogos de apoio (ids que o modelo precisa para montar definições)

### 4.(k+2) Convenções transversais

<Envelope, paginação, erros novos (código, status, details), quota, dry_run
(formato de resposta), "nasce desligado", Idempotency-Key (onde, validade,
o que grava e o que libera), auditoria (ator, ações novas no catálogo).>

## 5. Desenho

### 5.1 Um serviço, duas portas

<Assinatura (ctx, input), regras do padrão, adaptadores de erro, cliente de
banco por porta, função por função do que muda.>

### 5.2 Guardas no servidor

| Guarda | Como |
<Chave e escopo, inquilino bloqueado, item de plano (estrito/não), quota,
limites (geral, configuração, ação de impacto), papel.>

### 5.3 Servidor MCP

<Conjuntos (variável, valores, padrão), travas por categoria, catálogos,
confirmação (o que exige confirm, o que exige nome, o que é condicional),
nomes das ferramentas, idempotência no cliente, esquemas como resource,
empacotamento e nome do pacote, transporte.>

## 6. Decisões

| # | Decisão | Motivo | Estado |
<M-1…M-n. Estado: Proposta / Ratificada em <data> / Alterada em <data>
(o quê) / Rejeitada. Anote ajustes posteriores na mesma linha.>

## 7. Fases

| Fase | Entrega | Referência (fichas 9.x e blocos do Anexo) | Modelo sugerido |
<F0 inventário sem código; F1 fundação; uma fase por recurso; a ação de
impacto por último; revisão e roteiro.> Cada fase fecha com: endpoint,
contrato documentado, ferramentas, auditoria, testes, revisão de código.
A coluna Referência diz o que a sessão da fase lê em docs/references/mcp/
(ex.: "9.10, 9.12; D-9, E-1"); é a lista de leitura do prompt de fase.

## 8. Testes e segurança

<Serviço (inclui outro inquilino → 404), rota (escopo, plano, quota,
dry_run, nasce desligado), regressão das rotas internas, contrato (lint e
paridade), esquemas (paridade), ação de impacto (corrida), MCP (registro e
recusa sem confirm), revisão de segurança, roteiro manual.>

## 9. Fontes externas consultadas (<data>)

<Documentação de cliente MCP, autenticação de conectores, formato .mcpb.>

## 10. Pendências

| # | Pendência |
<Q-n. Ao resolver, NÃO apague: escreva "Resolvida em <data>: <como>" e
risque o texto antigo. A história evita reabrir decisões.>

## 11. Registro da revisão final

<Revisões feitas, achados com gravidade e correção, auditoria de pacote,
contagem real de ferramentas, validação, parecer por recurso (Go / Go em
piloto / No-go, com condição).>

## 12. Entrada em produção

<Checklist numerado; quem executa cada passo; o que observar depois.>
```

---

## 6. Fases e definição de pronto

**Ordem.** Do menos ao mais arriscado, depois de uma fundação comum. No original: F0 inventário → F1 fundação → F2 dados e catálogos → F4 formulários → F3 agente → F5 automações → F6 fluxos → F7 disparos → F8 revisão. Depois da F1, uma fase de recurso não depende do resultado de outra, mas todas tocam os mesmos arquivos de registro (teste de registro, índice de ferramentas, documentação da API e OpenAPI, catálogo de auditoria). Por isso: em sequência, uma sessão por fase; ou em paralelo só em worktrees separados, reconciliando esses arquivos no merge.

**O que a F1 entrega (e por que tudo isso antes de qualquer recurso).** O padrão de serviço com teste, os escopos, as guardas **na ordem final**, `dry_run`, idempotência com a migração, auditoria com ator de máquina, orçamento de configuração e, no MCP, conjuntos, travas, `defineTool`, portões e empacotamento. Se a F1 não fixa o padrão, cada fase inventa o seu e a revisão final encontra cinco variações da mesma guarda (no original, a ordem plano → orçamento divergiu por recurso até ganhar uma função única, Q-19).

**Definição de pronto de uma fase de recurso:**

1. Serviço com teste ao lado, incluindo "recurso de outro inquilino → 404".
2. Rota interna refatorada **sem mudar o JSON** (testes antigos verdes), se o recurso já tinha rota.
3. Rota pública com guardas, `dry_run`, idempotência onde cria.
4. Contrato documentado (documentação da API e OpenAPI) na mesma alteração, com lint e paridade.
5. Ações novas no catálogo de auditoria (e tradução, se a interface mostra).
6. Ferramentas MCP com `defineTool`, teste por ferramenta (recusa sem `confirm`, resumo, pedido enviado) e nomes acrescentados à mão no teste de registro.
7. Validação completa do repositório verde.
8. Revisão de código focada no diff da fase; achados viram correção com teste ou Q-n.
9. Cabeçalho da SPEC atualizado (status, migração, pendências).

---

## 7. Um serviço, duas portas: extrair sem mudar comportamento

O passo que mais evita retrabalho. Para cada recurso, nesta ordem:

1. **Serviço primeiro, com teste**, copiando a regra que hoje está na rota. Inclui o caso "outro inquilino → 404".
2. **A rota interna passa a chamar o serviço**, com um adaptador de erro que mantém o JSON de hoje. Os testes existentes da rota têm de passar **sem alteração**.
3. **Só então nasce a rota pública**, com o adaptador da API.

Regras do serviço (referência, seção 9.10 e Anexo D-11): sem objeto de resposta HTTP, sem checagem de papel, sem item de plano (a rota decide); filtro de inquilino em **toda** consulta, inclusive `UPDATE`/`DELETE` por id, porque a credencial de máquina costuma ignorar RLS; filho sem coluna de inquilino só depois de carregar o pai; nenhuma função ou gatilho que dependa da sessão do usuário. O inventário lista, **função a função**, o que precisa de variante para a credencial de máquina (no original, duas funções de formulário levantavam `42501` com `service_role` e ganharam variantes numa migração própria).

---

## 8. As decisões que a SPEC precisa tomar

Checklist. Cada linha vira uma decisão M-n com motivo, ou "não se aplica".

**Contrato**

- [ ] Quais recursos entram, e com que verbos (listar, ler, criar, editar, excluir, ações de estado)?
- [ ] Escopos por recurso; quais ações irreversíveis ganham escopo próprio?
- [ ] O que **nunca** vai pela API (segredos, chaves, usuários, cobrança, o "desligar tudo")?
- [ ] Que estados significam "em produção" em cada recurso? Criar nasce desligado?
- [ ] Ações de estado têm endpoint próprio? Quais aceitam `dry_run`?
- [ ] Qual é a ação de maior impacto? Ela reaproveita o caminho do painel com todas as checagens?
- [ ] O que acontece com a ação de impacto já executada (apagar? cancelar = desfazer o agendamento?)
- [ ] Item de plano por recurso: estrito ou não? O que a falha de leitura faz?
- [ ] Quota: quem decide (banco) e com que status/código sai em **toda** a API?
- [ ] Idempotência: em quais rotas, por quanto tempo, o que grava e o que libera?
- [ ] Auditoria: que ator, que nome aparece, que ações novas?
- [ ] Concorrência: que trocas de estado precisam de trava (`updated_at` lido)?
- [ ] Corpos em árvore: esquema gerado ou escrito à mão com paridade testada?
- [ ] Isolamento de inquilino: imposto pelo banco (política com o inquilino da chave) ou filtro manual no serviço? Prefira o banco (referência, seções 6.1 P4 e 12.1 R-8).
- [ ] Conteúdo que a produção consulta (base de conhecimento, prompt, resposta automática): editar exige `confirm`? (referência, seção 8.2)
- [ ] Dados pessoais: quais respostas os carregam, que campos o modelo precisa ver (projeção e limite de itens), o que fica gravado (corpo de idempotência, auditoria, logs) e por quanto tempo?

**MCP**

- [ ] Conjuntos e o que fica no `core`.
- [ ] Categorias e travas (qual a categoria da ação de impacto?).
- [ ] Matriz de confirmação (referência, seção 8.2), inclusive os casos condicionais.
- [ ] Aprovação da categoria de impacto: basta `confirm` (que o modelo pode preencher sozinho) ou exige vínculo e aprovação fora do modelo (`confirm_token`, _elicitation_, lançamento no painel)? (referência, seções 11.3 e 12.1 R-1, R-2)
- [ ] Um escopo de API por trava, para a chave ser a barreira real (referência, seção 11.3 e R-3).
- [ ] Ferramentas que levam dados a terceiros (mensagem, e-mail, webhook, exportação) entram na categoria de impacto: injeção por conteúdo mais saída é exfiltração (R-4).
- [ ] Teto de tokens do `tools/list` com tudo ligado (descrições e esquemas), medido e registrado.
- [ ] Ferramentas compartilhadas entre conjuntos (catálogos de ids).
- [ ] Nome do pacote, do comando e do registro; quem publica; `.mcpb`.
- [ ] Transporte (stdio agora? remoto quando?).
- [ ] Compatibilidade com instalações existentes (sinônimos de variável).

**Operação**

- [ ] Ordem de rollout e quem executa cada passo.
- [ ] Conta de teste e roteiro manual.
- [ ] O que observar depois (auditoria, 5xx gravados, 429).

---

## 9. Modelo do inventário (F0)

Sem código de produção; só o arquivo do inventário. O inventário mede o que a SPEC supôs e propõe ajustes antes que uma fase os descubra.

```markdown
# SPEC <nº> — F0: inventário

| Campo  | Valor                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------- |
| SPEC   | <link> (decisões ratificadas em <data>)                                                        |
| Data   | <data>                                                                                         |
| Base   | <commit>. Linhas citadas são desse commit                                                      |
| Banco  | <projeto conferido>. Só leitura (catálogos, definição de funções e restrições). Nenhum DML/DDL |
| Escopo | Sem código de produção. Só este arquivo                                                        |

## 0. O que muda a implementação (resumo)

<5 a 10 itens numerados: os fatos que mudam o contrato ou o desenho, cada
um com arquivo:linha e a proposta P-n que resolve.>

## 1. Onde mora a regra

### 1.1 A credencial de máquina e o que ela exige

### 1.2 Padrão de serviço proposto

### 1.3 Recurso a recurso (rota interna, validador, o que vira serviço)

### 1.4 Auditoria com ator de máquina

### 1.5 Quem exige a sessão do usuário — decisão função a função

### 1.6 Ordem da extração

## 2. Estados da ação de impacto

<Estados reais × operações; corrida com o agendador; o caminho atual e o
novo; idempotência.>

## 3. Listas finais e conferências

### 3.1 Endpoints (escopo, item de plano, limite, dry_run, idempotência,

nasce desligado, erros)

### 3.2 Ferramentas MCP (conjunto, categoria, confirm, nome, endpoint)

### 3.3 Viabilidade dos esquemas

### 3.4 Catálogo de planos real

### 3.5 Migrações (números livres)

## 4. Propostas de ajuste à SPEC

| # | Proposta | Motivo |

### Decidido em <data>
```

Dica de custo: o inventário é a etapa em que subagentes de busca rendem mais (um por recurso, em paralelo, cada um devolvendo só arquivo:linha e a conclusão). O modelo principal fica com o cruzamento e as propostas.

---

## 10. Revisão de segurança e de código

**Quando.** Uma revisão de código focada no diff **ao fim de cada fase**; uma revisão de segurança e uma de código sobre o conjunto **antes do rollout**.

**Checklist da revisão de segurança** (o que a F8 do original conferiu e achou):

- [ ] Filtro de inquilino em toda consulta com a credencial de máquina; filho só depois do pai; 404 e nunca 403.
- [ ] **Referências dentro das definições** (ids de etiqueta, membro, template, **arquivos de mídia**) conferidas no inquilino, em criar, editar e `dry_run`.
- [ ] Nenhum segredo em resposta (chave de provedor, segredo de webhook, segredo de assinatura).
- [ ] Onde a SPEC decidiu escopo próprio de exclusão (o irreversível), o escopo de escrita não exclui; nos demais, a exclusão pelo `:write` é decisão registrada, não esquecimento.
- [ ] Nada nasce ligado; ligar exige `confirm`; editar o que está ligado exige `confirm`.
- [ ] Idempotência: a impressão do pedido inclui caminho e corpo canônico; `__proto__`; o que fica gravado depois de escrita parcial; releitura que falha não grava 5xx.
- [ ] Corrida da ação de impacto com o agendador e com edição intercalada.
- [ ] Injeção por conteúdo nos resumos de confirmação (`quoted()`).
- [ ] Entradas do cliente que viram filtro (cursor, ordenação) com formato estrito.
- [ ] Caminhos de URL com `.`/`..`.
- [ ] Índices em objeto literal (`constructor`, `__proto__`).
- [ ] Orçamentos: ordem plano → orçamento; `dry_run` cobrado no balde certo.
- [ ] Pacote: `npm audit --omit=dev` com 0 vulnerabilidades; `npm pack --dry-run` só com o necessário.
- [ ] Cadeia de suprimento: dependências fixadas (lockfile no repositório); snapshot das descrições e _annotations_ no teste de registro, porque descrição é instrução ao modelo e mudança nela é mudança de contrato (R-6).

Cada achado entra **com o teste que falhava no código antigo**, ou vira Q-n com proposta, custo e se precisa de migração.

---

## 11. Modelo de roteiro de teste manual

```markdown
# SPEC <nº> — Roteiro de teste manual

> Quem executa: <responsável>. Tudo numa conta de teste; todo cenário que
> grava diz como desfazer; o bloco D apaga o que o roteiro criou.

## 0. Antes de começar

Marcadores (nenhum valor real neste arquivo): <CONTA_DE_TESTE>,
<CHAVE_DE_TESTE>, <URL_DA_INSTANCIA>, <recursos de apoio criados no painel>.
| Item | O que precisa | (migrações aplicadas e conferidas, código, chave com
os escopos do roteiro, pacote instalado, janela de horário se houver envio real)
Consultas de conferência (só leitura): o que o roteiro criou e em que estado;
auditoria com ator de máquina; chaves de idempotência (sem o corpo).
"Desligar tudo rápido": os UPDATE de emergência, com o aviso de que não
passam pela auditoria.

## Bloco A — conjuntos e travas

A-1 só leitura por padrão · A-2 cada trava sozinha · A-3 cada conjunto
sozinho · A-4 escopo da chave (chave sem escopo → 403 vindo da API)

## Bloco B — criar sem ligar nada

B-1…B-n uma criação por recurso, em linguagem natural · B-último: nada
ficou ligado (consulta)

## Bloco C — confirmação, idempotência e isolamento

C-1 recusa sem confirm · C-2 ligar com confirm e desligar · C-3 ação de
impacto real (dentro da janela) · C-4 exclusão exige o nome · C-5 mesma
Idempotency-Key por curl · C-6 dry_run não grava · C-7 outro inquilino → 404
· C-8 conteúdo que tenta mandar no modelo

## Bloco D — limpeza

## Fecho

Revogar a chave de teste, remover o pacote, registrar o resultado.
| Cenário | Resultado | Data | Observação |
```

---

## 12. Rollout e publicação

1. Aplicar cada migração e rodar o script de verificação dela (que escreve e reverte numa transação). Só o responsável.
2. Revisão de segurança do banco (ex.: advisors).
3. Commit e deploy. **A ordem importa**: código que depende de uma migração quebra (no original, `503` em toda criação) se chegar antes dela.
4. Roteiro manual com chave real; resultado anotado na SPEC.
5. Chaves de produção com escopos mínimos; no MCP, só os conjuntos e travas em uso.
6. **Só então publicar o pacote** (npm, registro MCP, `.mcpb`) e tirar o aviso "ainda não publicado" da documentação. Publicar é ato humano: versões iguais em todos os manifestos, validação completa, `npm audit`, `npm pack --dry-run`, conta com 2FA e publicação com proveniência (_trusted publishing_); as instruções de instalação fixam a versão em vez de `latest` (R-7).

O parecer por recurso, no registro final, deixa explícito o que entra e com que condição (no original, a ação de impacto foi "Go só em conta piloto" até o roteiro ser aprovado).

---

## 13. Prompts prontos

Preencha os campos entre `<<` e `>>`. Todos supõem a pasta de referência em `docs/references/mcp/`.

### 13.1 Escrever a SPEC (modelo forte; uma sessão)

```text
Você vai escrever a SPEC de um servidor MCP de gestão para este produto.
A referência é docs/references/mcp/. Ela descreve o que foi feito em OUTRO
produto (o ZAP CRM BR, um CRM de WhatsApp): use a arquitetura, os controles e
o processo; não copie o domínio dele.

CONTEXTO
- Produto: <<o que faz, em duas frases>>
- Stack: <<linguagem, framework, banco>>
- API pública hoje: <<existe? autenticação? escopos? onde está documentada?>>
- Inquilinos: <<há vários? como se isolam?>>
- Recursos que o assistente deve operar: <<lista>>
- Ação de maior impacto do produto: <<ex.: cobrança, envio em massa>>
- Clientes MCP alvo: <<Claude Desktop, Claude Code, Cursor…>>
- PRD, se houver: <<caminho>>

LEIA, NESTA ORDEM
1. mcp-referencia.md: seções 1, 4 a 8, 10, 11, 12, 13.1 e 14; apêndices C
   e F; a seção 16 também, se um cliente web ou móvel é alvo.
2. mcp-processo-prd-spec.md: seções 2, 5, 6, 7 e 8.
Não leia o mcp-anexo-codigo.md nesta etapa.

DEPOIS, LEVANTE O ESTADO DESTE PROJETO
Só os fatos que decidem o contrato; o levantamento função a função é da F0.
Use subagentes de busca, um por recurso, pedindo só arquivo:linha e a
conclusão: onde mora a regra de cada recurso, rotas existentes, cliente de
banco da API (ignora RLS?), se há funções e gatilhos que dependem da sessão
do usuário, estados reais de cada recurso, feature flags e quotas.

ENTREGUE
A SPEC no modelo da seção 5 do processo, em <<caminho>>, com: estado de
partida medido (com arquivo:linha), contrato, desenho, decisões M-n com
motivo (cada item do checklist da seção 8 vira M-n ou "não se aplica"),
fases com modelo sugerido e a coluna Referência preenchida (as fichas da
seção 9 e os blocos do Anexo que cada fase usa), testes e pendências. Marque tudo o que é
suposição. Não escreva código. Espere a minha ratificação das decisões.
```

### 13.2 Inventário F0 (modelo forte com subagentes; uma sessão)

```text
Faça a F0 da SPEC <<caminho>>: o inventário, no modelo da seção 9 de
docs/references/mcp/mcp-processo-prd-spec.md. Sem código de produção; só o
arquivo <<caminho do inventário>>. Banco: só leitura, e só no projeto
<<nome>> depois de conferir que é ele.

Para cada recurso, um subagente de busca que devolve arquivo:linha e a
conclusão. Cruze com a SPEC e liste, na seção 0, os fatos que mudam a
implementação; na seção 4, as propostas P-n de ajuste à SPEC, cada uma com
motivo, custo e se precisa de migração. A lista final de ferramentas MCP
(seção 3.2) diz conjunto, categoria, confirmação, nome e endpoint de cada
uma. Espere a aprovação das P-n.
```

### 13.3 Implementar uma fase (modelo intermediário; forte nas indicadas pela SPEC)

O prompt da referência, seção 3.

### 13.4 Revisão de segurança (modelo forte, em sessão nova, de preferência outro modelo; sem editar)

```text
Faça uma revisão de segurança do código da SPEC <<caminho>>: <<pastas>>.
Você não participou da SPEC nem da implementação: não presuma que as
decisões M-n estão certas; questione-as onde houver cenário de ataque.
Use o checklist da seção 10 de docs/references/mcp/mcp-processo-prd-spec.md
e o modelo de ameaça da seção 11 de mcp-referencia.md. Para cada achado:
gravidade, cenário concreto (entrada → efeito), arquivo:linha e a correção
proposta com o teste que falharia hoje. Não edite nada. Descarte o que não
tiver cenário concreto.
```

### 13.5 Fecho e documentação (modelo intermediário)

```text
Feche a SPEC <<caminho>>: atualize o cabeçalho (status, migrações,
validação), o registro da revisão final, o parecer por recurso e o
checklist de entrada em produção (seções 11 e 12 do modelo). Escreva a
documentação do MCP (instalação por cliente, conjuntos, travas, tabela de
ferramentas com conjunto, categoria, escopo e confirmação, segurança) a
partir do código e do teste de registro, não da SPEC. Confira que a
contagem de ferramentas bate com o teste.
```

---

## 14. Economia de tokens, tempo e retrabalho

**Leitura dirigida.** O conjunto tem um Anexo de mais de 200 KB. Nenhuma etapa precisa dele inteiro: a SPEC não abre o Anexo; cada fase abre só os blocos que a ficha da seção 9 da referência aponta. Os prompts da seção 13 já dizem o que ler.

**A SPEC é a memória.** Cabeçalho com status datado, decisões com estado, pendências que nunca são apagadas (só riscadas com "Resolvida em…"). Uma sessão nova lê o cabeçalho e as tabelas em vez de reler conversas.

**Uma fase por sessão.** Contexto limpo, prompt curto, revisão focada no diff. Paralelo só em worktrees separados, porque toda fase de recurso toca os arquivos de registro (seção 6); o merge reconcilia esses arquivos e roda a validação completa.

**Modelo certo na etapa certa** (seção 3). O ganho maior é não usar o modelo mais caro nas fases mecânicas, e não economizar nas decisões.

**Subagentes para busca ampla.** Levantamento de "onde mora a regra" em vários recursos é paralelo e só a conclusão interessa ao modelo principal.

**Inventário antes de código.** No original, a F0 gerou 25 ajustes à SPEC (entre eles duas funções que quebrariam com a credencial de máquina, um código de erro que teria dois status e um filtro de inquilino ausente). Cada um descoberto no meio de uma fase custaria uma volta.

**Padrão fixado na F1.** Ordem das guardas, assinatura do serviço, `defineTool` com invariantes: o que é imposto por código não precisa ser lembrado por prompt.

**Testes escritos à mão, não derivados do código.** O teste de registro lista os nomes esperados à mão; o teste que prova uma correção falha no código antigo. Um teste que copia a expectativa do código testado passa sempre e não protege nada.

**Fixture de payload real.** Quando uma ferramenta depende de resposta de terceiro (provedor de IA, plataforma de mensagens), a fixture vem de uma captura real, não da documentação.

**Documentação gerada do código.** Contagem de ferramentas, regras de repetição e tabelas de escopo saem do código e do teste. O original teve uma previsão de 87 ferramentas que virou 80 e um texto de exemplo de configuração que ficou desatualizado sobre repetição (referência, apêndice F, item 1).

**Validação completa antes de entregar.** Typecheck, lint, testes do app e do MCP, formatação e build, na ordem do repositório. Uma fase "pronta" que quebra o build custa uma sessão inteira depois.

---

## 15. Lições do original

<!-- prettier-ignore -->
| Lição | Onde apareceu | Regra para o seu projeto |
| --- | --- | --- |
| A SPEC de MCP é a SPEC da API | §1 da SPEC 090 | Dimensione pelo número de endpoints, não de ferramentas |
| A credencial de máquina ignora a sessão | F0 (funções que leem o usuário da sessão) | Inventarie função a função o que depende da sessão |
| Um código de erro, um status | F0 (`quota_exceeded` 403 × 402/409) | Confira o contrato público antes de criar código novo |
| O estado que você precisa pode não existir | F0 (não havia "cancelado") | "Cancelar" precisa de estado de destino; senão, desagendar |
| Guardas divergem por recurso | Q-19 | Uma função fixa a ordem |
| O resumo de confirmação também gasta orçamento | Q-17 | `dry_run` do resumo vai no balde de configuração |
| Releitura que falha não é falha da escrita | Q-22 | Responda sucesso com o `id`; nunca grave 5xx na idempotência por isso |
| Editar o que está ligado é tão sério quanto ligar | Q-18 | Leia o estado e peça `confirm` |
| `dry_run` precisa ser recusado onde não existe | Q-27 (`POST /messages` com `dry_run` enviava) | Rota sem `dry_run` recusa o parâmetro |
| Troca de lista de filhos precisa ser atômica | Q-12 | Função no banco que troca tudo numa transação |
| O modelo precisa de `details` e de dica | F8, Q-27 | Erro sem `details` faz o modelo insistir |
| A previsão de ferramentas erra | F8 (87 → 80) | Conte pelo teste |
| Pacote derivado aponta para o projeto de origem | §3 da SPEC 090 | Nome, autor e repositório próprios antes de publicar |
| Dependência do SDK envelhece | F8 (10 vulnerabilidades) | `npm audit` na publicação |
| Cliente novo contra API antiga | Q-27, §12 | Publique o cliente depois do deploy |
