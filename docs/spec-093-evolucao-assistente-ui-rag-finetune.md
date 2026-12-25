# SPEC 093 — Evolução do Assistente da plataforma: chat com streaming, contexto de tela, recuperação medida e avaliação contínua

| Campo            | Valor                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status           | **Ratificada (2026-12-24).** As decisões E-1…E-22 foram ratificadas pelo mantenedor na F0, a E-2 com refinamento. **F0 concluída (2026-12-24):** medições em [spec-093-f0-medicoes.md](./spec-093-f0-medicoes.md), com a base carregada em produção (46 documentos, 950 fatias), a linha de base da recuperação na busca real (acerto em 5 por documento de 81,8% no reservado e 83,1% no conjunto inteiro) e a captura real do stream do OpenRouter. **F1 no código (2026-12-24):** stream opcional no motor e no OpenRouter, comporta, protocolo, telemetria, chaves de recurso e migração 128 **aplicada no `vn` em 2026-12-24** (`verify-128` com 0 falhas). Tudo nasce desligado e o widget é o mesmo. Dependem do mantenedor: publicar o código, o teste atrás do Traefik, e a taxa de substituição com o modelo de produção ([roteiro](./spec-093-teste-manual.md)). **F4 no código (2026-12-25):** 10 trechos na base da plataforma; as outras técnicas medidas e descartadas ([medições](./spec-093-f4-medicoes.md)). Ajustes ao texto original: §5.12.                                                                                                                                                                                                                                          |
| Data             | 2026-12-24                                                                                                                                                                                                                                                                                                                                                                                      |
| Escopo           | `src/components/assistant/`, `src/hooks/use-assistant.ts`, `src/app/api/assistant/**`, `src/app/api/platform/assistant/**`, `src/app/api/platform/v1/assistant/**`, `src/lib/platform/assistant/`, `src/lib/ai/` (streaming opcional e fatiamento por escopo), `src/components/platform/assistant/`, `mcp-server/` (conjunto `platform`), `docs/assistente-base/`                               |
| Depende de       | [SPEC 091](./spec-091-assistente-da-plataforma-e-mcp-do-proprietario.md) (assistente, F1 a F4b na `main`), [SPEC 089](./spec-089-agentes-de-ia-openrouter-rag-ferramentas.md) (motor, D-19), [SPEC 092](./spec-092-ajustes-de-robustez-e-seguranca-dos-agentes-de-ia.md) (travas de saída). [SPEC 090](./spec-090-api-publica-e-mcp-gestao-de-recursos.md) F1 só para a fase opcional F6        |
| Migração         | **128** (todo o schema desta SPEC, aditiva, F1). **129** reservada e condicional: só existe se a F0 aprovar mudança de recuperação que exija coluna nova (§5.10). Conferir `ls supabase/migrations/` e [`status.md`](./context/status.md) antes de criar                                                                                                                                        |
| Dependências npm | `@assistant-ui/react` e `@assistant-ui/react-markdown`, com versão exata fixada (0.15.46 e 0.14.30, conferidas no registro npm na F0, em 2026-12-24). Chegam por transitividade `radix-ui`, `zod` 4, `zustand` e `react-markdown` 10 (medido na F0: 159 entradas novas no `package-lock.json`; o `zod` 4 já estava na árvore e só sobe de 4.3.6 para 4.6.7; o `zustand` passa a existir em duas versões, 4.5.7 e 5.1.1). **Não entram:** `ai`, `@ai-sdk/*`, `@copilotkit/*`, `@ag-ui/*`, `@mastra/*`, `assistant-cloud` como serviço, Vite, Hono (direto) nem Drizzle |
| i18n             | Chaves novas em `Assistant.*` (37 folhas hoje) e em `Platform.assistant.*` (247 folhas hoje), nos dois dicionários. Mensagens de `/api/**` seguem em inglês                                                                                                                                                                                                                                     |

---

## 1. Contexto

A SPEC 091 entregou o Assistente da plataforma: um widget no painel do cliente que responde sobre o produto com base em guias mantidos pelo proprietário e em diagnósticos da própria conta. A primeira versão foi desenhada para ser segura e barata, não para ser confortável: a resposta chega inteira depois de alguns segundos, em texto puro, com o título dos guias no rodapé, sem avaliação do usuário e sem saber em que tela a pessoa está.

O pedido desta SPEC é evoluir o assistente em quatro frentes, tomando como referência quatro projetos de código aberto (`assistant-ui`, `CopilotKit`, `vercel/ai` e `mastra`), **traduzidos para a pilha real do projeto** (Next.js 16, React 19, Supabase com RLS), sem trocar de pilha:

1. Chat moderno: streaming, Markdown, citações, copiar, estados, histórico e 👍/👎.
2. Assistente que conhece a tela e propõe ações na interface.
3. Recuperação híbrida otimizada e medida.
4. Base para avaliação contínua e exportação de dados em `.jsonl`.

A análise do código e dos quatro clones (§3) mostrou que parte do pedido não se sustenta como escrito. As diferenças estão no §3.3 e viraram decisões no §4.

## 2. Objetivo

1. Widget com **streaming real** por Route Handler, sem afrouxar nenhuma trava de saída da SPEC 091 e da SPEC 092.
2. Interface de chat sobre as primitivas do `assistant-ui`, com Markdown restrito, citações numeradas, copiar, estados de carregamento e erro, lista de conversas e 👍/👎.
3. **Contexto de tela** estrutural e **ações propostas** de navegação, por um registro próprio, sem o CopilotKit.
4. **Recuperação medida antes de ser mudada**: linha de base com os casos de avaliação que já existem, e cada técnica nova só entra com ganho comprovado.
5. **Avaliação contínua**: feedback do usuário, telemetria de turno sem texto, painel de qualidade, avaliador no console e exportação `.jsonl` mascarada do que o proprietário aprovar.

### Não-objetivos

- **Trocar a pilha.** Nada de Vite, Hono ou Drizzle. O servidor continua sendo Route Handler do Next.js, o banco continua sendo Supabase com RLS e os três clientes (`client.ts`, `server.ts`, `admin.ts`) continuam com os papéis de hoje.
- **Adotar o CopilotKit** (E-1) ou o **Vercel AI SDK** (E-3) como dependência.
- **Treinar ou hospedar modelo.** A D-19 da SPEC 089 segue valendo: o produto não cria job de treino, tela de treino nem integração com API de fine-tuning (E-16).
- **Assistente que altera a conta.** Escrita com confirmação continua sendo fase opcional, com ratificação própria (E-13, R-3 da SPEC 091).
- **Ler conteúdo das contas pelo escopo de plataforma.** O contexto de tela não carrega nome de contato, telefone, texto de mensagem nem valor de campo livre (E-11).
- **Abrir o assistente a outros papéis.** Segue `owner` e `admin` (A-4, E-22).
- **Mexer no agente das contas.** O motor compartilhado ganha opções desligadas por padrão; o comportamento das contas não muda e os testes de `src/lib/ai/` passam sem alteração.
- **Excluir conta, usuário ou membro por MCP ou por `/api/platform/v1`** (A-19, ratificada).
- **Voz, anexos e ditado** no widget.
- **Segundo provedor de IA** (rerank dedicado) nesta SPEC (E-18).

---

## 3. Estado de partida (medido em 2026-12-24)

### 3.1 No repositório

| Fato                                                                                                                                                                                                                                                                                                  | Onde                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Próxima SPEC livre: **093**. Próxima migração livre: **128** (a 127 é `127_contact_fill_bulk_activity.sql`)                                                                                                                                                                                           | `docs/context/status.md`, `ls supabase/migrations/`                                              |
| **Não há streaming em nenhuma camada.** Os adaptadores de provedor leem o corpo inteiro e `POST /api/assistant/messages` devolve JSON (`maxDuration = 60`)                                                                                                                                            | `src/lib/ai/providers/*.ts`, `src/app/api/assistant/messages/route.ts`                           |
| **As travas de saída rodam sobre o texto completo.** `isNotCovered` olha o sinal `[[HANDOFF]]`, o limite de passos, texto vazio e link fora do prompt; se qualquer um vale, a resposta vira o texto fixo e o fio é escalado. A resposta é mascarada inteira antes de gravar                           | `src/lib/platform/assistant/turn.ts` (passos 7 e 8), `src/lib/ai/output-guard.ts`, `mask.ts`     |
| **Nada é gravado antes de o provedor responder**, e uma RPC única grava fio, pergunta, resposta e uso (`record_platform_assistant_turn`). Falha do provedor devolve a quota mensal e grava só o uso parcial                                                                                           | `turn.ts`, `thread-store.ts`, migração 117                                                       |
| Limites: 3 passos e 3 chamadas de ferramenta por turno, 8 mensagens de histórico, 40 mensagens por fio, pergunta de até 2.000 caracteres, 10 mensagens por minuto e 40 por dia por usuário                                                                                                            | `src/lib/platform/assistant/limits.ts`, `thread-store.ts`                                        |
| O widget é um `Sheet` lateral com `Textarea`, lista de mensagens em **texto puro** (`whitespace-pre-wrap`) e fontes como "Fontes: título · título". Carrega só o fio aberto mais recente                                                                                                              | `src/components/assistant/assistant-panel.tsx`, `message-list.tsx`                               |
| O prompt publicado manda **não usar Markdown**: "Texto puro: a tela não interpreta Markdown"                                                                                                                                                                                                          | `docs/assistente-base/prompt/prompt-sistema.txt:66`                                              |
| Fonte gravada e exibida é só `{ title }`. A recuperação conhece `chunkId`, `documentId` e `heading`, mas isso não chega ao navegador nem à tabela                                                                                                                                                     | `thread-store.ts` (`StoredSource`), `compose.ts`, `src/lib/ai/types.ts`                          |
| Não existe feedback do usuário, tabela de avaliação do assistente nem painel de qualidade. `platform_assistant_messages.tool_calls` guarda só `{ name, status }`. O motivo de um encaminhamento não é gravado                                                                                         | migração 115, `turn.ts`, `docs/assistente-base/fontes/bugs-encontrados.md`                       |
| Rotas do widget: `GET /availability`, `POST /messages`, `GET /threads`, `GET` e `DELETE /threads/{id}`, `POST /escalate`                                                                                                                                                                              | `src/app/api/assistant/`                                                                         |
| Rotas do console: configuração, prompt e versões, conhecimento (documentos, envio, reindexação, busca), ferramentas, conversas, escaladas, uso e `test`. **`test` é só um ping do provedor**: não roda um turno completo                                                                              | `src/app/api/platform/assistant/`, `test/route.ts`                                               |
| Recuperação: fatias de até 1.200 caracteres com 150 de sobreposição e o prefixo "título do documento › título da seção" **dentro do texto** embutido e indexado; RPC `match_platform_kb_hybrid` (`SECURITY INVOKER`, só `service_role`) com fusão por posição recíproca (60), candidatos em 4× o pedido até 80, teto de distância 0,55, filtro de público por plano; 5 trechos no prompt e 3 por chamada de `search_knowledge` | `src/lib/ai/chunk.ts`, `knowledge-store.ts`, `defaults.ts`, migração 115                         |
| O fatiador guarda **só o último título** de seção, não o caminho completo (`#` › `##` › `###`)                                                                                                                                                                                                        | `src/lib/ai/chunk.ts:174`                                                                        |
| A base nova tem 46 documentos, cerca de 500 mil caracteres e 996 linhas de título: muitas seções curtas. Segundo o `README.md` e o registro de 2026-12-24, **não foi carregada no console**. A F0 confirmou no `vn`: 0 documentos e 0 fatias. O fatiador gera 950 fatias, uma por seção, com média de 550 caracteres (medições §2.3 e §3.2)                                                                                                           | `docs/assistente-base/base/`, `README.md`                                                        |
| Os casos de avaliação **não são perguntas colhidas de clientes**: foram escritos a partir do produto. Há 41 de ajuste, 39 reservados (os 14 já usados para ajuste foram trocados na F0) e 161 por área, dos quais 121 não repetem o ajuste. Só os reservados trazem `evidencia` com documento e seção; os demais trazem só o documento (medições §3.1)                                                        | `docs/assistente-base/avaliacao-30-perguntas.md`, `avaliacao/reservado.json`                     |
| A única medição feita simula a busca só por palavras, fora do produto, com outro modelo no papel do assistente. Não existe medida da recuperação híbrida real                                                                                                                                         | `docs/assistente-base/avaliacao/medicao-2026-12-24.md`, `ferramentas/medir/README.md`            |
| Treino de modelo está **fora por decisão ratificada** (D-19). Já existe exportação `.jsonl` mascarada duas vezes, só para os agentes das contas                                                                                                                                                       | SPEC 089 §7, `src/lib/ai/tuning/export.ts`                                                       |
| As ações na conta (A-9) seguem opcionais e não ratificadas. O turno roda em modo `draft` com `dryRun`, e o roteiro fixo diz ao modelo que ele não altera nada                                                                                                                                         | SPEC 091 R-3, `turn.ts`, `compose.ts`                                                            |
| O widget já tem um hook local chamado `useAssistantContext`, mesmo nome de um hook exportado pelo `assistant-ui`                                                                                                                                                                                      | `src/components/assistant/assistant-provider.tsx`                                                |
| `components.json` usa o estilo `base-nova` (componentes sobre `@base-ui/react`). Não há renderizador de Markdown em `src/`. A imagem de produção roda Node 22; `engines.node` declara `>=20`                                                                                                          | `components.json`, `package.json`, `Dockerfile`                                                  |
| A SPEC 091 e o `status.md` dizem que o widget está desligado em todos os planos. Uma nota de sessão de 2026-12-23 registra que o mantenedor ligou o assistente em planos de cliente. **Reconferido no `vn` na F0 (2026-12-24): ligado em cinco planos, com o modelo `deepseek/deepseek-v4.1-flash`, sem prompt no console e com a base vazia; a base foi carregada no mesmo dia (46 documentos, 950 fatias) e o prompt continua em branco** (PD-2, medições §2)                                                                           | `docs/context/status.md`, SPEC 091 §10                                                           |

