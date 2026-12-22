# Agentes de IA — componentes de interface e arquitetura

> **Relatório técnico** sobre os componentes de interface da feature de Agentes de IA do ZAP CRM BR (`src/components/agents/`, `src/components/settings/ai-*.tsx` e a faixa da caixa de entrada) e sobre a camada de lógica que eles usam (`src/lib/ai/`), em visão geral.
> Escrito como referência para portar o padrão a outros projetos (ex.: automação de licitações públicas com agentes de IA).
>
> **Relação com os outros documentos.** Este é o quinto arquivo de um conjunto de cinco. **Comece por [`agentes-ia-referencia.md`](./agentes-ia-referencia.md)**: é a referência para construir agentes de IA em outro projeto, com a arquitetura sem o CRM, os contratos a implementar, a segurança, a adaptação, a extensão e o roteiro. O detalhe de cada peça (schema SQL, adaptadores, RAG, ferramentas, SSRF, rotas, testes) está em [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md), citado aqui como "guia, seção N"; o SQL literal em [`agentes-ia-anexo-a-sql.md`](./agentes-ia-anexo-a-sql.md) e o código literal em [`agentes-ia-anexo-b-codigo.md`](./agentes-ia-anexo-b-codigo.md). Este documento cobre o que os outros tratam de passagem: **como a tela está montada e como cada componente conversa com as rotas**. As regras vigentes do domínio ficam em [`../../context/ia-agentes.md`](../../context/ia-agentes.md).
>
> **Situação.** Auditado contra o código em 2026-11-30 (commit `2043a73`) por um auditor auxiliar; as divergências achadas foram corrigidas no lugar. Cabeçalho revisado em 2026-11-30 sobre o commit `93b047d`, com `src/` inalterado desde `2043a73`; o corpo deste arquivo não mudou nessa revisão. Revisão de 2026-12-22 sobre o commit `09624b1`, depois da correção dos defeitos do código de origem: a tela de avaliação passou a atualizar a cada 12 s (`EVAL_POLL_MS`) e a manter os dados quando um ciclo falha; as demais telas não mudaram. A tela segue a biblioteca de componentes do projeto original: ao portar, reescreva-a, e use este documento pelo desenho das abas e dos fluxos, não pelos componentes.

---

## 1. Visão geral

### O que é

A feature é um agente de atendimento baseado em LLM que usa a **chave do próprio cliente** (BYO key) em um de três provedores: **OpenAI, Anthropic ou OpenRouter** (`AiProvider` em `src/lib/ai/types.ts:11`). O agente responde com base no prompt da conta, numa base de conhecimento com recuperação híbrida, em exemplos aprovados e, se a conta ligar, em ferramentas que leem e alteram o CRM.

Ele roda em quatro modos (`ComposeMode` em `src/lib/ai/compose.ts:33`):

| Modo         | Quem dispara                                    | O que acontece com o texto                       |
| ------------ | ----------------------------------------------- | ------------------------------------------------ |
| `auto_reply` | Mensagem recebida do cliente (sem rota HTTP)    | Enviado ao cliente pelo canal, ou vira handoff   |
| `draft`      | Botão de rascunho no campo de mensagem do inbox | Vai para o campo; o atendente revisa e envia     |
| `playground` | Aba Playground de `/agents`                     | Só exibido ao administrador; nada é enviado      |
| `eval`       | Rodada de avaliação na aba Ajuste               | Gravado como resultado da rodada; nada é enviado |

### Onde aparece na interface

1. **Página `/agents`** (`src/app/(dashboard)/agents/page.tsx`): uma página só, com abas. Não existe `/agents/playground` nem painel de uso em `/settings`.
2. **Caixa de entrada**: a faixa `AiThreadBanner` acima do campo de mensagem (pausar e retomar o robô na conversa) e o botão de rascunho em `message-composer.tsx` (`POST /api/ai/draft`).
3. **Resposta automática**: não tem tela. É a função `dispatchInboundToAiReply`, chamada por `src/lib/channels/ingest.ts:616` dentro do `after()` da ingestão de mensagem recebida.

### Arquivos de interface

```
src/app/(dashboard)/agents/page.tsx      Página /agents: decide abas e aba inicial

src/components/agents/
  ├── ai-playground.tsx         AiPlayground: chat de teste
  ├── ai-usage.tsx              AiUsageCard: tokens e custo
  ├── ai-model-suggest.tsx      AiModelSuggest: sugestões do catálogo do OpenRouter
  ├── ai-prompt-versions.tsx    AiPromptVersionsDialog: histórico e diff do prompt
  ├── ai-knowledge-search.tsx   AiKnowledgeSearch: "Testar recuperação"
  ├── ai-tools.tsx              AiTools: liga ferramentas nativas e listas permitidas
  ├── ai-tools-lists.tsx        CheckList, PipelineStageList (auxiliares de AiTools)
  ├── ai-http-tools.tsx         AiHttpTools: ferramentas HTTP da conta
  ├── ai-tools-history.tsx      AiToolCallsHistory: auditoria das chamadas
  ├── ai-tuning.tsx             AiTuning: aba Ajuste (exemplos | avaliação)
  ├── ai-tuning-examples.tsx    AiTuningExamples
  └── ai-tuning-eval.tsx        AiTuningEval

src/components/settings/
  ├── ai-config.tsx             AiConfig: aba Setup (provedor, chave, comportamento)
  └── ai-knowledge.tsx          AiKnowledgeCard: base de conhecimento

src/components/inbox/
  └── ai-thread-banner.tsx      AiThreadBanner: estado do robô na conversa
```

### Onde cada peça mora

| Camada                         | Arquivos                                                                                                                                          | Guia    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Página e componentes           | `src/app/(dashboard)/agents/page.tsx`, `src/components/agents/*`, `src/components/settings/ai-*.tsx`, `src/components/inbox/ai-thread-banner.tsx` | 22      |
| Rotas                          | `src/app/api/ai/**/route.ts`                                                                                                                      | 21      |
| Gatilho da resposta automática | `src/lib/channels/ingest.ts` → `src/lib/ai/auto-reply.ts`                                                                                         | 17      |
| Tipos e constantes             | `src/lib/ai/types.ts`, `src/lib/ai/defaults.ts`                                                                                                   | 7, 27   |
| Configuração e chave           | `src/lib/ai/config.ts`, `validate.ts`, `provider-options.ts`, `src/lib/whatsapp/encryption.ts`                                                    | 9       |
| Portão de plano                | `src/lib/ai/plan-gate.ts`                                                                                                                         | 9       |
| Montagem do turno              | `src/lib/ai/compose.ts`, `context.ts`, `query.ts`                                                                                                 | 10      |
| Geração e handoff              | `src/lib/ai/generate.ts`, `handoff.ts`                                                                                                            | 11      |
| Adaptadores                    | `src/lib/ai/providers/{shared,openai,anthropic,openrouter}.ts`                                                                                    | 8       |
| Base de conhecimento           | `src/lib/ai/{chunk,embeddings,knowledge}.ts`, `src/lib/ai/ingest/*`                                                                               | 12, 13  |
| Laço de ferramentas            | `src/lib/ai/agent-loop.ts`                                                                                                                        | 14      |
| Catálogo e auditoria           | `src/lib/ai/tools/*` (`registry.ts`, `types.ts`, `audit.ts`, ...)                                                                                 | 15      |
| Ferramenta HTTP e SSRF         | `src/lib/ai/tools/{custom-tools,http,http-schema,http-headers}.ts`, `src/lib/http/safe-request.ts`                                                | 16      |
| Uso e versões do prompt        | `src/lib/ai/usage.ts`, `sources.ts`, `prompt-versions.ts`                                                                                         | 19      |
| Ajuste do agente               | `src/lib/ai/tuning/*`                                                                                                                             | 20      |
| Guarda de saída (links)        | `src/lib/ai/output-guard.ts`                                                                                                                      | 17.6    |
| Banco                          | `supabase/migrations/029`–`033`, `102`–`108`, `110`–`111` (a `112` é de outras tabelas do CRM)                                                    | 6, 6.10 |