### 3.2 Nos clones de referência (somente leitura)

Leitura estática, sem instalar nem executar. Commits de 2026-12-23.

| Projeto        | O que foi verificado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assistant-ui` | MIT. `@assistant-ui/react` aceita React 18 ou 19, sem exigir Tailwind nem o AI SDK. `useExternalStoreRuntime` recebe as mensagens e um manipulador por ação (`onNew` obrigatório; `onEdit`, `onReload`, `onCancel` opcionais), o que deixa o servidor dono do fio. Há adaptador de feedback, parte de mensagem do tipo fonte (`sourceType: 'document'`), primitivas de copiar e de 👍/👎 e um registro de componentes com variante Base UI sem importação de Radix. O pacote npm ainda traz `radix-ui` e `zod` 4 como dependências. Os exemplos usam Next 16.5, React 19.3 e TypeScript 7, não as versões deste projeto. Versão 0.x com várias APIs `unstable_*`; os hooks de ferramenta antigos já estão obsoletos. Os componentes do registro têm texto em inglês fixo. `assistant-cloud` só é ativado se `NEXT_PUBLIC_ASSISTANT_BASE_URL` existir |
| `CopilotKit`   | MIT nos pacotes lidos. `useCopilotReadable` e `useCopilotAction` são API v1 **obsoleta**; os atuais são `useAgentContext`, `useFrontendTool` e `useHumanInTheLoop`. O provedor exige `runtimeUrl`, chave pública ou agentes locais; o caminho de produção sem o servidor deles (`selfManagedAgents`) é descrito na documentação como parte do plano Enterprise (o código só emite aviso). O servidor (`@copilotkit/runtime`) depende de `hono`, `graphql`, `openai`, `ai` v6 e LangGraph, com telemetria ligada por padrão. O cliente guarda a conversa e reenvia tudo a cada execução; depois de uma ferramenta de frontend, dispara outra execução sozinho (até 100 em cadeia). Não há integração com o `assistant-ui`                                         |
| `vercel/ai`    | Apache-2.0. `ai` 7 exige Node `>=22` e é só ESM. O protocolo de stream de interface pode ser emitido à mão e os nomes centrais não mudam desde a versão 5, mas o cliente falha em evento desconhecido ou fora de ordem. Existe `rerank()`, só com provedores como Cohere, Bedrock, TogetherAI e Voyage; não há rerank pelo caminho compatível com OpenRouter. Nada pronto para feedback nem para exportar dados                                                                                                                                                                                                                  |
| `mastra`       | Apache-2.0 fora das pastas `ee/`. Padrões aproveitáveis: juntar seções pequenas de Markdown antes de fatiar, guardar o caminho de títulos, prefixar título no texto embutido, fusão por posição recíproca com 60, pesos por campo na busca por palavras, perguntas geradas por trecho, rerank ponderado. O armazenamento `pg` deles é só vetorial. Não há métrica de recuperação contra documentos rotulados (acerto em k, MRR): os avaliadores são juízes por modelo. Feedback existe como sinal separado de nota; não há exportação `.jsonl` para treino                                                                       |

### 3.3 Onde o pedido e a medição divergem

| O pedido diz                                              | O que foi medido                                                                                                                                                    | Decisão    |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Usar `useCopilotReadable` e `useCopilotAction`            | Estão obsoletos, e o CopilotKit quer ser dono do laço e da conversa, contra a quota por mensagem e o fio gravado no servidor                                        | E-1        |
| Streaming real                                            | Possível, mas hoje toda trava de saída depende do texto completo                                                                                                    | E-4 a E-7  |
| Markdown rico                                             | O prompt em vigor proíbe Markdown, e ele foi medido assim                                                                                                           | E-8        |
| Citações de `platform_kb_*`                               | Só o título é gravado e exibido                                                                                                                                     | E-9        |
| Avaliar nas "30 perguntas reais"                          | Os casos não são de clientes e a recuperação híbrida nunca foi medida                                                                                               | E-17, F0   |
| Otimizar fatiamento, metadados e fusão                    | Parte já existe: prefixo de título no texto, candidatos em 4×, fusão por posição recíproca. O espaço de ganho é menor que o pedido supõe e só a medição diz onde    | E-17       |
| Rerank com o modelo ratificado                            | Custa uma chamada a mais por turno, dentro do orçamento diário                                                                                                      | E-18       |
| Base para fine-tuning                                     | D-19 ratificada; a SPEC 089 §7.1 registra que a API direta da Anthropic não oferece fine-tuning                                                                     | E-16       |
| Exportação respeitando os 90 dias                         | Um banco de casos persistente sobreviveria à exclusão da conversa pelo usuário                                                                                      | E-16, PD-4 |

---

## 4. Decisões

Todas **ratificadas pelo mantenedor em 2026-12-24**, na F0. A E-2 foi ratificada com um refinamento (o registro nunca pelo CLI), já aplicado na linha dela. O registro da ratificação está em [spec-093-f0-medicoes.md](./spec-093-f0-medicoes.md), §1.

| #    | Decisão                                                                                                                                                                                                                                                                                                                                                                                                 | Motivo                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-1  | **O CopilotKit não entra.** O contexto de tela e as ações são um registro próprio do projeto, com os mesmos conceitos (descrição mais valor; nome, parâmetros e confirmação), enviado à rota que já existe.                                                                                                                                                                                             | Hooks pedidos obsoletos; caminho sem servidor próprio marcado como plano pago; servidor pesado e com telemetria; conversa no cliente e várias execuções por mensagem contra a quota (A-5, A-6); nenhuma integração com o `assistant-ui`.    |
| E-2  | **`assistant-ui` é a camada de chat**, com `useExternalStoreRuntime`: o servidor continua dono dos ids e do histórico. Versão exata fixada. Componentes montados das primitivas ou copiados **à mão** do registro na variante Base UI: nunca pelo CLI do registro (ele reescreve o `package.json`, medições §5.6) e nunca a variante Radix. O painel continua sendo o `Sheet` do projeto. Sem `assistant-cloud`, sem `withAui`, sem `AssistantModalPrimitive`.                                 | É o runtime que o próprio projeto indica para "seu backend". Mantém `@base-ui/react` como base visual e evita um segundo dono da conversa.                                                                                                   |
| E-3  | **O Vercel AI SDK não entra.** O formato de stream é do projeto, mínimo, e o analisador do cliente é código do repositório, testado.                                                                                                                                                                                                                                                                    | O SDK substituiria provedor, laço, contagem de uso e embeddings que já existem, não traz recuperação híbrida nem feedback, e com runtime de armazenamento externo o formato dele não é necessário.                                           |
| E-4  | **Streaming é opção do motor, desligada por padrão.** `generateReply` ganha um retorno opcional de fragmentos; ausente, o comportamento é o de hoje, byte a byte. Só o adaptador do OpenRouter ganha a variante com stream; com outro provedor a rota responde sem stream.                                                                                                                              | `src/lib/ai/` é compartilhado com os agentes das contas. O provedor padrão ratificado do assistente é o OpenRouter.                                                                                                                          |
| E-5  | **Comporta de saída por linha.** Só sai para o navegador uma linha completa, já mascarada e conferida pela trava de links. O evento final traz o texto gravado e **é a verdade**: o cliente troca o que mostrou por ele. Restam três casos em que o texto exibido é substituído (§5.2), e a frequência deles é medida na F1.                                                                            | Mantém A-11 (só texto mascarado sai do servidor) e a trava de links sem esperar a resposta inteira.                                                                                                                                          |
| E-6  | **Fechar o painel ou clicar em "Parar" não cancela o turno.** O servidor termina, grava e conta a mensagem; ao reabrir, o cliente relê o fio.                                                                                                                                                                                                                                                           | O token já foi gasto (decisão 8 do controle da SPEC 091). Cancelar de graça seria um jeito de gastar orçamento sem gastar quota.                                                                                                             |
| E-7  | **A rota negocia pelo cabeçalho `Accept`.** `text/event-stream` recebe o stream; qualquer outro valor recebe o JSON de hoje. As recusas anteriores ao provedor continuam sendo respostas HTTP comuns.                                                                                                                                                                                                   | Compatível com o widget atual durante a transição e com qualquer cliente que não saiba ler stream.                                                                                                                                           |
| E-8  | **Markdown restrito**: negrito, itálico, listas, código em linha e links permitidos pela trava. Sem HTML cru, sem imagem, sem tabela, sem título. **A regra de formato sai do prompt do proprietário e vai para o roteiro fixo**, escolhida pela chave de recurso.                                                                                                                                      | O código sabe o que a tela interpreta; o prompt não precisa adivinhar. Imagem em resposta é canal de rastreio e de vazamento. O painel é estreito demais para tabela.                                                                        |
| E-9  | **Citações numeradas com título e seção.** O modelo marca `[n]`; o servidor valida o número contra os trechos do turno. Na primeira versão o usuário **não** abre o trecho do guia.                                                                                                                                                                                                                     | Abrir o trecho pede rota nova com o filtro de público por plano. Fica como pendência (PD-5).                                                                                                                                                 |
| E-10 | **Histórico é a lista de conversas** (abrir, nova, apagar). Sem editar mensagem, sem ramificar e sem regenerar resposta. "Tentar de novo" só existe depois de erro, quando a pergunta não foi gravada.                                                                                                                                                                                                  | Cada regeneração gasta quota e orçamento, e ramificação não cabe no modelo de fio linear gravado por RPC.                                                                                                                                    |
| E-11 | **Contexto de tela só estrutural**, por catálogo fechado no servidor: módulo, rota padrão, estados enumerados, contagens e códigos de erro. Nunca nome, telefone, e-mail, texto de mensagem nem campo livre. Identificador de registro vai como **referência para ferramenta**, nunca para o prompt. Só o módulo é gravado.                                                                             | As conversas ficam 90 dias legíveis pelo proprietário, e a SPEC 091 proíbe o escopo de plataforma de ler conteúdo das contas. Sem texto livre não há superfície de injeção por esse canal.                                                   |
| E-12 | **Ações da primeira versão são propostas, não executadas.** O modelo emite um marcador de catálogo fechado; o servidor valida e devolve um botão; **o clique do usuário** executa, no navegador, com a sessão dele. Só navegação, abrir registro, aplicar filtro, abrir formulário por **predefinição** e destacar elemento. Nenhuma escrita. Nenhum texto escrito pelo modelo vai para campo de formulário. | Cumpre A-9 por construção, não gera segunda chamada ao modelo (a quota continua uma por mensagem) e mantém a regra de que o modelo não escolhe identificador.                                                                                |
| E-13 | **Escrita com confirmação segue fora**, como fase opcional F6 com ratificação própria, depois da F5 em uso.                                                                                                                                                                                                                                                                                             | R-3 da SPEC 091 pedia uso real antes de decidir. O `vn` não tem backup (R-7).                                                                                                                                                                |
| E-14 | **Feedback 👍/👎 por resposta**, só do dono do fio, com motivo de lista fechada e comentário opcional mascarado (até 500 caracteres). Pode ser trocado ou retirado. **Morre com a conversa** (cascata).                                                                                                                                                                                                 | Sinal barato e direto. Cascata mantém a exclusão pelo usuário e os 90 dias de A-11 sem regra nova.                                                                                                                                           |
| E-15 | **Telemetria de turno sem texto** em `platform_assistant_usage` (13 meses, como hoje): desfecho, motivo do encaminhamento, versão do prompt, trechos recuperados por id e pontuação, ferramentas com duração, latências, se houve substituição, módulo da tela e a nota.                                                                                                                                | Dá métrica de qualidade além dos 90 dias sem guardar conteúdo. Fecha o achado "motivo do encaminhamento não é gravado".                                                                                                                      |
| E-16 | **A D-19 fica como está.** O quarto pilar é avaliação contínua. O `.jsonl` sai só do que o proprietário **aprovar** no console, lido das conversas ainda dentro dos 90 dias, mascarado duas vezes e sem identificador de conta, usuário ou fio. **Nenhuma cópia persistente** fora da retenção é criada no banco.                                                                                       | Treinar modelo reabriria uma decisão ratificada e o aviso de privacidade. Sem cópia persistente, A-11 vale sem exceção. O arquivo exportado passa a ser responsabilidade de quem o baixou.                                                   |
| E-17 | **Recuperação: medir antes de mudar.** A F0 produz a linha de base com os casos existentes. Cada técnica entra só se melhorar o conjunto reservado pelo critério do §5.10, e sempre como opção por escopo: a base das contas não muda.                                                                                                                                                                  | Boa parte do que os projetos de referência recomendam já está no código. Mudar às cegas pode piorar o que funciona.                                                                                                                          |
| E-18 | **Sem segundo provedor.** Rerank, se a medição pedir, é uma única chamada em lista ao modelo já configurado, com retorno à ordem da fusão quando a resposta não for legível.                                                                                                                                                                                                                            | Não há rerank pelo OpenRouter. Outro provedor é outra chave, outro contrato de dados e outro ponto de falha.                                                                                                                                 |
| E-19 | **Chaves de recurso no banco**, em `platform_assistant_config.features` (ausente = desligado): `streaming`, `ui_v2`, `markdown`, `citations`, `feedback`, `screen_context`, `actions`. `/api/assistant/availability` as devolve. O proprietário liga e desliga no console, sem deploy.                                                                                                                  | O assistente pode já estar ligado para clientes (PD-2). Permite ligar por partes e desligar na hora. Fork de terceiro não vê nada novo (A-18).                                                                                               |
| E-20 | **Avaliador no console**: roda o turno real (recuperação, ferramentas de busca, travas) para uma lista de casos, sem criar conversa e sem gastar quota de conta; o gasto entra no uso com conta nula e respeita o orçamento diário. O julgamento das respostas continua fora do produto, às cegas.                                                                                                      | A rota `test` é só um ping. Hoje a nota "que vale" exige digitar 80 casos no widget, com teto de 40 por dia.                                                                                                                                 |
| E-21 | **Uma migração (128) com todo o schema**, aditiva e aplicada **antes** do código. A RPC de gravação do turno troca de assinatura com todos os parâmetros novos opcionais, para o código antigo continuar funcionando.                                                                                                                                                                                   | Padrão do projeto para ordem de deploy (109, 113, 114).                                                                                                                                                                                      |
| E-22 | **Papéis não mudam**: só `owner` e `admin` veem o widget, enviam feedback e recebem ações (A-4).                                                                                                                                                                                                                                                                                                        | Ampliar é a R-2 da SPEC 091 e continua pendente.                                                                                                                                                                                             |

---

## 5. Desenho

### 5.1 Arquitetura

```text
Navegador (owner/admin)                              Servidor (Route Handler, Node)
┌───────────────────────────────────────────┐        ┌─────────────────────────────────────────────┐
│ Páginas do painel                         │        │ POST /api/assistant/messages                │
│   useScreenContext(módulo, fatos, refs)   │        │   1 sessão, papel, fio (como hoje)          │
│        │                                  │        │   2 claim atômico (quota, teto, orçamento)  │
│ AssistantProvider (registro de tela)      │ JSON   │   3 valida `screen` no catálogo (E-11)      │
│        │                                  │──────▶ │   4 mascara pergunta e histórico            │
│ Runtime (useExternalStoreRuntime)         │        │   5 compõe prompt + trechos numerados       │
│   onNew → POST com Accept: event-stream   │  SSE   │   6 provedor com stream (E-4)               │
│   analisador do stream (src/lib)          │◀────── │   7 comporta por linha (E-5)                │
│        │                                  │        │   8 veredito final + RPC única de gravação  │
│ Primitivas do assistant-ui                │        │   9 evento `done` com o texto gravado       │
│   Markdown restrito, citações, 👍/👎,     │        └─────────────────────────────────────────────┘
│   botões de ação (clique = execução)      │
└───────────────────────────────────────────┘
```

Arquivos novos previstos (nomes a confirmar na implementação):

```text
src/lib/ai/providers/openrouter-stream.ts     variante com stream do adaptador (E-4)
src/lib/platform/assistant/
  stream-gate.ts        comporta por linha: máscara, links, marcadores (pura)
  stream-protocol.ts    eventos do stream: codificar e analisar (pura, usada nos dois lados)
  citations.ts          numerar trechos, validar [n], montar fontes
  features.ts           chaves de recurso (E-19)
  feedback.ts           gravar e ler feedback
  telemetry.ts          montar a telemetria de turno (E-15)
  screen/catalog.ts     catálogo fechado de contexto de tela (E-11)
  screen/actions.ts     catálogo de ações e análise dos marcadores (E-12)
  quality/              agregados, revisão, exportação, avaliador