---

## 2. Arquitetura e padrões

### 2.1 Camadas

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Interface                                                                │
│  /agents: AiPlayground · AiConfig (+ AiKnowledgeCard, AiKnowledgeSearch, │
│           AiModelSuggest, AiPromptVersionsDialog) · AiTools (+           │
│           AiHttpTools, AiToolCallsHistory) · AiTuning · AiUsageCard      │
│  inbox:   AiThreadBanner · botão de rascunho (message-composer.tsx)      │
└──────────────────────────────────────────────────────────────────────────┘
        │ fetch                                     mensagem recebida
        ▼                                                   │
┌─────────────────────────────────────────┐  ┌──────────────▼──────────────┐
│ Rotas /api/ai/** (guia 21)              │  │ channels/ingest.ts          │
│  requireRole → requireAiFeature →       │  │  → dispatchInboundToAiReply │
│  checkRateLimit → corpo → lib           │  │  (sem sessão, service role) │
└─────────────────────────────────────────┘  └─────────────────────────────┘
        │                                                   │
        ▼                                                   ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Lógica (src/lib/ai/)                                                     │
│  loadAiConfig        lê ai_configs (service role) e decifra a chave      │
│  composeAgentTurn    ÚNICO ponto que monta o turno: base + exemplos      │
│                      → canal → ferramentas + contexto → prompt           │
│  generateReply       sem ferramenta: callProvider uma vez                │
│                      com ferramenta: runAgentTurn (laço)                 │
│  parseGeneration     retira o sentinela [[HANDOFF]]                      │
│  logAiUsage          grava ai_usage_log (auto_reply e draft)             │
└──────────────────────────────────────────────────────────────────────────┘
        │                         │                          │
        ▼                         ▼                          ▼
┌───────────────────┐  ┌────────────────────────┐  ┌────────────────────────┐
│ Adaptadores       │  │ Recuperação            │  │ Ferramentas            │
│ generateOpenAi    │  │ searchKnowledge        │  │ registry (10 nativas)  │
│ generateAnthropic │  │ → RPC                  │  │ ferramentas HTTP       │
│ generateOpenRouter│  │ match_ai_knowledge_    │  │ auditoria              │
│ (shared.ts)       │  │ hybrid                 │  │ (claim_ai_tool_call)   │
└───────────────────┘  └────────────────────────┘  └────────────────────────┘
        │                         │                          │
        ▼                         ▼                          ▼
  APIs dos provedores     Postgres + pgvector         Postgres, endpoint
  (fetch, sem SDK)                                    HTTP do cliente
```

### 2.2 Fluxos de dados

#### A. Playground

```
AiPlayground: usuário digita e envia
        │  POST /api/ai/playground  { messages: [{ role, content }] }
        ▼
Rota (src/app/api/ai/playground/route.ts)
  ├─ requireRole('agent') → requireAiFeature
  ├─ limite por usuário (aiDraft, 20/min) e por conta (aiDraftAccount, 60/min)
  ├─ filtra papéis e conteúdo vazio, guarda os últimos 20 turnos
  ├─ loadAiConfig(supabaseAdmin(), accountId, { requireActive: false })
  ├─ composeAgentTurn({ mode: 'playground', sem conversationId })
  ├─ generateReply({ config, systemPrompt, messages, tools, toolContext,
  │                  fallbackSystemPrompt })
  └─ responde { reply, handoff, sources, tool_calls, steps,
                handoff_request?, tools_disabled?, stop_reason? }
        ▼
AiPlayground acrescenta o turno do assistente com fontes,
traço de ferramentas e avisos
```

O playground **não grava uso**: a rota não chama `logAiUsage`, e `LogAiUsageArgs.mode` só aceita `'auto_reply' | 'draft'` (`src/lib/ai/usage.ts:22`), com o mesmo `CHECK` no banco. Ver guia, seção 18.3.

#### B. Resposta automática (produção)

```
Mensagem recebida (Cloud API ou QR)
        ▼
channels/ingest.ts, dentro do after() da ingestão
  só se: nenhum fluxo consumiu, não é toque em botão, não é opt-out, há texto
        ▼
dispatchInboundToAiReply (auto-reply.ts), nunca lança
  ├─ conta bloqueada? plano sem ai_enabled? → sai
  ├─ loadAiConfig(db) → precisa de is_active e autoReplyEnabled
  ├─ automação ativa de mensagem/palavra-chave na conta? → sai
  ├─ conversa com atendente, pausada, ou no teto? → sai
  ├─ buildConversationContext (últimas 20 mensagens de texto)
  ├─ limite por conta (aiAutoReplyAccount, 30/min)
  ├─ composeAgentTurn({ mode: 'auto_reply', conversationId })
  ├─ com ferramentas: claim_ai_reply_slot ANTES do laço
  ├─ generateReply(...)
  ├─ void logAiUsage(db, { mode: 'auto_reply', ... })
  ├─ handoff ou texto vazio → handOff(resumo) e sai
  ├─ link que não está no prompt do turno → handOff e sai (output-guard.ts)
  ├─ sem ferramentas: claim_ai_reply_slot agora
  ├─ relê a conversa (stillOurs): humano assumiu? → sai
  └─ engineSendText({ ..., aiGenerated: true })
```

`handOff` liga `ai_autoreply_disabled`, grava `ai_handoff_summary` e, se houver destino configurado e ele ainda for membro atribuível, atribui a conversa só se ela continuar sem dono (`.is('assigned_agent_id', null)`, `auto-reply.ts:269-275`). Detalhe dos portões e da vaga atômica: guia, seção 17.

#### C. Rascunho no inbox

```
message-composer.tsx: botão de rascunho
        │  POST /api/ai/draft  { conversation_id }
        ▼
Rota: requireRole('agent') → requireAiFeature → limite por usuário e por conta
  ├─ loadAiConfig(supabaseAdmin(), accountId)        (exige is_active)
  ├─ composeAgentTurn({ mode: 'draft' })              (ferramentas só de leitura)
  ├─ generateReply(...)
  ├─ void logAiUsage(supabaseAdmin(), { mode: 'draft', ... })
  ├─ registerDraft(...)  → draft_id (liga o rascunho à mensagem enviada)
  └─ responde { draft, draft_id? }
```

O `draft_id` volta na rota de envio como `ai_draft_id`; se o atendente editou o texto, o par vira candidato a exemplo (guia, seções 18.1 e 20.2).

#### D. Painel de uso

```
AiUsageCard monta (só admin+)
        │  GET /api/ai/usage?days=30   (1 a 90)
        ▼
Rota: requireRole('admin')
  ├─ SELECT created_at, mode, provider, model, *_tokens, cost_usd
  │   FROM ai_usage_log WHERE account_id = X AND created_at >= início do dia local
  │   LIMIT 10.001
  ├─ agrega em memória: totals (com cost_usd), by_mode, by_model, daily
  └─ truncated = passou de 10.000 linhas
```

### 2.3 Padrão de integração de provedores

Cada provedor é uma função que recebe `ProviderArgs` e devolve `ProviderResult`. O seletor é um `switch` em `generate.ts`:

```typescript
// src/lib/ai/generate.ts
export async function callProvider(
  config: AiConfig,
  args: {
    systemPrompt: string;
    messages: AgentMessage[];
    tools?: ToolSpec[];
    timeoutMs: number;
  }
): Promise<ProviderResult> {
  const providerArgs = {
    apiKey: config.apiKey,
    model: config.model,
    systemPrompt: args.systemPrompt,
    messages: args.messages,
    timeoutMs: args.timeoutMs,
    providerOptions: config.providerOptions,
    ...(args.tools && args.tools.length > 0 ? { tools: args.tools } : {}),
  };
  switch (config.provider) {
    case 'openai':
      return generateOpenAi(providerArgs);
    case 'anthropic':
      return generateAnthropic(providerArgs);
    case 'openrouter':
      return generateOpenRouter(providerArgs);
    default:
      throw new AiError(`Unsupported AI provider: ${config.provider}`, {
        code: 'unsupported_provider',
        status: 400,
      });
  }
}
```

**Ponto-chave:** os modos (playground, rascunho, resposta automática, avaliação) não sabem qual provedor está em uso. Todos passam por `composeAgentTurn` e `generateReply`; o laço de ferramentas recebe `callProvider` como `callModel` e trabalha só com tipos neutros (`AgentMessage`, `ToolCall`).

---

## 3. Tecnologias e decisões

### Stack da interface

| Camada  | Tecnologia                                                                                                                                                                                                                                     | Onde                                    |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| UI      | React 19, componentes shadcn sobre `@base-ui/react`                                                                                                                                                                                            | todos                                   |
| Ícones  | `lucide-react`                                                                                                                                                                                                                                 | todos                                   |
| Avisos  | `sonner` (`toast`)                                                                                                                                                                                                                             | todos                                   |
| Gráfico | `BarChart` de `src/components/tremor/bar-chart.tsx` (usa `recharts`)                                                                                                                                                                           | `AiUsageCard`                           |
| Datas   | `date-fns` + `getDateFnsLocale`                                                                                                                                                                                                                | `AiUsageCard`, `AiPromptVersionsDialog` |
| i18n    | `next-intl`: `Agents.*`; `Settings.aiConfig` junto com `Agents.config` em `AiConfig`; `Inbox.aiBanner` na faixa; `Inbox.composer` no botão de rascunho (o título do botão é traduzido, os avisos de erro do rascunho são texto fixo em inglês) | todos                                   |
| Papel   | `useAuth()` + `canEditSettings(accountRole)`                                                                                                                                                                                                   | página, `AiConfig`, `AiUsageCard`       |
| Dados   | `fetch` direto, sem SWR nem React Query                                                                                                                                                                                                        | todos                                   |

### Decisões de design que o código segue

1. **Chave do cliente, cifrada.** AES-256-GCM com `ENCRYPTION_KEY` (`src/lib/whatsapp/encryption.ts`). A rota de configuração nunca devolve a chave: só `has_key` e `has_embeddings_key`. Desde a migração 111, `authenticated` não lê as colunas `api_key` e `embeddings_api_key`; por isso `loadAiConfig` recebe o cliente de service role (`config.ts:55-59`).
2. **Um ponto só monta o turno.** `composeAgentTurn` serve aos quatro modos. O playground usa o prompt do modo `auto_reply` (`compose.ts:136-138`), então o que o administrador vê é o que o cliente receberia.
3. **Sem SDK de provedor.** `fetch` com `AbortSignal.timeout`, um adaptador por provedor, normalização em `shared.ts`.
4. **Erro tipado.** `AiError` tem `code` e `status`, e as rotas devolvem `{ error, code }` para os erros de domínio. A tradução pelo `code` na tela é **parcial**: a base de conhecimento, o teste de recuperação, as ferramentas, as ferramentas HTTP, o histórico de chamadas e a aba Ajuste traduzem pelo código; o Setup (`AiConfig`), o Playground, o painel de uso, o histórico de versões do prompt e a faixa do inbox mostram a mensagem em inglês do servidor (`data.error`), com texto traduzido só de reserva. Vários erros nem trazem `code` (401, 403 de papel, 403 do portão de plano, 429, 500 e 400 de validação simples). Guia, seções 21 e 22.1.
5. **Handoff por sentinela e por ferramenta.** O modelo escreve `[[HANDOFF]]` (`HANDOFF_SENTINEL`, `untrusted.ts:15`) ou chama a ferramenta `handoff_to_human`. Gastar os 4 passos sem resposta também vira handoff.
6. **Uso de melhor esforço.** `logAiUsage` nunca lança e é chamado com `void` no caminho feliz da resposta automática e do rascunho: contabilidade não pode atrasar nem derrubar a resposta.
7. **Transcrição controlada no cliente.** O playground não guarda estado no servidor: a tela envia a transcrição inteira a cada turno.

---

## 4. Componentes

### 4.1 Página `/agents`

`AgentsPage` (Client Component, sem props) faz **uma** chamada a `GET /api/ai/config` antes de renderizar qualquer aba:

- `feature_in_plan === false` → mostra só o parágrafo `notInPlan`, sem abas (a rota responde 200 com `{ configured: false, feature_in_plan: false }` quando o plano não tem IA).
- `configured` → aba inicial Playground; senão, Setup. Erro de rede → Setup.

| Aba         | Valor        | Visível para                        | Componente     |
| ----------- | ------------ | ----------------------------------- | -------------- |
| Playground  | `playground` | todos (a rota exige agente ou mais) | `AiPlayground` |
| Setup       | `setup`      | todos (somente leitura sem admin)   | `AiConfig`     |
| Ferramentas | `tools`      | admin ou mais                       | `AiTools`      |
| Ajuste      | `tuning`     | admin ou mais                       | `AiTuning`     |
| Uso         | `usage`      | admin ou mais                       | `AiUsageCard`  |

"Admin ou mais" é `canEditSettings(accountRole)`. As abas só escondem a interface; cada rota repete a checagem de papel.

### 4.2 AiPlayground

**Propósito:** conversar com o agente antes de ligá-lo, sem enviar nada ao WhatsApp.

```typescript
<AiPlayground onGoToSetup={() => setTab('setup')} />
```

**Props:** `onGoToSetup?: () => void`, mostrado como link no estado vazio.

**Estado:** `turns: Turn[]`, `input: string`, `sending: boolean`, mais `scrollRef` para rolar ao fim a cada turno.

```typescript
// src/components/agents/ai-playground.tsx
interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** assistant-only: the agent signalled a human handoff on this turn. */
  handoff?: boolean;
  /** assistant-only: knowledge-base excerpts that grounded this turn
   *  (SPEC 089 D-14). Admin-only view; never part of the customer text. */
  sources?: PlaygroundSource[];
  /** assistant-only: tools the agent called on this turn (SPEC 089 F4).
   *  Writes are simulated in the playground (D-18). */
  toolCalls?: PlaygroundToolCall[];
  /** assistant-only: how many model steps the turn took. */
  steps?: number;
  /** assistant-only: the model refused tools; the turn ran without them. */
  toolsDisabled?: boolean;
  /** assistant-only: the agent used all its steps without replying. */
  stepLimit?: boolean;
}
```

**Endpoint:** `POST /api/ai/playground` com `{ messages: next.map((m) => ({ role: m.role, content: m.content })) }`. Provedor, modelo, prompt e ferramentas vêm da configuração **salva**: para testar um prompt novo é preciso salvar antes.

**O que aparece dentro do balão do assistente** (nada disso vai ao cliente):

- **Fontes** (`data-testid="playground-sources"`): agrupadas por documento por `groupSources`, como "Título (N trechos) · ...". Lista vazia mostra `noSources`.
- **Traço de ferramentas** (`<details>`, `data-testid="playground-tool-calls"`): número de chamadas e, se mais de um, de passos. Cada item mostra o nome, os argumentos em JSON cortados em 200 caracteres (`formatArgs`) e o status: `ok`, `error` (em vermelho, com o código) ou `simulated` (em âmbar).
- **Avisos:** `toolsUnsupported` quando `tools_disabled === 'unsupported'`; `stepLimit` quando `stop_reason === 'step_limit'`; `handoffNote` quando `handoff`.

**Comportamentos:**

1. Enter envia; Shift+Enter quebra a linha.
2. Em erro HTTP: `ai_not_configured` mostra `notConfigured`; outro erro mostra `data.error` ou `replyFailed`. Em falha de rede, `agentUnreachable`. Nos dois casos o turno do usuário é desfeito e o texto volta ao campo.
3. Sem streaming: um indicador "pensando" até a resposta inteira chegar.
4. "Reset" zera `turns`.

Detalhe da rota e do que o playground executa de verdade (leituras reais, escritas simuladas, sem auditoria): guia, seção 18.2.

### 4.3 AiConfig (aba Setup)

**Arquivo:** `src/components/settings/ai-config.tsx`. **Props:** nenhuma. Usa `useAuth()` para `accountId`, `accountRole` e `profileLoading`; `canEdit = canEditSettings(accountRole)`.

**Estado principal:** `provider`, `model`, `apiKey` + `keyEdited` + `hasStoredKey`, `embeddingsKey` + `embeddingsKeyEdited` + `hasStoredEmbeddingsKey`, `embeddingsProvider`, `denyDataCollection`, `systemPrompt` e `savedPrompt`, `isActive`, `autoReplyEnabled`, `maxPerConversation`, `handoffAgentId`, `members`, `historyOpen`.

**Endpoints:**

| Ação         | Chamada                                                                    |
| ------------ | -------------------------------------------------------------------------- |
| Carregar     | `GET /api/ai/config` (e `fetchAccountMembers()` para o destino do handoff) |
| Testar chave | `POST /api/ai/test` com `{ provider, model, api_key }`                     |
| Salvar       | `POST /api/ai/config` com o corpo abaixo                                   |
| Remover      | `DELETE /api/ai/config`                                                    |

```typescript
// src/components/settings/ai-config.tsx
const buildBody = () => ({
  provider,
  model: model.trim(),
  api_key: keyPayload(),
  embeddings_api_key: embeddingsKeyPayload(),
  system_prompt: systemPrompt.trim() || null,
  is_active: isActive,
  auto_reply_enabled: autoReplyEnabled,
  auto_reply_max_per_conversation: maxPerConversation,
  handoff_agent_id: handoffAgentId || null,
  embeddings_provider: embeddingsProvider,
  // Only meaningful on OpenRouter; harmless to store on the others.
  deny_data_collection: denyDataCollection,
});
```

`keyPayload()` é `undefined` se a chave não foi editada; `embeddingsKeyPayload()` é `undefined` (mantém), `null` (campo esvaziado: limpa) ou o texto.

**Comportamentos relevantes para portar:**

- **Chave mascarada.** Com chave guardada, o campo mostra `••••••••••••••••` e **limpa no foco**; só é enviada se editada. O mesmo vale para a chave de embeddings.
- **Modelo em texto livre.** O _placeholder_ é `AI_PROVIDER_DEFAULT_MODEL[provider]`. Trocar de provedor só troca o modelo se o atual for um dos padrões ou estiver vazio (`handleProviderChange`).
- **Só no OpenRouter:** o painel `AiModelSuggest`, o aviso de privacidade e o interruptor `deny_data_collection`. Sem chave própria de embeddings, o seletor de provedor de embeddings trava em `openrouter` e a chave do chat é reaproveitada.
- **Dependências entre controles.** Resposta automática fica desabilitada sem o interruptor geral; teto por conversa (1 a 20) e destino do handoff ficam desabilitados sem a resposta automática. O destino usa o sentinela `__queue__` para "fila", porque o Select não aceita valor vazio.
- **Carga por conta.** `loadedAccountIdRef` guarda o `accountId` carregado, não um booleano, para recarregar ao trocar de conta.
- **Componentes filhos:** `AiPromptVersionsDialog` (botão "Histórico", só com configuração salva), `AiKnowledgeCard` e, só para admin, `AiKnowledgeSearch`.

Os provedores do seletor estão escritos à mão (três `SelectItem`, mais os mapas `PROVIDER_LABEL` e `KEY_PLACEHOLDER`), não gerados de `AI_PROVIDERS`.

### 4.4 AiModelSuggest

```typescript
<AiModelSuggest query={model} disabled={disabled} onPick={setModel} />
```

**Props:** `query` (texto atual do campo), `disabled?`, `onPick(modelId)`.

**Estado:** `open`, `loading`, `failed`, `models`, e um contador `seq` para descartar resposta antiga.

**Endpoint:** `GET /api/ai/models?provider=openrouter&q=<texto>`, com _debounce_ de 300 ms, só enquanto o painel está aberto. Cada item mostra id, selo "tools"/"sem tools", nome, contexto e preço por milhão de tokens. Escolher preenche o campo e fecha o painel. **É conveniência: o campo continua aceitando qualquer texto.**

### 4.5 AiPromptVersionsDialog

```typescript
<AiPromptVersionsDialog
  open={historyOpen}
  onOpenChange={setHistoryOpen}
  currentPrompt={savedPrompt}
  hasUnsavedEdits={systemPrompt.trim() !== savedPrompt}
  onRestored={() => void fetchConfig()}
/>
```

**Endpoints:** `GET /api/ai/prompt-versions` ao abrir; `POST /api/ai/prompt-versions/[id]/restore` para restaurar (o servidor grava uma versão **nova**). A comparação é local, com `diffLines` importado de `src/lib/ai/prompt-versions.ts`, contra o prompt salvo atual (`__current__`), a versão anterior (`__previous__`) ou outra versão. Mostra aviso quando há edição não salva no campo. Guia, seção 19.3.

### 4.6 AiKnowledgeCard

```typescript
<AiKnowledgeCard
  accountId={accountId}
  canEdit={canEdit}
  hasEmbeddingsKey={provider === 'openrouter' || hasOwnEmbeddingsKey}
/>
```

**Props:** `accountId: string | null`, `canEdit: boolean`, `hasEmbeddingsKey: boolean` (só muda o texto da descrição: busca semântica ligada ou só por palavras).

**Endpoints:**

| Ação                   | Chamada                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| Listar                 | `GET /api/ai/knowledge`                                          |
| Abrir para editar      | `GET /api/ai/knowledge/[id]` (traz `content` e, em FAQ, `pairs`) |
| Texto ou FAQ novo      | `POST /api/ai/knowledge`                                         |
| Arquivo                | `POST /api/ai/knowledge/upload` (`FormData`)                     |
| Página por URL         | `POST /api/ai/knowledge/import-url`                              |
| Editar, ligar/desligar | `PATCH /api/ai/knowledge/[id]`                                   |
| Apagar                 | `DELETE /api/ai/knowledge/[id]`                                  |
| Reindexar um ou todos  | `POST /api/ai/knowledge/reindex` com `{ ids? }`                  |

**Comportamentos:**

- **Atualiza sozinho a cada 3 s** (`POLL_MS = 3000`) enquanto houver documento `pending` ou `indexing`, porque a indexação roda fora da requisição.
- **Arquivo validado no cliente:** extensões `.pdf,.docx,.txt,.md,.csv` e 10 MB (`MAX_FILE_BYTES`). O `FormData` vai sem `Content-Type` manual.
- **Interruptor `is_enabled` otimista**, revertido se o `PATCH` falhar.
- **Erros traduzidos pelo `code`** (`duplicate_content` com o título existente, `quota_exceeded` com o limite, os demais por `t.has`).
- Apagar documento não pede confirmação.

Guia, seção 12.

### 4.7 AiKnowledgeSearch ("Testar recuperação")

**Props:** nenhuma. **Estado:** `query`, `maxDistance` (texto), `loading`, `result`, `expanded`.

**Endpoint:** `POST /api/ai/knowledge/search` com `{ query, max_distance? }`. A distância aceita vírgula decimal e precisa estar entre 0 e 2; o _placeholder_ é `KNOWLEDGE_MAX_DISTANCE` (0,55). Não chama o modelo.

**Mostra:** avisos (`search_failed`, `embeddings_key_unreadable`), uma linha de diagnóstico (vetor ligado, falhou ou desligado; palavras usadas na busca textual; teto de distância), e a lista ranqueada com título, origem (`semantic`, `lexical`, `both`), score com 4 casas, distância com 3 e prévia de 240 caracteres expansível. É a ferramenta para calibrar o limiar (guia, seção 13).

### 4.8 AiTools (aba Ferramentas)

```typescript
<AiTools
  onGoToSetup={() => setTab('setup')}
  onGoToPlayground={() => setTab('playground')}