src/components/assistant/
  runtime.tsx           adaptador do runtime de armazenamento externo
  thread.tsx, message.tsx, composer.tsx, sources.tsx, feedback.tsx, actions.tsx, thread-list.tsx
  markdown.tsx          renderizador restrito
  screen-context.tsx    useScreenContext
```

Regra de sempre: lógica em `src/lib/` com teste ao lado; componente só apresenta.

### 5.2 Streaming no motor e a comporta de saída

**Motor.** `GenerateArgs` ganha `onDelta?: (fragmento) => void` e `ProviderArgs` repassa. Sem `onDelta`, nada muda. Com `onDelta`, o adaptador do OpenRouter pede `stream: true` e lê o corpo em eventos, acumulando texto, chamadas de ferramenta e uso; o resultado final (`GenerateResult`) é o mesmo objeto de hoje, de modo que a contagem de uso, o laço de ferramentas e o sinal de encaminhamento continuam em um só lugar. O formato real do stream do OpenRouter com ferramentas e com uso **foi capturado com chave real na F0** (`docs/spec-093-f0-fixtures/`, 7 cenários em dois modelos); nenhuma fixture é escrita a partir de documentação. O que as capturas fixam (medições §4.2): o uso chega no último evento sem ser pedido; o `finish_reason` vem em dois eventos seguidos, e só o segundo traz o uso; os argumentos de ferramenta chegam em pedaços por `index`; um evento não coincide com um pedaço de rede; erro anterior ao stream é HTTP 400 em JSON. **Sem captura real** (medições §4.3): erro no meio do stream, linhas de comentário, corte por limite de tokens e duas ferramentas no mesmo passo.

**Comporta (`stream-gate.ts`).** Recebe fragmentos e só libera linhas completas:

1. Acumula até a quebra de linha (ou o fim do passo).
2. Remove marcadores de ação (§5.6) e o sinal de encaminhamento.
3. Aplica `maskAssistantText` à linha.
4. Confere `findDisallowedLinks(linha, [promptConfiável])`.
5. Linha limpa sai como evento `text`. Linha com link proibido encerra a liberação: o turno já é "não coberto".

**Começo segurado (desde 2026-12-25, §5.12 item 11):** nada sai antes de haver 160 caracteres já conferidos; resposta menor sai inteira no fim.

O veredito final continua sendo `isNotCovered` sobre o texto completo, e o texto gravado continua sendo a máscara do texto completo. O evento `done` traz esse texto.

**Casos em que o exibido é substituído pelo `done`:**

| Caso                                                           | O que o usuário vê                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| O modelo escreve texto e depois o sinal de encaminhamento      | O texto parcial dá lugar ao texto fixo de encaminhamento                                               |
| Uma linha posterior traz link proibido                         | Idem                                                                                                   |
| O modelo escreve texto e, no mesmo passo, pede uma ferramenta  | Evento `reset` limpa o texto provisório, aparece o estado da ferramenta e depois a resposta de verdade |
| A máscara por linha difere da máscara do texto inteiro         | O `done` corrige; o teste de equivalência (§8) existe para manter esse caso em zero no corpus          |

Na F1 os 80 casos de avaliação são rodados e a contagem de substituições entra no registro (**parcial, 2026-12-24:** 0 em 229 respostas já gravadas na medição do prompt, que são de outro modelo; falta o de produção, medições §10). Se passar de 5% dos turnos, a liberação por linha é revista antes de ligar a chave `streaming`.

**Passos de ferramenta** viram eventos `status` ("consultando os guias", "verificando os canais"), com nome vindo de lista fechada. Nenhum argumento ou resultado de ferramenta vai ao navegador.

**Desconexão (E-6).** O cancelamento do corpo da resposta não aborta a chamada ao provedor. O turno segue até a gravação. Medido na F0 no servidor Node: depois da desconexão o trabalho segue, mas cada escrita no stream lança erro. A escrita fica em `try/catch`, e o turno não depende de ela dar certo (medições §6.1). Se o tempo da função acabar antes, vale o caminho de falha de hoje: quota devolvida e uso parcial gravado.

**Infraestrutura.** A resposta sai com `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform` e `X-Accel-Buffering: no`. A F0 conferiu em ambiente local que a compressão do Next não toca em `text/event-stream`, e leu em produção que o roteador do serviço no Traefik não tem compressão nem buffering; o teste de ponta a ponta fica para a F1 (PD-9, medições §6). **Atenção:** a regra de `/api/*` em `next.config.ts` troca o `Cache-Control` da rota por `no-store`, então o `no-transform` não chega ao cliente. A F1 criou a exceção: com `Accept: text/event-stream`, o cabeçalho é `no-store, no-transform` (§5.12). Nenhuma rota com stream pode ficar sob `/area/api`, que tem `buffering` no Traefik. Antes de escrever o Route Handler, ler o guia correspondente em `node_modules/next/dist/docs/`.

### 5.3 Contrato de `/api/assistant/**`

Conta, usuário, papel e idioma continuam vindo da sessão e do cookie, nunca do corpo. Mensagens de erro em inglês; o widget traduz pelo código.

**`GET /api/assistant/availability`** (muda)

```json
{
  "available": true,
  "used": 12,
  "limit": 100,
  "remaining": 88,
  "features": { "streaming": true, "ui_v2": true, "markdown": true, "citations": true, "feedback": true, "screen_context": false, "actions": false }
}
```

**`POST /api/assistant/messages`** (muda)

Corpo: `{ thread_id?: uuid | null, message: string (1–2.000), screen?: ScreenPayload }`. `screen` só é lido com a chave `screen_context` ligada; inválido é descartado em silêncio, nunca vira erro.

Antes do provedor, as recusas são as de hoje, em JSON: `400`, `404` (A-18, uniforme), `409 thread_full`, `429` com `code` e `Retry-After`, `503`.

Com `Accept: text/event-stream` e a chave `streaming` ligada, a resposta é `200` com eventos `data: <json>\n\n`:

| `type`    | Campos                                                                                       | Quando                                                                    |
| --------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `start`   | `turn_id`                                                                                    | Depois do claim e da configuração                                         |
| `status`  | `phase`: `retrieving` \| `tool` \| `answering`; `tool?`: nome do catálogo                    | A cada mudança de fase                                                    |
| `text`    | `delta` (uma ou mais linhas já mascaradas)                                                   | Durante a resposta                                                        |
| `reset`   | nenhum                                                                                       | O passo que escreveu texto pediu ferramenta                               |
| `done`    | `thread_id`, `message: { id, role, content, sources, actions }`, `escalated`, `quota`, `replaced` | Depois da gravação. `content` é o texto gravado                           |
| `error`   | `code`: `provider_failed` \| `unavailable` \| `error`                                        | Falha depois do início. A quota foi devolvida como hoje                   |

Sem o cabeçalho ou sem a chave, a resposta é o JSON de hoje, com `sources` e `actions` no formato novo quando as chaves estiverem ligadas.

`sources`: `[{ n: 1, title: string, section: string | null, document_id: uuid | null }]`. Linhas antigas, só com `title`, continuam válidas.

`actions`: `[{ id: string, name: string, args: object }]`, já validadas (§5.6).

**`GET /api/assistant/threads`** e **`GET /api/assistant/threads/{id}`** (mudam)

A lista passa a alimentar a tela de conversas (até 20, como hoje). Cada mensagem devolvida ganha `sources` no formato novo, `actions` e `feedback: { rating: 'up' | 'down', reason, comment } | null`.

**`PUT /api/assistant/messages/{id}/feedback`** (nova)

Corpo: `{ rating: 'up' | 'down' | null, reason?: 'wrong' | 'incomplete' | 'not_understood' | 'outdated' | 'other', comment?: string (≤ 500) }`. `reason` e `comment` só com `down`. `null` retira. Só o dono do fio, só mensagem do assistente. `200 { rating }`; qualquer outro caso é `404` uniforme. O comentário é mascarado antes de gravar. Limite de taxa por usuário.

**`DELETE /api/assistant/threads/{id}`** e **`POST /api/assistant/escalate`**: sem mudança de contrato. A exclusão leva junto feedback e revisão, por cascata.

### 5.4 Widget com `assistant-ui`

- `AssistantProvider` continua montado no shell do painel e passa a guardar também o registro de tela. O hook local `useAssistantContext` é renomeado (`useAssistantWidget`) para não colidir com o do pacote.
- `runtime.tsx` cria o runtime com `useExternalStoreRuntime`: `messages` vem do estado do widget; `isRunning` do envio em curso; `onNew` faz o `POST` e alimenta o estado pelos eventos; `onCancel` só para de desenhar (E-6); `convertMessage` traduz a mensagem do servidor para o formato do pacote, com as fontes como partes do tipo fonte de documento e o feedback gravado em `metadata.submittedFeedback`. Não há `onEdit` nem `onReload` (E-10), então a interface não oferece essas ações.
- Adaptador de feedback: o pacote marca o voto na hora e não desfaz sozinho. O adaptador faz o `PUT`; em falha, o widget restaura o estado anterior e avisa com `sonner`.
- Componentes: mensagem, compositor, barra de ações (copiar, 👍, 👎), indicador de fase, erro com "tentar de novo", lista de conversas, aviso de privacidade (o atual), contador de quota (o atual), "Falar com o suporte" e "Apagar conversa" (os atuais).
- **Nenhuma cadeia de texto fixa**: tudo passa por `next-intl`. Se um componente vier do registro do `assistant-ui`, o texto em inglês é trocado antes do commit, e o CLI do registro não é usado (E-2): ele não sobrescreve `src/components/ui/` sem confirmação, mas reescreve o `package.json` antes de perguntar. `skeleton.tsx` não existe no projeto hoje (medições §5.6).
- Acessibilidade: a região de mensagens anuncia a resposta **quando termina**, não a cada fragmento; os botões de ação e de voto têm rótulo; o foco volta ao campo depois do envio; tudo funciona pelo teclado.
- O widget novo é carregado sob demanda (`ui_v2` ligado e painel aberto), para não pesar no carregamento do painel. A F0 mede o tamanho do pacote num ramo de teste.
- Com `ui_v2` desligado, vale o widget atual, sem alteração.

### 5.5 Markdown e citações

**Markdown (`markdown.tsx`).** Sobre `@assistant-ui/react-markdown`, com lista de elementos permitidos: parágrafo, negrito, itálico, listas, código em linha e link. Link abre em nova aba com `rel="noopener noreferrer"`. Imagem, HTML cru, tabela e título são descartados. O texto copiado é o texto simples. O console (aba Conversas) usa o mesmo renderizador; o e-mail de escalada recebe o texto sem marcação.

**Regra de formato.** `compose.ts` passa a incluir no roteiro fixo uma linha de formato escolhida pela chave: texto puro (hoje) ou o subconjunto acima. A seção "FORMATO DA RESPOSTA" sai de `docs/assistente-base/prompt/prompt-sistema.txt` numa versão nova do prompt, medida com o banco de medição antes de publicar.

**Citações (`citations.ts`).**

1. Cada trecho do turno recebe um número: `<knowledge_excerpt n="1" title="…">`. Os resultados de `search_knowledge` continuam a numeração.
2. O roteiro fixo pede `[n]` ao fim da frase apoiada no trecho.
3. Depois da resposta, o servidor remove qualquer `[n]` que não exista no turno e monta `sources` só com os trechos citados. Sem nenhuma marca válida, mostra os títulos recuperados, como hoje.
4. `section` é o título da seção do trecho, sem o prefixo do documento.
5. Na tela, `[n]` vira um marcador que aponta para a lista de fontes no rodapé da mensagem: "1. Título do guia › Seção".

A precisão das citações (documento citado está na `evidencia` do caso) entra nas métricas da F2.

### 5.6 Contexto de tela e ações

**Registro.** `useScreenContext(modulo, { facts, refs })` registra o que a página atual declara; ao desmontar, sai. O `AssistantProvider` monta o corpo `screen` no envio:

```ts
type ScreenPayload = {
  module: string; // chave do catálogo
  route: string; // rota padrão, sem identificador: "/broadcasts/[id]"
  facts?: Record<string, string | number | boolean>; // só chaves e valores do catálogo
  refs?: Record<string, string>; // uuid; nunca vai ao prompt
};
```

**Validação no servidor (`screen/catalog.ts`).** O catálogo diz, por módulo, quais fatos existem e o tipo de cada um (enumeração, inteiro com teto, booleano). Chave fora do catálogo, valor fora da enumeração ou texto livre são descartados. Tamanho máximo do corpo `screen`: 2 KB. O bloco que vai ao prompt é **montado pelo servidor a partir dos valores validados**, na posição do contexto da conta: "Screen: module broadcasts; status failed; failed 37 of 120". As `refs` vão para o `ToolContext` e só os diagnósticos as leem, com o cliente da **sessão** (A-8): se o identificador não for da conta, a RLS devolve vazio.

**Cinco contextos iniciais**

| # | Módulo                         | Fatos (todos enumerados ou numéricos)                                                             | Referência       | Para que serve                                         |
| - | ------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------ |
| 1 | `shell` (todas as telas)       | módulo e rota padrão                                                                              | nenhuma          | "Onde fica isso?", respostas relativas à tela          |
| 2 | `channels` (Configurações)     | tipo do canal (oficial, QRCode), estado da conexão, código do último erro                         | `channel_id`     | "Meu número caiu", "não conecta"                       |
| 3 | `broadcast` (detalhe e criação)| situação, enviados, falhas, total, agendado ou não, etapa do assistente de criação                | `broadcast_id`   | "Por que este disparo falhou?"                         |
| 4 | `automation` e `flow`          | tipo de gatilho, ativo ou não, situação da última execução                                        | `automation_id`  | "Não dispara"                                          |
| 5 | `templates`                    | situação, categoria e código do motivo de rejeição do template selecionado                        | `template_id`    | "Meu template foi rejeitado"                           |

Inbox, contatos e funis entram só com o contexto `shell` nesta versão: o que essas telas têm de específico é dado do cliente final, que E-11 deixa de fora. O inventário de quais fatos cada tela consegue declarar sem dado pessoal é a primeira tarefa da F5.

**Ações.** O roteiro fixo lista as ações disponíveis para a tela e o papel. O modelo propõe com um marcador no texto, no padrão do sinal de encaminhamento: `[[ACTION:<nome>:<argumento>]]`. `screen/actions.ts` analisa a resposta, valida nome e argumento contra o catálogo, remove o marcador do texto e devolve até duas ações. Marcador inválido some em silêncio. `neutralizeUntrusted` passa a desarmar marcador de ação em trecho da base e em resultado de ferramenta.

**Cinco ações iniciais**

| # | Nome                | Argumento (enumeração)                                                             | O clique faz                                                              |
| - | ------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1 | `navigate`          | destino do catálogo: `settings.channels`, `settings.templates`, `plan`, `broadcasts`, `automations`, `agents.knowledge`, `contacts.import` e outros | Navega para a tela                                                        |
| 2 | `open_record`       | apelido devolvido por um diagnóstico no mesmo turno (`b1`, `a2`)                   | Abre o disparo ou a automação apontada; o servidor resolve o apelido      |
| 3 | `apply_filter`      | filtro pronto: `broadcasts.failed`, `inbox.unassigned`, `activity.errors` e outros | Abre a lista já filtrada (só filtros que a tela já aceita pela URL)       |
| 4 | `open_form_preset`  | predefinição: `automation.welcome`, `quick_reply.new`, `broadcast.new` e outras    | Abre o formulário de criação com a predefinição; o usuário revisa e salva |
| 5 | `highlight`         | âncora do catálogo (`data-assistant-anchor`)                                       | Destaca o elemento na tela atual                                          |

O modelo nunca escreve identificador nem texto de campo: `open_record` usa apelidos que o servidor criou no turno, e as predefinições são fixas no código. As ações são gravadas em `platform_assistant_messages.actions` para o histórico redesenhar os botões. Salvar um formulário aberto por predefinição passa pelas validações, pela RLS e pelas quotas de sempre, porque é o usuário usando a tela.

### 5.7 Dados: migração 128

Tudo com RLS ligada e **nenhuma policy**, `REVOKE ALL … FROM PUBLIC, anon, authenticated` e acesso só por `service_role` atrás das guardas de sempre (A-1). A migração termina com as asserções do padrão da 115 (RLS, zero policy, privilégios) e tem `scripts/verify-128-platform-assistant-evolution.sql`.

| Objeto                                                 | Mudança                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform_assistant_config.features`                   | `JSONB NOT NULL DEFAULT '{}'`, `CHECK` de objeto. Chave ausente = desligada (E-19)                                                                                                                                                                                                                                                   |
| `platform_assistant_messages.actions`                  | `JSONB NOT NULL DEFAULT '[]'`, `CHECK` de lista                                                                                                                                                                                                                                                                                      |
| `platform_assistant_usage` (colunas novas, todas nulas por padrão) | `message_id` (FK, `ON DELETE SET NULL`), `outcome` (`answered`, `not_covered`, `provider_failed`, `record_failed`), `not_covered_reason` (`handoff`, `step_limit`, `empty`, `link_guard`), `prompt_version_id` (FK, `SET NULL`), `retrieval` (JSONB: ids de documento e trecho, pontuação, origem, distância), `tool_trace` (JSONB: nome, situação, duração), `latency_ms`, `first_text_ms`, `streamed`, `replaced`, `screen_module`, `rating` (−1, 1) |
| `platform_assistant_feedback` (nova)                   | `id`, `message_id` (FK `ON DELETE CASCADE`, **único**), `thread_id` e `account_id` (FK composta para o fio, cascata), `user_id` (FK `auth.users`, cascata), `rating` (−1, 1), `reason` (lista fechada, nulo), `comment` (≤ 500, mascarado, nulo), `created_at`, `updated_at`. Índices nas colunas de FK                                |
| `platform_assistant_reviews` (nova)                    | `id`, `message_id` (FK cascata, único), `verdict` (`approved`, `rejected`), `ideal_answer` (≤ 8.000, nulo), `reviewed_by` (ator em texto, como `platform_audit_log`), `created_at`, `updated_at`                                                                                                                                      |
| `record_platform_assistant_turn`                       | Assinatura nova: os parâmetros de hoje mais `p_actions`, `p_telemetry` (JSONB) e `p_sources` no formato novo, **todos opcionais**. A função antiga é removida e a nova criada na mesma transação; chamada com os argumentos antigos continua válida (E-21). `SECURITY DEFINER`, `search_path` fixo, só `service_role`                 |
| `set_platform_assistant_feedback` (nova)               | Recebe conta, usuário, mensagem, nota, motivo e comentário; confere numa só transação que a mensagem é do assistente e de um fio daquele usuário naquela conta; grava, troca ou apaga; espelha a nota na linha de uso. `SECURITY DEFINER`, só `service_role`                                                                         |
| `purge_platform_assistant`                             | Sem mudança de regra: apagar o fio leva mensagens, feedback e revisão por cascata. O `verify-128` prova isso                                                                                                                                                                                                                         |

Nada de catálogo comercial na migração. Nenhuma chave de plano nova: as chaves de recurso são da plataforma, não do plano.

**Ordem de deploy:** aplicar a 128 **antes** do código da F1. Ela só acrescenta objetos e a RPC nova aceita a chamada antiga. Depois: `verify-128` e `get_advisors` (security) no `vn`. Confirmar com o mantenedor antes de aplicar.

### 5.8 Feedback, telemetria e a aba Qualidade

- **Telemetria (`telemetry.ts`).** Montada no fim do turno a partir do que `turn.ts` já tem em mãos. Só identificadores, números e valores de lista fechada: nenhum texto de pergunta, resposta, argumento ou resultado.
- **Aba Qualidade** no console (`/admin/assistant`), com período e filtro por modelo e versão de prompt:
  - taxa de 👍 e de 👎, motivos mais frequentes;
  - taxa de encaminhamento, separada por motivo (pedido do modelo, limite de passos, resposta vazia, trava de links);
  - turnos sem trecho recuperado, documentos mais recuperados e documentos nunca recuperados;
  - latência até o primeiro texto e total; passos e chamadas de ferramenta por turno; taxa de substituição do stream;
  - lista das respostas com 👎 e das encaminhadas, com atalho para a conversa enquanto ela existir.
- **Revisão.** Na leitura de uma conversa, o proprietário marca uma resposta como "aprovada para exportar" ou "rejeitada" e pode escrever a resposta ideal. A marca vive em `platform_assistant_reviews` e some com a conversa.
- **Aba Conversas** ganha os filtros "com 👎", "encaminhadas" e "aprovadas".

### 5.9 Contrato de `/api/platform/assistant/**`, API de plataforma e MCP

Todas as rotas do console continuam atrás de `requirePlatformOwner()`; as de `/api/platform/v1` atrás da chave de plataforma com o escopo indicado, com `404` uniforme e auditoria (A-13, A-14).

| Rota do console                                                         | Função                                                                                                                                   | Em `/api/platform/v1` (escopo)                |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `PATCH /api/platform/assistant` (muda)                                  | Aceita `features`: objeto com as sete chaves, booleanas                                                                                  | sim (`platform:assistant:config`)             |
| `GET /api/platform/assistant/quality?from&to&model&prompt_version` (nova) | Agregados do §5.8, sem texto                                                                                                             | sim (`platform:assistant:read`)               |
| `GET /api/platform/assistant/threads?rating&outcome&review` (muda)      | Filtros novos                                                                                                                            | sim (`platform:assistant:read`)               |
| `PUT /api/platform/assistant/threads/{id}/messages/{messageId}/review` (nova) | `{ verdict: 'approved' \| 'rejected' \| null, ideal_answer? }`                                                                           | não nesta SPEC                                |
| `GET /api/platform/assistant/quality/export?format=eval\|chat` (nova)   | `.jsonl` do que está aprovado (§5.11). Grava uma linha em `platform_audit_log` com o ator e a contagem                                   | sim (`platform:assistant:read`), com auditoria |
| `POST /api/platform/assistant/eval/run` (nova)                          | `{ cases: [{ id, messages }], confirm: true }`, até 50 casos por chamada; devolve resposta, trechos, ferramentas, veredito das travas e uso | não nesta SPEC                                |

MCP (conjunto `platform`): `get_assistant_quality` (leitura) e os filtros novos em `list_assistant_threads`. Nenhuma ferramenta de exclusão (A-19); o teste de registro do MCP continua valendo. `docs/platform-api.md` e `docs/mcp-platform.md` são atualizados na mesma alteração. O contrato de plataforma continua fora de `public/openapi*.json`.

### 5.10 Recuperação

**Linha de base (F0, sem mexer em código de produto).**

1. Carregar a base nova no console (pendência herdada da SPEC 091).
2. Para cada caso com `evidencia` (ajuste, reservado e por área), chamar a busca real (`POST /api/platform/v1/assistant/knowledge/search`) e registrar posição do documento e da seção esperados. **Limite medido na F0:** o endpoint devolve só 5 trechos, então o acerto em 20 não sai por ele. A F1 decidiu pelo parâmetro `k` opcional, de 1 a 20 (medições §3.5).
3. Calcular em código, sem juiz: acerto em 5, acerto em 20, posição recíproca média, por documento e por seção; taxa de "nada recuperado" nos casos que devem encaminhar.
4. Registrar a distribuição de distância dos trechos certos e errados, para recalibrar o teto de 0,55 (medido só em base sintética).
5. Contar as fatias geradas e o tamanho médio.

Resultado em `docs/spec-093-f0-medicoes.md`. Sem essa tabela, nenhuma linha abaixo é implementada.

**Candidatas, da mais barata para a mais cara.** Cada uma é medida sozinha contra a linha de base.

| #   | Técnica                                                                                                                                              | Custo                                                        | Exige migração     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------ |
| R-1 | **Caminho completo de títulos** no prefixo da fatia (`#` › `##` › `###`), em vez de só o último                                                      | Reindexar                                                    | não                |
| R-2 | **Juntar seções curtas** vizinhas sob o mesmo título pai até um tamanho alvo, antes de fatiar                                                        | Reindexar                                                    | não                |
| R-3 | **Recalibrar** o teto de distância e o número de trechos no prompt com os dados da F0                                                                | Nenhum                                                       | não                |
| R-4 | **Peso por campo** na busca por palavras: título e seção acima do corpo                                                                              | Coluna gerada nova e RPC                                     | sim (129)          |
| R-5 | **Perguntas geradas por trecho** ("o que este trecho responde"), indexadas na busca por palavras, para cobrir o vocabulário do cliente               | Uma chamada ao modelo por fatia na indexação; reindexar tudo | sim (129)          |
| R-6 | **Rerank em lista** dos 15 primeiros com o modelo configurado, uma chamada, com retorno à ordem da fusão em falha (E-18)                             | Uma chamada a mais por turno: latência e orçamento           | não                |
| R-7 | Reescrita da consulta em conversa de várias mensagens                                                                                                | Uma chamada a mais por turno                                 | não                |

**Critério de entrada.** Uma técnica entra se, no conjunto reservado com os 14 casos gastos já substituídos, o acerto em 5 subir pelo menos 3 pontos percentuais, sem piorar os casos que devem encaminhar e sem aumentar o custo por turno além do que a F0 registrar como aceitável. R-6 e R-7 só são avaliadas se o acerto em 20 superar o acerto em 5 em 10 pontos ou mais (o trecho certo é achado, mas fica fora do prompt). Técnica que não passa fica registrada como medida e descartada. **Resultado (F4, 2026-12-25):** só a R-3, com 10 trechos ([medições](./spec-093-f4-medicoes.md)).

**Por escopo.** As opções novas do fatiador e da busca entram desligadas por padrão e só `platform-store.ts` as liga. `ai_knowledge_*` e `match_ai_knowledge_hybrid` não são tocados.

**Modelo.** Segue o ratificado (`anthropic/claude-haiku-5.5` via OpenRouter, raciocínio desligado, sem retenção pelo provedor). Trocar de modelo não é objeto desta SPEC. A F0 leu que o console de produção está com `deepseek/deepseek-v4.1-flash` (medições §2.2): a avaliação e as fixtures de stream usam o modelo que estiver em produção.

### 5.11 Avaliação contínua e exportação `.jsonl`

**Ciclo.**

```text
uso real ──▶ 👍/👎 e telemetria ──▶ aba Qualidade ──▶ proprietário lê e aprova
                                                           │
     prompt e base corrigidos ◀── casos novos no banco ◀── exportação .jsonl (mascarada)
              │
              └──▶ avaliador do console + medição às cegas ──▶ publicar ou não
```

**Avaliador (`eval/run`, E-20).** Reaproveita a composição, a recuperação, as ferramentas de busca e as travas do turno real, com o modelo e o prompt em vigor (ou uma versão de prompt informada), sem criar fio, sem `claim` de conta e sem escalar. Os diagnósticos da conta ficam desligados nesse modo, porque não há conta de cliente na sessão do proprietário. O uso é gravado com conta nula e respeita o orçamento diário. Exige `confirm: true`. A saída alimenta o julgamento às cegas que já existe em `docs/assistente-base/ferramentas/medir/`.

**Exportação.** Lê as respostas com revisão `approved` cujas conversas ainda existem. Cada linha é mascarada **de novo** na saída (padrão de `src/lib/ai/tuning/export.ts`), e a contagem de linhas que mudaram na segunda passada é devolvida. Dois formatos:

```jsonl
{"id":"c-7f3a","question":"…","answer":"…","ideal_answer":"…","sources":["Título › Seção"],"rating":"down","reason":"incomplete","model":"anthropic/claude-haiku-5.5","prompt_version":"v4"}
```

```jsonl
{"messages":[{"role":"user","content":"…"},{"role":"assistant","content":"…"}]}
```

O primeiro (`eval`) serve para virar caso novo no banco de avaliação. O segundo (`chat`) é o formato de conversa, para quem quiser usar os dados fora do produto; nele a resposta é a `ideal_answer` quando existir. Nenhum dos dois traz conta, usuário, fio, mensagem ou data exata: o `id` é sorteado na exportação. `docs/assistente-base/ferramentas/exportar-casos.mjs` chama o endpoint de plataforma com uma chave de leitura, no molde de `carregar-base.mjs`.

O arquivo exportado sai do alcance da retenção do produto. O roteiro do proprietário passa a dizer: ler o arquivo antes de guardar, não versionar pergunta de cliente sem revisão (o repositório de origem é sincronizado à mão com um repositório público) e apagar o que não for usado.

### 5.12 Ajustes feitos na F1, na F2 e na F3

O que o código faz diferente do texto acima, e por quê.

1. **A comporta confere tudo o que já chegou, não a linha sozinha (§5.2).** A cada quebra de linha ela aplica as travas ao texto acumulado e solta só o que é novo. Um endereço dividido em duas linhas só é reconhecido com as duas juntas; mascarar linha a linha deixaria passar a segunda. Se a linha nova muda o que já saiu, a liberação para e o `done` corrige.
2. **A trava é a do produto (`guardAssistantLinks`)**, não `findDisallowedLinks` direto: ela também separa "fim.Depois", que senão seria lido como endereço. `isNotCovered` virou `judgeReply`, em `turn.ts`, que devolve o motivo (`handoff`, `step_limit`, `empty`, `link_guard`).
3. **`Cache-Control: no-store, no-transform`**, em vez de `no-cache, no-transform`. A regra do `next.config.ts` só enxerga o pedido, então vale também para o JSON de uma recusa; com `no-store` nada fica guardado em nenhum dos casos.
4. **`start` só sai com a chave ligada e o OpenRouter configurado.** Com outro provedor a rota responde JSON, mesmo com o cabeçalho.
5. **Falha do provedor sem nenhum token gasto não vira linha de telemetria.** As linhas de uso são a contagem do teto diário de mensagens; uma linha a mais descontaria a pessoa por uma resposta que ela não recebeu. A falha continua no log do servidor.
6. **A versão do prompt é identificada pelo texto.** A configuração não guarda o id da versão. O turno compara a última versão gravada com o texto em vigor e, se não baterem, grava nulo.
7. **`replaced` conta também o texto retirado por `reset`** (o que o modelo escreveu antes de pedir uma ferramenta): a pessoa viu e sumiu, então entra na taxa de 5%.
8. **`sources` segue `[{ title }]` e `actions` sai sempre `[]`** até a F2 (itens 12 e 13) e a F5.
9. **O botão das chaves de recurso entrou depois da F1, antes do deploy, e cobre as sete.** A aba Configuração do console tem o bloco **Recursos**, um interruptor por chave que grava no clique (`PATCH /api/platform/assistant`; a API `/api/platform/v1/assistant` continua valendo). Hoje só `streaming` tem efeito. As outras seis gravam e aparecem como "sem efeito ainda", com a fase em que passam a valer: `ui_v2`, `markdown` e `citations` na F2; `feedback` na F3; `screen_context` e `actions` na F5. **Chave deixada ligada passa a valer no deploy da fase que a implementa, sem conta piloto** (a ordem do §7 pede piloto): antes de publicar a F2, a F3 ou a F5, conferir o bloco. Valem também as condições já escritas: `feedback` só com o aviso de privacidade (PD-3); `screen_context` e `actions` em produção só depois da revisão de segurança (F7). Quem implementa uma chave a acrescenta em `IMPLEMENTED_ASSISTANT_FEATURES` (`features.ts`) e revê o texto dela nos dois dicionários.
10. **A stack pode fixar cada chave por variável de ambiente (ajuste à E-19, pedido pelo mantenedor em 2026-12-25).** Uma variável por chave, `PLATFORM_ASSISTANT_FEATURE_<CHAVE>` (`features-env.ts`): `on` liga e `off` desliga, qualquer que seja o banco; ausente ou vazia, vale o console, como a E-19 descreve. A variável é a palavra final do operador: o interruptor do console aparece travado ("Fixado na stack"), o valor gravado no banco deixa de contar e `GET` da configuração devolve `featureLocks` com as chaves fixadas. O que isso muda na E-19: uma chave fixada só muda com "Update the stack" (recria o container, sem imagem nova), não mais "sem deploy" pelo console. O que não muda: a variável não liga o Assistente (A-18 segue valendo: sem configuração e sem plano ele não existe), vale para a plataforma inteira e não é por plano. **Na stack de produção as sete estão em `on`, por decisão do mantenedor em 2026-12-25**, para cada recurso entrar em teste assim que a fase dele for publicada. Hoje só `streaming` tem código, então as outras seis não mudam nada. A consequência, que troca a ordem de ligação do §7 (chave por chave, primeiro numa conta piloto): no deploy da imagem de cada fase o recurso passa a valer na hora, para todas as contas, com o interruptor do console travado. As condições das três chaves sensíveis continuam valendo e passam a ser um passo de deploy: antes de publicar a F3 sem o aviso de privacidade (PD-3), pôr `FEEDBACK` em `off`; antes de publicar a F5 sem a revisão de segurança da F7, pôr `SCREEN_CONTEXT` e `ACTIONS` em `off`. O comentário de cada linha na stack repete esse aviso. **Estado desde a tarde de 2026-12-25, conferido no serviço em produção:** `STREAMING`, `UI_V2`, `MARKDOWN` e `CITATIONS` em `on`; `FEEDBACK`, `SCREEN_CONTEXT` e `ACTIONS` em `off`. A imagem publicada já tem o código do voto (F3) e do contexto de tela e dos botões (F5), e as três ficam desligadas pela variável: `FEEDBACK` até o aviso de privacidade (PD-3) existir, `SCREEN_CONTEXT` e `ACTIONS` até a revisão de segurança da F7. Religar é trocar a linha para `on` e usar "Update the stack".
11. **A comporta segura os primeiros 160 caracteres (§5.2; correção do D-2, 2026-12-25).** Em produção a taxa de substituição foi de 12,9% (4 de 31). Gravando o modelo real em 640 turnos ([medições](./spec-093-f0-medicoes.md) §10.1), as duas causas se separaram. Sem o prompt do console, o modelo escrevia a resposta inteira e punha o sinal de encaminhamento no fim (18 de 160 turnos); o prompt medido resolve isso (1 de 160). Com o prompt sobrava a frase antes de uma ferramenta, de até 116 caracteres na tela; `ASSISTANT_STREAM_MIN_FIRST_CHARS` (`limits.ts`) a mantém fora dela. Com os dois, 0,6% (1 de 160), e o primeiro texto atrasa 0,07 s na mediana e 0,12 s no percentil 90. **A comporta sozinha não cumpre o critério** (11,9% sem o prompt): o prompt no console é parte da correção, e tirá-lo devolve a taxa. Não adotados: manter o texto quando o sinal vem depois (muda o que o encaminhamento significa), mostrar o texto só no fim (espera +0,31 s na mediana) e reforçar o roteiro fixo (mudava 1 caso em 160).

**F2, metade de servidor (2026-12-25):**

12. **`markdown` e `citations` valem por pedido, não só por chave (§5.3, §5.5).** São três condições juntas: a chave ligada, `ui_v2` ligada e o pedido com `Accept: text/event-stream` (`resolveOutputFormat`, em `output-format.ts`). O cabeçalho é o sinal de que o cliente é o painel novo; o widget atual nunca o manda. Sem isso, publicar esta metade antes do painel, com as sete variáveis em `on` na stack, poria `[n]` e `**` crus na tela de todas as contas; o mesmo valeria para uma aba aberta antes do deploy do painel. Consequência para o painel novo: ele manda o cabeçalho sempre, também com `streaming` desligada, e nesse caso recebe JSON com o formato novo. Onde o §5.3 diz "sem o cabeçalho, `sources` no formato novo quando as chaves estiverem ligadas", vale este item: sem o cabeçalho, é sempre o formato antigo.
13. **`sources` tem dois formatos, e `n` quer dizer "citado".** Citada: `{ n, title, section, document_id }`, em ordem de `n`, sem o teto de 5 (até 20); os números podem pular, porque o texto já saiu no stream com eles. Sem marca válida: `{ title }`, como as linhas antigas, até 5. Um leitor só (`parseAssistantSources`) serve o banco e o stream.
14. **Trecho repetido mantém o número.** Se `search_knowledge` devolve um trecho que já estava no prompt, ele volta com o mesmo `n`, em vez de ganhar outro.
15. **`[1, 2]` vira `[1][2]`, e a marca inválida some com o espaço antes dela.** A limpeza roda na comporta e no texto gravado, pela função `finalize` que `turn.ts` entrega à comporta: `stream-gate.ts` não mudou, e um número inventado não conta como substituição.
16. **O histórico vai ao modelo sem `[n]`.** Os números são de cada turno; repetidos no seguinte, apontariam para outro guia.
17. **A seção "FORMATO DA RESPOSTA" inteira foi para o roteiro fixo**, não só a linha de Markdown: tamanho, caminho na tela e as armadilhas da máscara e da trava de links também são fatos do código. Com as chaves desligadas o roteiro ganha, portanto, a regra de texto puro que antes só existia no prompt. A versão nova do prompt é `docs/assistente-base/prompt/prompt-sistema-f2.txt`; a anterior ficou intacta. **Ordem: publicar o código e só então trocar o prompt no console.** O prompt anterior com o código novo funciona (repete a regra de texto puro, e o modelo tende a não formatar); o novo com o código antigo fica sem regra de formato nenhuma.
18. **O resumo da escalada sai sem marcação** (`plainAssistantText`), como pede o §5.5.
19. **A trava de links lê o texto como o Markdown o lê** (`link-guard.ts`), com ou sem as chaves. Sem isso, um link permitido em negrito (`**https://…**`) ou com a citação colada (`[guia](https://…)[1]`) descartava a resposta inteira, e um proibido escrito com escape ou entidade (`https\://evil\.example`) passava e virava link clicável na tela. A trava não vê endereço relativo nem `mailto:`: quem desenha só deve aceitar `http` e `https`.
20. **Limite conhecido:** o texto gravado guarda a marcação. Com `ui_v2` desligada depois de usada, o widget atual mostra `[1]` e `**` crus nas conversas antigas.

**Ajustes feitos na F3 (servidor e console, 2026-12-25).** Os botões 👍/👎 do widget ficaram para depois da F2, porque dependem do painel novo; entraram em seguida, no mesmo dia (itens 57 a 64).

21. **Voto: corpo inválido é `400`, o resto é `404`.** O §5.3 diz "qualquer outro caso é `404`". Sem sessão continua `401`; assistente desligado, fora do plano, chave desligada, mensagem que não existe, que é do usuário ou que é de outra pessoa dão o mesmo `404`. Só depois dessas travas um corpo malformado recebe `400`, e o limite de taxa (30 por minuto por usuário) recebe `429`.
22. **`GET /api/assistant/threads/{id}` devolve `feedback` mesmo com a chave desligada.** É o voto da própria pessoa. A lista (`GET /threads`) não muda: ela não traz mensagens.
23. **Os serviços ficaram em `src/lib/platform/assistant/admin/*-service.ts`**, no molde do console, e não numa pasta `quality/` (§5.1).
24. **Qualidade sem RPC e sem migração.** A agregação é feita no servidor sobre as linhas de uso com desfecho (até 50.000 por consulta; acima disso a tela avisa). As taxas são sobre as respostas registradas (`answered` e `not_covered`). "Encaminhadas" são os turnos `not_covered`, que é diferente do estado "Escalada" da conversa. O motivo e o comentário do 👎 só existem enquanto a conversa existir (90 dias); a contagem de respostas e a latência seguem os 13 meses da telemetria.
25. **O uso do avaliador é gravado sem conta, usuário, fio, mensagem e sem telemetria.** Conta no orçamento diário e fica fora da aba Qualidade. Na aba Uso, a linha sem conta passou a dizer "(sem conta: avaliador ou conta excluída)".
26. **A resposta ideal é guardada como o proprietário a escreveu**; a exportação a mascara de novo, como o resto.
27. **O avaliador não tem tela**: é só `POST /api/platform/assistant/eval/run`. Ele grava uma linha `assistant.eval` na auditoria, só com contagens (não estava no §5.9).
28. **Formato `chat` leva só o par aprovado**, sem o histórico: as outras respostas do fio podem não ter sido lidas. Identificador (UUID) no meio de um texto vira `[id]`, e a pergunta é achada pelo mesmo fio e instante da resposta.
29. **Avaliador: um caso por vez, e nenhum novo começa depois de 120 s.** O que sobrar volta em `pending` (com `stopped_reason`) para reenviar. O corpo aceita ainda `prompt_version_id` e `plan_code` (padrão `professional`); o papel simulado é `owner`, e roda mesmo com o Assistente desligado.
30. **Teto de 2.000 respostas por arquivo** (`truncated`). A segunda máscara não conhece o nome do usuário: nome próprio digitado na resposta ideal pode sair.
31. **F3 depois da F2 na `main`.** O avaliador usa o formato do painel novo (`resolveOutputFormat` com as chaves em vigor): numera os trechos, limpa as marcas, devolve `sources` citadas por caso e `run.format`. A exportação tira as marcas `[n]` da resposta e da resposta ideal; o Markdown fica.

**F2, metade de interface (2026-12-25).**

32. **A lógica do widget ficou em `src/lib/platform/assistant/widget/`** (estado da conversa, fontes e citações, texto simples), com teste; a leitura do stream é `streamAssistantMessage`, em `use-assistant.ts`, sobre o analisador de `stream-protocol.ts`. `runtime.tsx` só traduz o estado para o `assistant-ui`.
33. **O painel pede `Accept: text/event-stream` sempre** e decide pelo `Content-Type` da resposta: o JSON vira um `done`, pelo mesmo caminho.
34. **Copiar é botão do projeto, não `ActionBarPrimitive.Copy`**: a primitiva copiaria o Markdown cru e os `[n]`. **A lista de conversas também é do projeto**, sobre as rotas de fios, sem o adaptador de lista do pacote (experimental).
35. **"Parar" (E-6) congela o desenho.** Quando o turno termina, se o congelado é o começo do texto gravado, aparece **Ver resposta completa**; se o servidor o trocou, o gravado vale na hora (E-5). O envio fica bloqueado até o turno terminar, para não haver dois turnos no mesmo fio.
36. **"Tentar de novo" só em `generic`, `provider_failed`, `unavailable` e `rate_limited`**; nos demais o texto volta ao campo. Stream que acaba sem `done` nem `error` é um código só do widget (`connection_lost`): o turno pode ter sido gravado, então o botão é **Recarregar conversa** (em conversa nova, abre a lista).
37. **Markdown:** título vira parágrafo comum (sem se colar ao texto vizinho), bloco de código vira código em linha, e tabela fica como texto porque não há `remark-gfm`.
38. **O painel novo fica montado depois da primeira abertura** (fechar não perde a resposta) e, se o pedaço sob demanda não carregar, abre o painel atual. No celular ocupa a largura toda; o painel atual não mudou.
39. **O console (aba Conversas) ainda não usa o renderizador de Markdown** (§5.5): fica para depois, fora desta metade.
40. **Só `http(s)` absoluto vira link**; o resto (`mailto:`, `tel:`, caminho relativo) aparece como texto, porque a trava do servidor não vê esses endereços (item 19). Copiar segue a tela.
41. **Na confirmação de apagar, o foco nasce em Cancelar**, para um Enter a mais não apagar.
42. **A tela foi conferida com a API simulada** (página temporária, fora do repositório): o worktree não tem as variáveis de ambiente, e o roteiro com o servidor real fica no roteiro manual.

**F5, metade de servidor (2026-12-25).**

43. **Sem interface ainda.** Catálogo em `screen/catalog.ts`, ações em `screen/actions.ts`, apelidos em `screen/records.ts`. Sem migração: a 128 já tem `actions` e `screen_module`. Os módulos são `shell`, `channels`, `broadcast`, `automation`, `flow` e `templates` (inventário, D-3); inteiro acima do teto vale o teto (D-8).
44. **O cliente declara que desenha botões: `accepts_actions: true` no corpo.** Sem isso, a chave `actions` ligada não muda nada: o painel anterior à F5 e uma aba velha não recebem um "clique no botão" sem botão. `screen` também só chega do painel novo, então publicar só o servidor não muda resposta nenhuma.
45. **`refs` não passam pelo `ToolContext`.** Ele é compartilhado com os agentes das contas; as referências e os apelidos entram ao montar as ferramentas do turno. Com um registro aberto, o diagnóstico devolve `on_screen` (null = não achado na conta), sempre filtrado por `account_id` além da RLS.
46. **Diagnóstico novo `get_flow_status` (D-4)**, desligado como os outros até o proprietário ligar em Ferramentas. Situação, ativos e execuções com falha, com o motivo em código; nunca contato, respostas coletadas nem eventos.
47. **`messages.actions` guarda nome e argumento, nunca o endereço** (`open_record`: tipo e uuid, D-13). O endereço é montado ao desenhar (`assistantActionHref`), e a leitura do histórico reconfere cada ação no catálogo de hoje.
48. **O avaliador aceita `screen` por caso e `actions` na rodada.** Lá, tela fora do catálogo é `400`, para não medir outra coisa sem avisar. Sem `actions` no corpo, os botões só entram depois que o painel publicado os desenhar, ainda que a chave esteja ligada. Sem conta não há diagnóstico: `open_record` não é avaliável por ele.

**F5, metade de interface (2026-12-25).**

49. **Um registro só, lido no envio.** `useScreenContext` declara a tela em `screen-context.tsx` e o painel lê a última declaração ao enviar; declarar não redesenha nada. Tela sem declaração vale `shell`, com a rota padrão (sem o identificador) e, em Configurações, a seção. Os fatos saem de funções puras (`screen/facts.ts`), e os testes passam cada resultado pelo validador do servidor: fato fora do catálogo quebra o teste em vez de sumir calado.
50. **Só o painel novo manda `screen` e `accepts_actions`.** Com `ui_v2` desligada, as duas chaves da F5 não mudam nada. No avaliador, sem `actions` no corpo vale o mesmo que no widget: as chaves `actions` e `ui_v2` ligadas (substitui o fim do item 48).
51. **Um painel para a área logada inteira, hospedado no `dashboard-shell`.** Qualquer botão do Assistente abre o mesmo. O editor de automação ocupa a tela toda e cobria o botão do topo; ganhou um botão próprio.
52. **O clique:** com endereço, fecha o painel e navega; se a tela tem alteração não salva, pede confirmação antes (D-14: editores de automação, fluxo e formulário; assistente de disparo; resposta em edição no Inbox; agente de IA: configuração, conhecimento, ferramentas e ajuste; e, em Configurações: WhatsApp oficial, perfil, senha, moeda, Área do contato e encaminhamento de webhook). `highlight` fecha o painel, rola até o elemento, põe o foco nele e o contorna por 4 segundos; se ele não está na tela, avisa. Dois botões com o mesmo texto levam número.
53. **Endereços novos (D-10):** `/agents?tab=setup` (a aba do endereço vence a última usada) e `/contacts?import=1`.
54. **Fatos que hoje não chegam ao Assistente.** O template aberto (`template_id`, `dialog`, situação) e as telas de conectar, criar e detalhar do QRCode vivem em diálogos modais, e com um modal aberto o botão do Assistente não é clicável (conferido no navegador). Ficam declarados como a D-7 pediu; só terão uso se houver um botão dentro do diálogo.
55. **A confirmação de saída cobre só o botão do Assistente.** Menu, voltar do navegador e fechar a aba seguem como eram. Automação antiga de palavra-chave sem `match_type` conta como alterada ao abrir, porque o editor completa o campo.
56. **A tela foi conferida com API e banco simulados** (o worktree não tem as variáveis de ambiente). O roteiro com o servidor real está em `docs/spec-093-teste-manual.md`.

**F3, botões do widget e Markdown no console (2026-12-25).**

57. **O clique passa pelo adaptador do pacote, mas o que se desenha é o voto do widget (§5.4).** Os botões são `ActionBarPrimitive.FeedbackPositive` e `FeedbackNegative`, com `adapters.feedback` no runtime, e o voto gravado vai em `metadata.submittedFeedback`. O pacote marca sozinho, não desfaz, só conhece positivo e negativo e não retira; por isso o estado pressionado vem do estado do widget, e a troca, a retirada e a restauração ficam em `widget/feedback.ts`. O motivo e o comentário vão ao mesmo `PUT`, sem passar pelo adaptador.
58. **O 👎 grava no clique**; motivo e comentário são um segundo `PUT`, opcional. Clicar de novo no mesmo voto retira, também quando já há detalhes. Para mudar os detalhes, a pessoa retira e marca outra vez.
59. **Um pedido por vez em cada resposta.** A tela volta ao último voto confirmado pelo servidor, e só o clique mais novo decide o que fica. O `PUT` desiste em 15 s; um pedido abandonado pode ter sido gravado, e reabrir a conversa mostra o que valeu. Se o envio dos detalhes falha, a caixa fica aberta com o texto.
60. **`feedback-types.ts`** guarda os tipos e as listas fechadas, sem código de servidor; `feedback.ts` os reexporta. O contrato da rota não mudou.
61. **Cada chave vale sozinha, como antes:** sem `ui_v2` não há botões, porque o painel antigo não mudou.
62. **Console (resolve o item 39).** `thread-answer.tsx` usa o mesmo `AssistantMarkdown` do painel, por `TextMessagePartProvider`, e a mesma lista de fontes; a pergunta do usuário continua texto puro. Como o renderizador descarta HTML cru, imagem e o endereço de link que não é `http`, e a exportação leva o texto gravado inteiro, cada resposta tem abaixo o texto gravado, recolhido e sem interpretação (`Platform.assistant.threads.storedText`). A chave `Platform.assistant.threads.sources` saiu.
63. **E-mail de escalada: conferido, sem mudança.** A resposta passa por `plainAssistantText`, que tira negrito, itálico com asterisco, código, links e `[n]`. Marcadores de lista e itálico com sublinhado ficam como texto.
64. **A tela foi conferida com a API simulada** (página temporária, apagada antes do commit, com o `next dev` sobre valores falsos): votar, trocar, retirar, falha com restauração, reabrir, teclado, tema escuro, 375 px e a aba Conversas. Falta o roteiro F3-1 a F3-9 com o servidor real.

**F4, técnicas de recuperação (2026-12-25).** Números em [spec-093-f4-medicoes.md](./spec-093-f4-medicoes.md).

65. **Só a R-3 entra, e só o número de trechos: 5 → 10 na base da plataforma.** O documento certo chega ao prompt em 30 de 33 casos do reservado (eram 27 a 28) e em 176 a 177 de 195 (eram 162). O teto de distância fica em 0,55. Sem migração e sem reindexar.
66. **Descartadas, reservado antes → depois (33):** R-1 27–28 → 27–28 (não muda nenhuma fatia), R-2 → 25–27, R-3 teto → 23–29 sem ganho no total, R-4 → 26–27, R-5 → 26–27, R-7 → 27–29. A 129 não foi usada, e a PD-14 perde o objeto.
67. **R-6 passa sozinha (27 → 30) e não entra.** Empata com a R-3, com 2,5 mil tokens e 0,6 s a mais por turno. Por cima da R-3 soma um caso no reservado. Com 10 trechos, a distância até o acerto em 20 cai para 5 pontos, abaixo da porta de 10.
68. **"Acerto em 5" lido como "chega ao prompt".** Ao mudar o número de trechos, o critério compara acerto em 10 com 10 trechos contra acerto em 5 com 5.
69. **`topK` é opção do `KnowledgeBackend`**, ausente na conta. Só `platform-store.ts` a liga (`PLATFORM_KNOWLEDGE_TOP_K`). O console e a API do proprietário passam a testar com os mesmos 10.
70. **Não medido:** a qualidade das respostas com 10 trechos (placar às cegas). Os encaminhamentos obrigatórios seguem em 6 de 6.


---

## 6. Segurança e LGPD

**Invariantes da SPEC 091, uma a uma.**

| Invariante                                              | Como esta SPEC a mantém                                                                                                                                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1: tabelas de plataforma com RLS e sem policy         | As duas tabelas novas e as colunas novas seguem o padrão; o `verify-128` confere RLS, zero policy e privilégios de `PUBLIC`, `anon` e `authenticated`                                                                   |
| A-3: chave do provedor cifrada e nunca no navegador     | O stream sai do servidor do projeto; o navegador nunca fala com o provedor. Nenhum evento carrega cabeçalho, chave, prompt de sistema, argumento ou resultado de ferramenta                                             |
| A-4: só `owner` e `admin`                               | Todas as rotas novas de `/api/assistant/**` começam por `resolveAssistantContext` ou `resolveAssistantInPlan` (E-22)                                                                                                    |
| A-5 e A-6: plano, quota (ausente = 0), orçamento, taxa  | O `claim` continua sendo o primeiro passo e é atômico no banco. Uma mensagem do usuário é uma chamada à rota e uma vaga, com ou sem stream. Ação proposta não gera nova chamada ao modelo. Feedback tem limite de taxa próprio |
| A-8: diagnóstico com o cliente da sessão                | As referências de tela só chegam aos diagnósticos, que leem com a sessão. O modelo não escolhe identificador                                                                                                            |
| A-9: ação que altera exige confirmação na interface     | Nesta SPEC nenhuma ação altera nada: o servidor só devolve um botão e o clique navega (E-12). Escrita é F6, fora                                                                                                        |
| A-11: 90 dias, texto mascarado, usuário apaga           | Só linha mascarada sai no stream; o comentário do feedback é mascarado; feedback e revisão saem em cascata; a exportação lê só o que ainda existe e mascara de novo (E-16)                                              |
| A-18: sem configuração, o recurso não existe            | Chaves de recurso ausentes valem desligado; `404` uniforme mantido                                                                                                                                                      |
| A-19: sem exclusão por MCP ou API de plataforma         | Nenhum endpoint, escopo ou ferramenta de exclusão é criado; os testes de registro continuam                                                                                                                             |

**Superfícies novas.**

- **Renderização de Markdown.** Sem HTML cru, sem imagem, lista fechada de elementos, links só os que a trava de links já permite. O conteúdo é texto gravado e mascarado; a renderização acontece no navegador de quem perguntou e no console do proprietário.
- **Stream.** Fragmento não mascarado nunca sai: a comporta trabalha por linha e o teste de equivalência cobre o corpus de avaliação. O evento `status` só usa nomes de lista fechada.
- **Contexto de tela.** Dado declarado pelo navegador é **não confiável**: catálogo fechado, sem texto livre, teto de tamanho, bloco do prompt montado pelo servidor. Identificador forjado esbarra na RLS da sessão. Um teste por módulo garante que nenhum fato do catálogo aceita valor fora da enumeração.
- **Ações.** Catálogo fechado, argumento enumerado, no máximo duas por resposta, nenhuma execução automática. Marcador vindo de trecho da base ou de resultado de ferramenta é desarmado. O pior efeito de uma injeção é propor a navegação para uma tela do próprio produto.
- **Dependências.** Versão exata, `package-lock.json` revisado, `npm audit` na F2. `NEXT_PUBLIC_ASSISTANT_BASE_URL` nunca é definida. Nenhuma origem nova em `connect-src`: todo tráfego do widget vai para a própria aplicação.
- **Exportação e avaliador.** Só o proprietário; exportação auditada; avaliador com confirmação e dentro do orçamento diário.

**LGPD.**

- **Finalidade.** Feedback e revisão servem para melhorar o assistente. O aviso de privacidade do widget ganha uma frase sobre o voto, o comentário e o uso para melhoria, e precisa da mesma revisão jurídica que já está pendente (PD-3).
- **Minimização.** A telemetria de 13 meses não tem texto. O contexto de tela não tem dado do cliente final e só o módulo é gravado.
- **Eliminação.** Apagar a conversa apaga feedback e revisão. Excluir a conta ou o usuário faz o mesmo por cascata; a linha de uso perde os vínculos (`SET NULL`), como hoje.
- **Limite conhecido da máscara.** Nome de terceiro digitado em texto livre não é reconhecido. Por isso nada é exportado sem leitura e aprovação humana.
- **Provedor.** Nada novo vai ao provedor além do bloco de contexto de tela, que é estrutural, e dos números das citações.

Revisão de segurança dedicada na F7, antes de ligar `screen_context` e `actions` em produção. **Feita em 2026-12-25, sem achado alto** ([relatório](./spec-093-f7-revisao.md)): os achados médios e baixos, o que foi conferido e as condições para ligar cada chave estão lá. A frase sobre o voto, o comentário e o uso para melhoria entrou no widget junto com a do contexto de tela e a da cópia de respostas revisadas; a revisão jurídica (PD-3) segue pendente.

---

## 7. Fases

Cada fase termina com a validação local completa, nesta ordem:

```bash
npm run typecheck && npm run i18n:check && npm run lint && npm run test && npm --prefix mcp-server test && npm run format:check && npm run build
```

Uma sessão por fase, com o modelo indicado, terminando em `/code-review high` nos arquivos que criou. Nenhuma sessão faz `git push`. Antes de aplicar migração no `vn`, confirmar com o mantenedor.

| Fase | Entrega                                                                                                                                                                                                                                                                                                                                         | Migração         | Modelo sugerido                                  | Critério de saída                                                                                                                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0   | Ratificação de E-1…E-22. Estado real em produção (PD-2). Base carregada. Linha de base da recuperação. Fixture real do stream do OpenRouter (com ferramenta e com uso). Ramo de teste com o `assistant-ui` instalado: build com webpack, tamanho do pacote, simulação do registro. Teste de stream atrás do Traefik. Troca dos 14 casos gastos | —                | Opus 5.6                                         | `docs/spec-093-f0-medicoes.md` com todos os números; decisões ratificadas ou ajustadas; nenhuma mudança em `src/`                                                                                                 |
| F1   | Migração 128. Stream opcional no motor e no adaptador do OpenRouter. Comporta, protocolo, telemetria de turno, chaves de recurso. `POST /messages` com negociação por `Accept`. O widget atual continua igual                                                                                                                                   | **128**          | Opus 5.6                                         | Testes de `src/lib/ai/` passam sem alteração; `verify-128` com 0 falhas; rota sem o cabeçalho devolve o JSON de hoje; contagem de substituições nos 80 casos registrada e abaixo de 5%                            |
| F2   | Dependências. Runtime, componentes, Markdown restrito, citações, copiar, estados, lista de conversas, i18n. Regra de formato no roteiro fixo e versão nova do prompt, medida. Tudo atrás de `ui_v2`, `markdown` e `citations`                                                                                                                   | —                | Sonnet 5.6 (Opus 5.6 para `citations.ts` e a medição) | Com as chaves desligadas, o widget é o atual; com elas ligadas, o roteiro manual passa; paridade de i18n; medição do prompt novo não pior que a atual no reservado; precisão das citações registrada              |
| F3   | Feedback (rota, adaptador, interface). Aba Qualidade, filtros, revisão, exportação, avaliador. API de plataforma, MCP e documentos de contrato                                                                                                                                                                                                  | —                | Sonnet 5.6 (Opus 5.6 para exportação e avaliador) | Voto grava, troca, retira e some com a conversa; exportação sem identificador e com segunda máscara igual a zero no corpus; `mcp-server` verde; `docs/platform-api.md` e `docs/mcp-platform.md` atualizados       |
| F4   | Técnicas de recuperação aprovadas pela F0, uma por vez, cada uma com medição antes e depois                                                                                                                                                                                                                                                     | 129, se R-4 ou R-5 | Opus 5.6                                         | Cada técnica mantida cumpre o critério do §5.10; as descartadas ficam registradas; a base das contas não muda (testes existentes intactos)                                                                        |
| F5   | Inventário de fatos por tela. Catálogo, `useScreenContext`, cinco contextos, referências nos diagnósticos, cinco ações, marcadores, botões. Atrás de `screen_context` e `actions`                                                                                                                                                               | —                | Opus 5.6 (catálogo e análise), Sonnet 5.6 (telas) | Teste por módulo recusa valor fora do catálogo; nenhuma ação executa sem clique; casos novos de avaliação com tela passam; nenhuma chamada extra ao modelo por ação                                               |
| F6   | **Opcional, com ratificação própria (E-13):** escrita com confirmação pela camada de serviço da SPEC 090, aprovação pendente guardada no servidor, simulação antes de confirmar, registro de atividade, interruptor geral                                                                                                                       | a definir        | Opus 5.6                                         | Só depois da F5 em uso e de decisão do mantenedor                                                                                                                                                                 |
| F7   | Revisão de segurança do conjunto. `docs/spec-093-teste-manual.md`. Atualização de `status.md`, `catalogo-specs.md`, `INDEX.md`, `planos-quotas-admin.md`, `ia-agentes.md`, guia do console, roteiro de configuração, documento 64 da base e aviso de privacidade                                                                                | —                | Opus 5.6                                         | Sem achado alto aberto; roteiro manual executado; documentação derivada coerente com o código                                                                                                                     |

Ordem: **F0 → F1 → F2 → F3**. A F4 pode correr em paralelo com F2 e F3 depois da F1, desde que a numeração dos trechos (`compose.ts`) já esteja na `main`. A F5 vem depois da F2. A F7 fecha.

Ligação em produção, por chave e nesta ordem: `streaming` → `ui_v2` com `markdown` e `citations` → `feedback` → `screen_context` → `actions`. Cada uma primeiro numa conta piloto, depois geral. Desligar qualquer chave volta ao comportamento anterior sem deploy.

## 8. Testes

- **Motor.** Os testes atuais de `src/lib/ai/` passam sem alteração. Novos: adaptador com stream contra a fixture real (texto, chamada de ferramenta, uso, erro antes do stream); erro no meio e corte de conexão não têm captura real (medições §4.3) e entram como testes marcados "só da documentação"; resultado final idêntico ao do caminho sem stream para a mesma resposta.
- **Comporta.** Linha parcial não sai; sinal de encaminhamento no início, no meio e no fim; link proibido em cada posição; marcador de ação partido entre fragmentos; **equivalência**: para cada resposta do corpus de avaliação, a junção das linhas liberadas é igual à máscara do texto inteiro.
- **Protocolo.** Codificar e analisar em ida e volta; evento desconhecido é ignorado pelo cliente; `done` sempre substitui; ordem inválida não quebra a tela.
- **Rotas.** `POST /messages` com e sem `Accept`; recusas antes do provedor continuam em JSON; falha do provedor no meio do stream devolve a quota; desconexão do cliente ainda grava o turno. Feedback: dono, não dono, mensagem do usuário, conversa de outra conta, assistente desligado (todos `404` fora o primeiro).
- **Citações.** Número inexistente removido; sem marca válida cai nos títulos; linha antiga só com título continua legível.
- **Contexto de tela e ações.** Um teste por módulo do catálogo; texto livre descartado; corpo acima de 2 KB descartado; referência de outra conta não devolve dado (com o cliente falso de sessão); marcador inválido some; marcador em trecho da base é desarmado; no máximo duas ações.
- **Banco.** `scripts/verify-128-platform-assistant-evolution.sql`: RLS e zero policy nas tabelas novas, privilégios de `PUBLIC`, `anon` e `authenticated`, RPC antiga chamável com os argumentos antigos, feedback de mensagem alheia recusado, cascata de fio para feedback e revisão, purga coerente. Tudo revertido ao final.
- **Qualidade e exportação.** Agregados sem texto; exportação sem identificador; segunda máscara conta mudanças; revisão some com a conversa; avaliador não cria fio nem gasta quota de conta e respeita o orçamento.
- **MCP.** Ferramentas novas só com a chave de plataforma; nenhuma de exclusão.
- **Interface.** Sem cadeia fixa (`i18n:check` e leitura dos componentes); teclado e leitor de tela nos fluxos de enviar, votar, copiar e clicar em ação; largura de celular.
- **Avaliação.** Linha de base e pós-mudança da recuperação; medição às cegas do prompt novo; contagem de substituições do stream.
- **Roteiro manual** (`docs/spec-093-teste-manual.md`): stream em produção atrás do Traefik, fechar o painel no meio da resposta e reabrir, cada chave ligada e desligada, voto e exclusão da conversa, exportação lida linha a linha, ação de cada tipo numa conta de teste.

## 9. Pendências e riscos

| #     | Pendência ou risco                                                                                                                                                                                                                                                                                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PD-1  | **Fechada em 2026-12-24: as 22 ratificadas, a E-2 com refinamento (medições §1).** Texto original: ratificar E-1…E-22. Em especial E-1 (sem CopilotKit), E-5 (o usuário pode ver texto que depois é substituído), E-11 (contexto só estrutural), E-12 (ações só de navegação) e E-16 (sem cópia persistente de casos).                                                                                        |
| PD-2  | **Estado real em produção. Lido na F0: ligado em cinco planos, base vazia e sem prompt no console (medições §2). A base foi carregada na própria F0 (medições §2.5). Segue aberta a parte herdada da SPEC 091: colar o prompt no console e avaliar com o modelo de produção.** Os documentos dizem que o widget está desligado em todos os planos; há registro de que foi ligado em planos de cliente em 2026-12-23. Conferir no `vn` na F0. Se estiver ligado, a F0 também fecha o que a SPEC 091 deixou: base carregada e avaliação com o modelo de produção.   |
| PD-3  | **Aviso de privacidade.** Texto sobre voto, comentário e uso das conversas para melhoria, com revisão jurídica. Sem ele, a chave `feedback` não liga.                                                                                                                                                           |
| PD-4  | **Banco de casos persistente.** Alternativa a E-16: guardar no banco casos aprovados, mascarados e sem vínculo, além dos 90 dias. Dá mais conforto ao proprietário e enfraquece A-11. Decisão do mantenedor, com o jurídico.                                                                                    |
| PD-5  | **Abrir o trecho do guia** a partir da citação (E-9): rota nova com filtro de público por plano.                                                                                                                                                                                                                |
| PD-6  | **Segundo provedor para rerank** (E-18), só se a F4 mostrar que o rerank em lista ajuda e custa demais.                                                                                                                                                                                                         |
| PD-7  | **Escrita com confirmação** (F6, E-13, R-3 da SPEC 091) e **backup do `vn`** (R-7) antes dela.                                                                                                                                                                                                                  |
| PD-8  | **Assistente para outros papéis** (R-2 da SPEC 091). Para atendentes, o contexto do inbox teria de carregar dado do cliente final, o que E-11 proíbe.                                                                                                                                                           |
| PD-9  | **Stream atrás do Traefik e da compressão.** Verificado em parte na F0: a compressão do Next não segura o stream (ambiente local) e o roteador do serviço no Traefik não tem compressão nem buffering (leitura dos rótulos). Falta o teste de ponta a ponta, na F1 (medições §6). Se algo segurar a resposta, o ganho do streaming some; a F0 mede antes de qualquer código.                                                                                                                                                         |
| PD-10 | **`assistant-ui` em versão 0.x** (F0: build com webpack, tipos e execução passaram com as versões do projeto, sem ajuste; medições §5.3), com APIs `unstable_*` e exemplos em versões de Next, React e TypeScript mais novas que as do projeto. Mitigação: versão exata, camada fina em `runtime.tsx`, e o plano B de manter os componentes próprios com o mesmo analisador de stream se o build da F0 falhar.          |
| PD-11 | **Peso no pacote.** Medido na F0: cerca de 150 KB comprimidos, num pedaço carregado sob demanda (37 KB são o Markdown). O plano B não é necessário por causa do peso (medições §5.4). `radix-ui`, `zod` 4, `zustand` e `react-markdown` chegam juntos. Carregamento sob demanda e medição na F0; se o custo for alto, vale o plano B da PD-10.                                                                                                                                    |
| PD-12 | **Achados de código da medição de 2026-12-24** (máscara de datas e de pares de números, trava de links, "Sou o [nome]") estão em `docs/assistente-base/fontes/bugs-encontrados.md` e não foram corrigidos. A comporta por linha herda o comportamento da máscara: corrigir antes ou junto da F1.                |
| PD-13 | **Casos de avaliação não são de clientes.** Com feedback e exportação em uso, trocar aos poucos os casos escritos por casos reais revisados, mantendo a separação entre ajuste e reservado.                                                                                                                     |
| PD-14 | **Custo de R-5** (perguntas por trecho): uma chamada por fatia a cada reindexação. Precisa de linha própria no uso e de teto, para não consumir o orçamento diário do atendimento.                                                                                                                              |
| PD-15 | **Registro nos índices.** `catalogo-specs.md` e `status.md` receberam a linha desta SPEC em 2026-12-24, com aprovação do mantenedor para o registro do documento. A ratificação de E-1…E-22 continua sendo a primeira entrega da F0; ao ratificar, atualizar o Status deste documento e as duas linhas. **Feito na F0, em 2026-12-24.**                                                                                                                                                                                    |