/>
```

**Props:** `onGoToSetup`, `onGoToPlayground` (botões de atalho).

**Estado:** `meta` (resposta do servidor), `saved` e `draft` (estado salvo e rascunho, comparados para `dirty`), `options` (etiquetas, campos, funis, etapas), `testResult`.

**Endpoints:**

- `GET /api/ai/tools` → `catalog`, `tools_config`, `configured`, `migration_pending`, `write_calls_per_conversation` (o teto de escritas por conversa, que a tela mostra no quinto item da caixa de aviso).
- Em paralelo, as opções **direto do banco no navegador** (`createClient()`, sujeito a RLS): `tags`, `custom_fields`, `pipelines`, `pipeline_stages`.
- `PUT /api/ai/tools` com `{ tools_config }`.
- `POST /api/ai/tools/test` → `status: 'supported' | 'no_call' | 'unsupported'`.

Listas que cada ferramenta exige quando ligada:

```typescript
// src/components/agents/ai-tools.tsx
get_contact_profile: ['visible_fields'],
list_contact_deals: ['pipeline_ids'],
update_contact_fields: ['writable_fields'],
add_contact_tags: ['tag_ids'],
remove_contact_tags: ['tag_ids'],
create_deal: ['pipeline_ids', 'stage_ids'],
move_deal_stage: ['pipeline_ids', 'stage_ids'],
```

`normalizeEntry` envia só as listas que a ferramenta usa e só ids conhecidos. Salvar fica bloqueado sem configuração, com migração pendente ou sem as opções carregadas. Embaixo, renderiza `AiHttpTools` e `AiToolCallsHistory`. Guia, seções 14 e 15.

### 4.9 AiHttpTools

**Props:** nenhuma. **Endpoints:** `GET/POST /api/ai/custom-tools`, `PATCH/DELETE /api/ai/custom-tools/[id]`, `POST /api/ai/custom-tools/[id]/test` com `{ arguments }` (simulação: devolve `simulation.would_call`, não chama o endpoint).

Formulário com nome, descrição, URL, método, risco, tempo limite em segundos (padrão 8), até 10 campos (`MAX_FIELDS`) e até 10 cabeçalhos (`MAX_HEADERS`). O valor do cabeçalho é `type="password"` com `autoComplete="new-password"` e é **só de escrita**. Erro de formulário fica dentro do diálogo; apagar pede confirmação. Guia, seção 16.

### 4.10 AiToolCallsHistory

**Props:** nenhuma. **Endpoint:** `GET /api/ai/tool-calls?limit=50&before=<created_at da última linha>` (paginação por cursor; a junção da página seguinte descarta ids repetidos). Cada linha expande para mostrar status, duração, motivo do erro, entrada e resumo da saída, que já chegam mascarados do servidor. Guia, seção 15.6.

### 4.11 AiTuning (aba Ajuste)

**Props:** nenhuma. Alterna entre `AiTuningExamples` e `AiTuningEval`.

- `AiTuningExamples`: `GET/POST /api/ai/examples`, `PATCH/DELETE /api/ai/examples/[id]`, `POST /api/ai/examples/reindex`, `POST /api/ai/examples/search`, e um link de download para `GET /api/ai/examples/export` (com `?include_system=1` opcional). A lista abre no filtro **`candidate`** (os candidatos a revisar), com os três filtros de status (`candidate`, `approved`, `rejected`), e é paginada de **30 em 30** (`limit` e `offset`, com o botão "carregar mais" enquanto `has_more`). Apagar pede `window.confirm`.
- `AiTuningEval`: `GET/POST /api/ai/eval/cases`, `PATCH/DELETE /api/ai/eval/cases/[id]`, `GET/POST /api/ai/eval/runs`, `GET /api/ai/eval/runs/[id]`, `PATCH /api/ai/eval/results/[id]`. A seleção de casos começa com os **primeiros 10** (o máximo por rodada, `max_cases_per_run`). A rodada abre um diálogo de confirmação (com estimativa de custo pela última rodada concluída, quando há) e envia `{ confirm: true, case_ids }`. Enquanto há rodada em andamento, a tela **se atualiza a cada 12 s** (`EVAL_POLL_MS`, o detalhe das rodadas escolhidas e as listas: três pedidos por ciclo, 15 por minuto dos 30 do balde `ai-eval-runs`; com 3 s a tela estourava o limite). Um ciclo que falha mantém os dados já na tela. Há **comparação A/B**: dois seletores de rodada (por padrão, B é a mais nova e A a anterior), e a tela pareia os resultados das duas por caso (pelo id do caso, senão pelo título) lado a lado, com o veredito humano em cada um. Apagar caso pede `window.confirm`.

Guia, seção 20 (lógica, mascaramento e limites).

### 4.12 AiUsageCard (aba Uso)

**Props:** nenhuma. Lê `accountId`, `accountRole` e `profileLoading` de `useAuth()`; renderiza `null` para quem não é admin ou mais.

**Estado:** `days` (7, 30 ou 90; padrão 30), `loading`, `data`, e `loadedRef` com a chave `${accountId}:${days}` para não buscar duas vezes a mesma combinação.

```typescript
// src/components/agents/ai-usage.tsx
interface UsageResponse {
  window_days: number;
  truncated: boolean;
  totals: {
    calls: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    /** USD; null when no call reported a cost (only OpenRouter does). */
    cost_usd: number | null;
  };
  by_mode: {
    auto_reply: { calls: number; tokens: number };
    draft: { calls: number; tokens: number };
  };
  by_model: {
    model: string;
    provider: string;
    calls: number;
    tokens: number;
    cost_usd: number | null;
  }[];
  daily: { date: string; tokens: number; calls: number }[];
}
```

`truncated` é verdadeiro quando a janela passou de 10.000 linhas (`MAX_ROWS` em `src/app/api/ai/usage/route.ts:14`). `by_mode` tem só `auto_reply` e `draft`: playground e avaliação não entram aqui.

**Mostra:** tokens totais, chamadas, **custo só se `cost_usd !== null`**, tokens de resposta automática e de rascunho (componente local `Stat`), barras de tokens por dia, lista por modelo (com custo quando houver), e notas de custo e de janela truncada. Sem uso na janela, mostra um estado vazio.

### 4.13 AiThreadBanner (caixa de entrada)

**Arquivo:** `src/components/inbox/ai-thread-banner.tsx`, usado por `message-thread.tsx`.

```typescript
// src/components/inbox/ai-thread-banner.tsx
interface AiThreadBannerProps {
  conversationId: string;
  /** `conversations.ai_autoreply_disabled` — bot paused on this thread. */
  disabled: boolean;
  /** `conversations.ai_handoff_summary` — note the bot left on handoff. */
  handoffSummary?: string | null;
  /** Current assignee; when a human owns the thread the bot won't run,
   *  so the "AI active" banner is suppressed. */
  assignedAgentId?: string | null;
  /** The acting agent — "Take over" assigns the thread to them. */
  currentUserId?: string | null;
  /** Called after a successful toggle so the parent can patch its local
   *  conversation state (the realtime UPDATE also arrives, but this keeps
   *  the banner instant). */
  onChange?: (patch: {
    ai_autoreply_disabled: boolean;
    assigned_agent_id?: string | null;
  }) => void;
}
```

**Estado da conta:** `GET /api/ai/config`, guardado num `Map` por `accountId` **só em caso de sucesso** (falha não envenena o cache). O robô é considerado ligado quando `configured && is_active && auto_reply_enabled`.

**Quatro estados:**

| Situação                        | Faixa                                                  |
| ------------------------------- | ------------------------------------------------------ |
| Conta sem resposta automática   | nada                                                   |
| Pausado na conversa             | `pausedTitle`, o resumo do handoff e o botão "Retomar" |
| Ativo, mas com humano atribuído | nada                                                   |
| Ativo                           | `activeText` e o botão "Assumir"                       |

**Endpoint:** `POST /api/ai/autoreply/[conversationId]` com `{ paused, assign_to_me: paused }`. "Assumir" pausa e atribui ao próprio atendente; "Retomar" despausa, e a rota solta a atribuição, zera `ai_reply_count` e limpa o resumo. Zero linhas atualizadas responde 403 (a política de linha recusou). Essa rota **não** é o despacho da resposta automática: é só o interruptor por conversa.

---

## 5. Lógica de IA (`src/lib/ai/`), em visão geral

### 5.1 `AiConfig`

```typescript
// src/lib/ai/types.ts
export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
  systemPrompt: string | null;
  isActive: boolean;
  autoReplyEnabled: boolean;
  autoReplyMaxPerConversation: number;
  /** Where auto-reply hands a conversation off when the model bails: an
   *  agent's `auth.users.id`, or null to leave it unassigned (drop into
   *  the shared queue). */
  handoffAgentId: string | null;
  /** Who serves embeddings and with which key, already resolved (own
   *  embeddings key, or — on OpenRouter — the chat key reused, D-3). When
   *  set, the knowledge base is embedded and semantic retrieval turns on;
   *  when null, retrieval falls back to lexical full-text search. */
  embeddingsTarget: EmbeddingsTarget | null;
  /** Provider options (privacy filter etc.). */
  providerOptions: AiProviderOptions;
  /** Per-tool on/off and allow-lists (`tools_config`, migration 105,
   *  SPEC 089 D-16). Absent = every tool off. */
  toolsConfig?: ToolsConfig;
}
```

Não existe campo `embeddingsApiKey` na interface: a chave de embeddings é resolvida em `embeddingsTarget` por `resolveEmbeddingsTarget` (chave própria vence; no OpenRouter sem chave própria, reaproveita a do chat; senão `null` e a busca fica só por palavras).

### 5.2 `loadAiConfig`

```typescript
export async function loadAiConfig(
  db: SupabaseClient,
  accountId: string,
  opts: { requireActive?: boolean } = {}
): Promise<AiConfig | null>;
```

- `requireActive` é `true` por padrão; o playground passa `false`.
- Devolve `null` sem linha, com `is_active` falso (quando exigido) ou com `api_key` vazia.
- Chave do chat que não decifra **lança**; chave de embeddings que não decifra só registra um aviso e desliga a busca semântica.
- Sem a coluna `tools_config` (erro `42703`), relê sem ela: ferramentas desligadas, o resto funciona.
- **`db` precisa ser o cliente de service role** (`supabaseAdmin()`), por causa da migração 111. Todas as rotas que chamam a função passam `supabaseAdmin()`.

Guia, seção 9.

### 5.3 `generateReply` e `GenerateResult`

```typescript
// src/lib/ai/generate.ts
export interface GenerateArgs {
  config: AiConfig;
  /** Fully-built system prompt (see `buildSystemPrompt`). */
  systemPrompt: string;
  /** Recent conversation turns, oldest first. */
  messages: ChatMessage[];
  tools?: AgentTool[];
  toolContext?: ToolContext | null;
  fallbackSystemPrompt?: string;
}
```

(Comentários de `tools`, `toolContext` e `fallbackSystemPrompt` omitidos.) Sem ferramentas, uma chamada a `callProvider` e `parseGeneration`. Com ferramentas, `runAgentTurn`; o turno vira handoff se o texto final tiver o sentinela, se o laço gastar os 4 passos (`step_limit`) ou se o modelo chamar `handoff_to_human`.

```typescript
// src/lib/ai/generate.ts
export function parseGeneration(
  raw: string,
  usage: AiUsage | null = null
): GenerateResult {
  const handoff = raw.includes(HANDOFF_SENTINEL);
  const text = raw.split(HANDOFF_SENTINEL).join('').trim();
  return { text, handoff, usage };
}
```

`GenerateResult` (em `types.ts`) tem `text`, `handoff`, `usage` (somado em todos os passos) e, em turno com ferramentas, `steps`, `toolCalls`, `toolSources`, `toolsDisabled`, `stopReason` e `handoffRequest`.

O prompt é montado por `buildSystemPrompt` (`defaults.ts`): papel, diretrizes, aviso de conteúdo não confiável, canal só de texto (quando for o caso), protocolo de handoff (modo `auto_reply`), regras de ferramentas, trechos da base embrulhados em `<knowledge_excerpt>` e neutralizados por `neutralizeUntrusted`, exemplos aprovados e, **por último**, o texto do administrador sob `Business context and instructions:`.

### 5.4 Adaptadores

| Provedor   | Função               | Endpoint                                        | Limite de saída               | Transcrição          |
| ---------- | -------------------- | ----------------------------------------------- | ----------------------------- | -------------------- |
| OpenAI     | `generateOpenAi`     | `https://api.openai.com/v1/chat/completions`    | `max_completion_tokens: 1024` | `mergeConsecutive`   |
| Anthropic  | `generateAnthropic`  | `https://api.anthropic.com/v1/messages`         | `max_tokens: 1024`            | `normalizeTurnOrder` |
| OpenRouter | `generateOpenRouter` | `https://openrouter.ai/api/v1/chat/completions` | `max_tokens: 1024`            | `normalizeTurnOrder` |

O limite é `MAX_OUTPUT_TOKENS = 1024` (`defaults.ts:55`). Nenhum adaptador envia `temperature`. Peças comuns em `shared.ts`: `ProviderArgs`, `splitToolTail`, `normalizeUsage` (Anthropic não manda total; o OpenRouter manda `cost`), `toNetworkError` (`timeout` vs `network_error`), `providerHttpError` (`invalid_key`, `insufficient_credits`, `rate_limited`, `data_policy_no_endpoint`, `tools_unsupported`, `provider_error`; o corpo cru nunca é guardado) e o formato OpenAI compartilhado (`toOpenAiMessages`, `toOpenAiTools`, `parseOpenAiChoice`). Guia, seção 8.

### 5.5 Handoff

Dois caminhos, ambos em `auto-reply.ts`, com resumo de `handoff.ts`:

- **Sentinela** `[[HANDOFF]]`, `step_limit` ou texto vazio → `buildHandoffSummary` (determinístico, sem outra chamada ao modelo; cita a última mensagem do cliente em até 160 caracteres).
- **Ferramenta** `handoff_to_human` → `buildAgentHandoffSummary` com o motivo (200) e o resumo (500) escritos pelo modelo, marcados `[AI-written from the customer's messages, unverified]`.

No playground o handoff só aparece como aviso no balão; no rascunho, não há protocolo de handoff no prompt. Guia, seção 11.

### 5.6 Uso

```typescript
// src/lib/ai/usage.ts
export interface LogAiUsageArgs {
  accountId: string;
  conversationId: string | null;
  mode: 'auto_reply' | 'draft';
  provider: AiProvider;
  model: string;
  usage: AiUsage | null;
  knowledgeDocumentIds?: string[];
  steps?: number;
  toolCalls?: number;
}
```

(Comentários omitidos.) `logAiUsage` não grava nada com `usage` nulo, só envia `cost_usd`, `knowledge_document_ids`, `steps` e `tool_calls` quando há valor, e engole qualquer erro. Quando um turno falha no meio, a resposta automática grava o uso parcial (`partialOf(err)`) **aguardando** a gravação, porque a quota de ferramentas depende dela. Guia, seção 19.1.

### 5.7 Portão de plano e versões do prompt

- `hasAiFeature` / `requireAiFeature` (`plan-gate.ts`) leem `plan_feature_strict(account, 'ai_enabled')` com service role. Chave ausente ou erro = sem IA (falha fechada). As rotas que gastam token ou mudam configuração chamam `requireAiFeature` logo depois de `requireRole`; a resposta automática chama `hasAiFeature` depois da checagem de conta bloqueada. Guia, seção 9.6.
- `recordPromptVersion` grava em `ai_prompt_versions` quando o prompt muda (`promptChanged`), em melhor esforço. Guia, seção 19.3.

---

## 6. Base de conhecimento, em resumo

| Aspecto       | No código                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Tabelas       | `ai_knowledge_documents` (documento, estado de indexação) e `ai_knowledge_chunks` (fatias, vetor, `fts`, `fts_pt`)       |
| Fontes        | texto colado, arquivo (PDF, DOCX, TXT, MD, CSV), página por URL, pares de pergunta e resposta                            |
| Indexação     | documento nasce `pending`; fatiamento e embeddings rodam em `after()`; a fase 8 do cron retoma os parados                |
| Fatiamento    | 1200 caracteres com 150 de sobreposição (`chunk.ts:31-32`), título prefixado                                             |
| Embeddings    | `text-embedding-3-small`, 1536 dimensões, por OpenAI ou OpenRouter (`embeddings.ts`)                                     |
| Recuperação   | `searchKnowledge` → RPC `match_ai_knowledge_hybrid`: vetor (`<=>`, cosseno) + texto, fundidos por posição (`1/(60+pos)`) |
| Limiar        | distância máxima 0,55 para trecho que só a busca vetorial achou (`KNOWLEDGE_MAX_DISTANCE`)                               |
| Trechos/turno | 5 (`KNOWLEDGE_TOP_K`); a consulta são as últimas até 3 mensagens do cliente, até 600 caracteres                          |
| Falha         | melhor esforço: sem embeddings, só texto; RPC com erro, zero trechos; nunca lança                                        |

Guia, seções 12 e 13.

---

## 7. Ferramentas, em resumo

- **Catálogo nativo** (`tools/types.ts:172-183`): `search_knowledge`, `get_contact_profile`, `list_contact_deals`, `update_contact_fields`, `add_contact_tags`, `remove_contact_tags`, `create_deal`, `move_deal_stage`, `add_internal_note`, `handoff_to_human`. Nenhuma apaga dados.
- **Tudo nasce desligado** (`tools_config` vazio). Listas permitidas vazias não permitem nada.
- **Por modo** (`toolsForTurn`): rascunho só leitura; playground e avaliação com escritas simuladas (`dryRun`); resposta automática com escritas reais. `AI_TOOL_WRITES=off` desliga todas as escritas reais (`tools/kill-switch.ts`).
- **Laço** (`runAgentTurn`): até 4 chamadas ao modelo, 60 s por turno, 8 ferramentas por passo, 8 ferramentas por turno (`MAX_CALLS_PER_TURN`), 10 s por ferramenta. Erro de ferramenta não derruba o turno; o modelo recebe o código.
- **Contexto preso à conversa:** nenhum esquema de entrada tem id de conta, contato ou conversa; o alvo vem de `buildToolContext`.
- **Auditoria:** chamada real é reivindicada em `ai_tool_calls` antes de rodar (`claim_ai_tool_call`), com teto de 10 escritas por conversa e quota mensal decididos no banco.
- **Ferramentas HTTP da conta** (`ai_custom_tools`): URL fixa cadastrada pelo admin, saída só por `safeRequest`, cabeçalhos cifrados e só de escrita.

Guia, seções 14, 15 e 16.

---

## 8. Segurança

### Chave cifrada e colunas fechadas

```typescript
// Ao salvar (src/app/api/ai/config/route.ts)
const encryptedKey = rawKey ? encrypt(rawKey) : null;
```

- AES-256-GCM, chave mestra em `ENCRYPTION_KEY`. Trocar a variável invalida todas as chaves guardadas.
- `GET /api/ai/config` lê os campos não secretos com o cliente de sessão e, numa segunda consulta de service role filtrada pela conta, só a presença das chaves, que vira `has_key` / `has_embeddings_key` (booleanos). A chave nunca sai da rota.
- Migração 111: `REVOKE SELECT ON TABLE public.ai_configs FROM authenticated` seguido de `GRANT SELECT` por coluna, sem as colunas cifradas. Por isso a leitura que decifra passa por `supabaseAdmin()` com `account_id` já validado pela sessão.

### RLS

As políticas usam o predicado `is_account_member(account_id, papel_mínimo)`, não `auth.uid()`:

```sql
-- supabase/migrations/029_ai_reply.sql
CREATE POLICY ai_configs_select ON ai_configs FOR SELECT
  USING (is_account_member(account_id));

CREATE POLICY ai_configs_insert ON ai_configs FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin'));
```

Leitura por membro, escrita por admin ou mais. Tabela por tabela (uso, auditoria, ferramentas HTTP, ajuste): guia, seção 6.5.

### Registros que só crescem

- `ai_usage_log`: não há política de INSERT para `authenticated`; a gravação é do service role. Leitura só admin ou mais. Não há purga.
- `ai_tool_calls`: ninguém escreve direto; só as funções `claim_ai_tool_call` e `finish_ai_tool_call`. A migração 110 criou `purge_ai_tool_calls` (retenção de 90 dias), chamada pelo cron.

### Defesas no texto que sai

- Resposta da resposta automática com link que não aparece no prompt do turno é **retida** e vira handoff (`findDisallowedLinks`, `auto-reply.ts:402-420`).
- Antes de enviar, a resposta automática relê a conversa (`stillOurs`); a migração 110 faz `claim_ai_reply_slot` recusar vaga em conversa pausada ou atribuída.

Guia, seção 23.

---

## 9. Lições aprendidas

### O que funciona

1. **Um ponto só monta o turno.** Entrada nova (exemplos, perfil) entra uma vez e vale para todos os modos.
2. **Adaptador por provedor com tipos neutros.** O laço de ferramentas não sabe qual provedor está em uso.
3. **Erro tipado com `code` estável.** As mensagens da API ficam em inglês e os erros de domínio trazem `code`. A tela traduz pelo código em parte dos componentes; em outros (Setup, Playground, uso, histórico do prompt, faixa do inbox) mostra a mensagem do servidor como veio.
4. **Handoff por sentinela, por ferramenta e por limite de passos.** Na dúvida, o agente se cala e passa a um humano.
5. **Contabilidade de melhor esforço.** Uso, histórico de prompt e recuperação nunca derrubam a resposta.
6. **Decisões atômicas no banco.** Vaga por conversa, teto de escritas e quota são funções SQL, não "ler e depois agir".
7. **Transcrição local no playground.** Sem estado no servidor; reset é zerar um array.

### Anti-patterns evitados

1. **Chave global de provedor.** Cada conta usa a própria chave; não há variável de ambiente de chave de IA.
2. **Ler coluna cifrada com o cliente de sessão.** Desde a 111 isso dá `42501`; a leitura é sempre por service role com `account_id` validado.
3. **Aguardar a contabilidade no caminho do cliente.** `logAiUsage` é chamado com `void` e engole erros. A exceção é o uso parcial de um turno que falhou, que é aguardado porque a quota depende dele.
4. **Confiar no texto do prompt como defesa.** A proteção contra injeção está no desenho: contexto preso à conversa, listas fechadas, nenhuma ferramenta destrutiva, limites, auditoria e guarda de links.
5. **"Ler o contador e depois enviar".** Substituído por `claim_ai_reply_slot`.

### O que ainda falta (decida no seu projeto)

- O playground e o teste de ferramentas gastam tokens que **não aparecem em lugar nenhum** (guia, seção 18.3). A avaliação grava os próprios tokens e custo na rodada.
- O limite de taxa é em memória, por instância do servidor (guia, seção 19.4).

---

## 10. Extensão: adicionar um provedor

O texto antigo dizia que bastava um adaptador "sem alterar schema". É falso: o provedor é restrito por `CHECK` no banco. A lista completa:

1. **Tipo.** Acrescente o valor em `AiProvider` e em `AI_PROVIDERS` (`src/lib/ai/types.ts:11-18`). As rotas `POST /api/ai/config` e `POST /api/ai/test` validam contra `AI_PROVIDERS`.
2. **Migração.** Troque os CHECKs `ai_configs_provider_check` e `ai_usage_log_provider_check` (a 102 é o modelo: descobre o nome pelo catálogo, derruba e recria). Sem isso, salvar a configuração e gravar o uso falham.
3. **Adaptador** em `src/lib/ai/providers/<nome>.ts`, com a assinatura `(args: ProviderArgs) => Promise<ProviderResult>`:
   - `fetch` com `signal: AbortSignal.timeout(timeoutMs)`; rejeição passa por `toNetworkError`;
   - resposta não 2xx passa por `providerHttpError` (nunca guarde o corpo cru);
   - `MAX_OUTPUT_TOKENS` no campo de limite do provedor;
   - transcrição normalizada (`normalizeTurnOrder` ou `mergeConsecutive`) e `splitToolTail` para não reordenar os turnos de ferramenta;
   - `tools` só quando `args.tools` não está vazio, e tradução de chamadas e resultados para o formato do provedor (se for compatível com OpenAI, reutilize `toOpenAiMessages`, `toOpenAiTools`, `parseOpenAiChoice`);
   - `empty_response` quando não há texto nem chamada;
   - `normalizeUsage` para os tokens (e `cost`, se o provedor informar).
4. **Seletor.** Um `case` no `switch` de `callProvider` (`generate.ts`).
5. **Validação.** `validateAiCredentials` (`validate.ts`) faz uma geração mínima para quem não é OpenRouter; se o provedor tiver um endpoint de validação sem custo, trate-o como o OpenRouter.
6. **Modelo padrão.** Uma entrada em `AI_PROVIDER_DEFAULT_MODEL` (`defaults.ts`); o `Record<AiProvider, string>` obriga.
7. **Tela.** Em `ai-config.tsx`, um `SelectItem` e as entradas de `PROVIDER_LABEL` e `KEY_PLACEHOLDER` (ambos `Record<AiProvider, string>`, então o TypeScript avisa).
8. **Embeddings.** Se o provedor também servir embeddings, é outra mudança: `EmbeddingsProvider`, `EMBEDDINGS_PROVIDER_CONFIG` e o CHECK `ai_configs_embeddings_provider_check`, mantendo 1536 dimensões ou migrando as colunas `vector`.
9. **Testes.** Grave uma resposta real do provedor como fixture (o guia, seção 8.4, avisa que as fixtures de OpenAI e Anthropic diretas foram montadas da documentação).

O TypeScript cobre os itens 4, 6 e 7 pelos `Record<AiProvider, ...>` e pelo `switch`; não cobre o item 2 (banco) nem o 3.

---

## 11. Referências

### No repositório

- Guia de reprodução: [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md)
- Regras do domínio: [`../../context/ia-agentes.md`](../../context/ia-agentes.md)
- Decisões: [SPEC 089](../../spec-089-agentes-de-ia-openrouter-rag-ferramentas.md)
- Código: `src/lib/ai/compose.ts`, `generate.ts`, `auto-reply.ts`, `agent-loop.ts`, `knowledge.ts`, `usage.ts`

### Externas

- OpenAI Chat Completions: https://platform.openai.com/docs/api-reference/chat/create
- Anthropic Messages: https://docs.anthropic.com/en/api/messages
- OpenRouter: https://openrouter.ai/docs
- Supabase RLS: https://supabase.com/docs/guides/auth/row-level-security
- pgvector no Supabase: https://supabase.com/docs/guides/database/extensions/pgvector

---

## 12. Desvios para seus projetos

### Ao portar para licitações públicas

1. **Base de conhecimento.** Editais, jurisprudência e normas (Lei 14.133/2021, regulamentos do órgão) entram como documentos: arquivo (PDF, DOCX), página por URL ou pares de pergunta e resposta. A recuperação híbrida já existe (`searchKnowledge`); para documentos longos, revise o tamanho da fatia (1200 caracteres) e o limiar de distância (0,55), que foram medidos numa base sintética de atendimento. O dicionário `portuguese` do `fts_pt` serve.
2. **Modelo.** O campo de modelo é texto livre e o OpenRouter dá acesso a muitos modelos com uma chave só. Não há treino de modelo na feature (a aba Ajuste usa exemplos aprovados no prompt); a exportação JSONL (`GET /api/ai/examples/export`) serve a quem quiser treinar por fora.
3. **Revisão humana.** Para resposta de risco jurídico, prefira o modo **rascunho** (o humano envia) ao automático. Se usar o automático, o handoff (`[[HANDOFF]]` ou `handoff_to_human`) passa a conversa a um revisor; o destino é `handoffAgentId` (um membro) ou a fila.
4. **Ferramentas do seu domínio.** O catálogo nativo é específico do CRM (contato, etiquetas, negócios). Escreva as suas no mesmo contrato `AgentTool` (`tools/types.ts`): sem id de alvo no esquema, contexto de `buildToolContext`, listas permitidas, auditoria antes de escrever. Consultas a sistemas externos (portal de compras, por exemplo) cabem como ferramenta HTTP da conta, com a guarda de SSRF.
5. **Cobrança por uso.** `ai_usage_log` tem tokens e, no OpenRouter, `cost_usd` por resposta. Lembre que playground e teste de ferramentas não são gravados ali.
6. **Prompt por conta.** `ai_configs.system_prompt`, editado na aba Setup, com histórico e restauração (`ai_prompt_versions`).

---

## 13. Resumo da arquitetura

| Aspecto                  | Solução                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **Integração**           | Chave do cliente, AES-256-GCM, colunas cifradas fora do alcance de `authenticated` (111)                                        |
| **Provedores**           | 3 adaptadores (OpenAI, Anthropic, OpenRouter) em `fetch`, `switch` em `callProvider`; novo provedor exige migração de CHECK     |
| **Turno**                | `composeAgentTurn` único para os quatro modos; `generateReply` com ou sem laço de ferramentas                                   |
| **Erros**                | `AiError` com `code` e `status`; a tela traduz pelo `code` só em parte dos componentes (os demais mostram a mensagem em inglês) |
| **Playground**           | Transcrição local; `POST /api/ai/playground` mostra fontes, traço de ferramentas e avisos; não grava uso                        |
| **Resposta automática**  | Função chamada pela ingestão (sem rota), portões, vaga atômica, handoff, guarda de links                                        |
| **Base de conhecimento** | Ingestão em segundo plano, recuperação híbrida com limiar, melhor esforço                                                       |
| **Ferramentas**          | Desligadas por padrão, presas à conversa, escritas só reais na resposta automática, auditadas                                   |
| **Uso**                  | `ai_usage_log` (só `auto_reply` e `draft`), painel com custo quando o provedor informa                                          |
| **i18n**                 | `next-intl` na tela; mensagens de `/api/**` em inglês, com `code` nos erros de domínio                                          |

---

**Última atualização:** 2026-11-30 (reescrito a partir do código; versão anterior de setembro de 2026 descrevia só OpenAI e Anthropic, sem ferramentas nem recuperação híbrida)
**Autor:** ZAP CRM BR
**Contexto:** referência de arquitetura dos componentes de IA, para reutilização em projetos com agentes de IA. Detalhe de implementação no [guia de reprodução](./agentes-ia-guia-de-reproducao.md).
