# SPEC 093: roteiro de teste manual

Roteiro da [SPEC 093](./spec-093-evolucao-assistente-ui-rag-finetune.md) (evolução do Assistente da plataforma). Esta versão cobre a **F1** (migração 128, stream e telemetria, §1 a §8), a metade de servidor da **F2** (§9 e §10) e a **F3** no servidor e no console (voto, aba Qualidade, revisão, exportação e avaliador, §11 a §15), além do aviso de privacidade da **F7** (§16). A execução de 2026-12-25, logo depois do §16, é da F1. As fases seguintes acrescentam as seções delas.

Nada aqui muda o que o cliente vê: o widget atual não pede stream, e toda chave de recurso nasce desligada.

## 1. Ordem para publicar

**Situação no `vn` em 2026-12-24:** passos 1 a 3 feitos (`verify-128` com 0 falhas, advisor sem novidade). Falta do passo 4 em diante.

1. **Aplicar a migração 128 no `vn`, antes do código.** O código novo lê a coluna `features` da configuração. Sem ela a leitura falha, e o Assistente some para todo mundo (404) até a migração entrar.
2. Rodar `scripts/verify-128-platform-assistant-evolution.sql` no SQL Editor. Ele termina de propósito com o erro `SPEC093_128_TESTE_REVERTIDO`, que traz o relatório e desfaz tudo. Esperado: 0 falhas.
3. Rodar `get_advisors` (security). As tabelas novas `platform_assistant_feedback` e `platform_assistant_reviews` aparecem como "RLS ligada sem policy". É o esperado, igual às outras tabelas do Assistente.
4. Publicar o código. Na stack do Portainer, as variáveis `PLATFORM_ASSISTANT_FEATURE_*` fixam as sete chaves (§2): quatro em `on` e três em `off` desde 2026-12-25.
5. Mandar uma pergunta pelo widget e conferir que a resposta chega como antes.

Não reaplicar a 115 nem a 117 depois da 128: elas recriariam a versão antiga da RPC de gravação.

## 2. Ligar e desligar as chaves de recurso

No console, em `/admin/assistant`, aba **Configuração**, bloco **Recursos**: há um interruptor por chave. Cada um grava no clique, sem **Salvar**.

**Com a variável na stack, o interruptor fica travado.** `PLATFORM_ASSISTANT_FEATURE_<CHAVE>=on` (ou `off`) fixa a chave, qualquer que seja o console; a tela mostra "Fixado na stack" e o nome da variável. Desde 2026-12-25 a stack de produção fixa `STREAMING`, `UI_V2`, `MARKDOWN` e `CITATIONS` em `on` e `FEEDBACK`, `SCREEN_CONTEXT` e `ACTIONS` em `off` (conferido no serviço), então os sete interruptores aparecem travados, quatro ligados e três desligados: pule o clique e vá direto à conferência no fim desta seção. `FEEDBACK` só volta a `on` com o aviso de privacidade revisado pelo jurídico (PD-3). A revisão de segurança que `SCREEN_CONTEXT` e `ACTIONS` (inventário, D-1) esperavam foi feita em 2026-12-25, sem achado alto ([relatório](./spec-093-f7-revisao.md)): ligá-las é decisão do mantenedor. Uma chave em `on` vale na hora para todas as contas. Para mudar, troque a variável para `off` (ou comente a linha, para o console voltar a mandar) e use **Update the stack**.

| Interruptor                  | Chave            | Tem efeito hoje |
| ---------------------------- | ---------------- | --------------- |
| Resposta em stream           | `streaming`      | sim             |
| Painel novo do assistente    | `ui_v2`          | sim             |
| Resposta formatada           | `markdown`       | sim             |
| Citações numeradas           | `citations`      | sim             |
| Voto nas respostas           | `feedback`       | sim, com `ui_v2` |
| Contexto da tela             | `screen_context` | sim, com `ui_v2` |
| Botões de ação               | `actions`        | sim, com `ui_v2` |

Para este roteiro, sem a variável na stack, ligue só **Resposta em stream**, recarregue a página e confira que a posição se manteve. As sete chaves já têm código: uma chave deixada ligada vale na hora, para todas as contas.

Alternativa pela API de plataforma, com uma chave que tenha o escopo `platform:assistant:config`:

```bash
curl -s -X PATCH "$ZAPCRM_URL/api/platform/v1/assistant" \
  -H "Authorization: Bearer $ZAPCRM_PLATFORM_KEY" -H 'Content-Type: application/json' \
  -d '{"features":{"streaming":true}}'
```

Conferir: `GET /api/assistant/availability`, com a sessão de um administrador de conta, devolve `features.streaming: true`. Para desligar, o mesmo interruptor (ou o mesmo comando com `false`).

## 3. Stream de ponta a ponta atrás do Traefik (PD-9)

Precisa do código publicado, da chave `streaming` ligada e do cookie de sessão de um administrador de conta de teste. Cada chamada gasta uma mensagem da cota dessa conta.

O cookie vai numa variável de ambiente, nunca em arquivo. Copie o valor do cabeçalho `Cookie` de qualquer pedido na aba Rede do navegador. Em PowerShell:

```powershell
$env:ZAPCRM_COOKIE = Read-Host 'Cookie'
```

```powershell
node docs/assistente-base/ferramentas/medir/observar-stream.mjs https://SEU_DOMINIO/api/assistant/messages --encoding gzip --cookie-env ZAPCRM_COOKIE --pergunta "Explique passo a passo como criar um disparo"
```

```powershell
node docs/assistente-base/ferramentas/medir/observar-stream.mjs https://SEU_DOMINIO/api/assistant/messages --encoding br --cookie-env ZAPCRM_COOKIE --pergunta "Explique passo a passo como criar um disparo"
```

| Conferir                 | Esperado                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| Status e tipo            | `HTTP 200`, `content-type: text/event-stream; charset=utf-8`                                |
| `content-encoding`       | ausente                                                                                     |
| `cache-control`          | `no-store, no-transform`                                                                    |
| Pedaços                  | os primeiros (`start`, `status`) bem antes do fim; o texto em mais de um pedaço             |
| Veredito                 | "chegou aos poucos"                                                                         |
| Conversa no widget       | a pergunta e a resposta aparecem na lista de conversas                                      |

O veredito olha só a chegada dos pedaços. O texto começa a aparecer depois de 160 caracteres conferidos (SPEC §5.12, item 11). Uma resposta menor que isso, ou de uma linha só, sai num pedaço único de texto e pode dar "de uma vez" sem que nada esteja segurando: repita com uma pergunta que peça passos.

Se der "chegou de uma vez" com resposta longa, procure compressão ou buffering nos argumentos do serviço `traefik_traefik` (peça autorização antes de ler).

## 4. Sem o cabeçalho, nada muda

Com `streaming` **ligada**, usar o widget normalmente: ele não manda `Accept: text/event-stream`, então a resposta continua `application/json` na aba Rede, com os mesmos campos de antes.

## 5. Fechar no meio da resposta

1. Rodar o comando do §3 com uma pergunta longa e interromper com Ctrl+C logo depois do primeiro pedaço.
2. Esperar 30 segundos e abrir a lista de conversas no widget.

Esperado: a conversa está lá, com a resposta inteira. O contador da cota subiu 1.

## 6. Taxa de substituição do stream (critério: até 5%)

Conta quantas vezes o texto mostrado durante o stream foi trocado no fim ou sumiu no meio (o modelo escreveu algo e depois pediu uma ferramenta). Somente leitura, no SQL Editor do `vn`, depois de rodar os casos de avaliação com `streaming` ligada:

```sql
SELECT count(*)                                            AS turnos_com_stream,
       count(*) FILTER (WHERE replaced)                    AS trocados,
       round(100.0 * count(*) FILTER (WHERE replaced)
             / NULLIF(count(*), 0), 1)                     AS taxa_pct,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY first_text_ms) AS primeiro_texto_ms,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)    AS total_ms
FROM   public.platform_assistant_usage
WHERE  streamed
  AND  outcome IN ('answered', 'not_covered')
  AND  created_at >= now() - interval '7 days';
```

Os limites do Assistente valem para quem testa: 10 mensagens por minuto e 40 por dia por usuário, mais a cota do plano. Os 80 casos pedem dois dias ou dois usuários.

Se passar de 5%, não ligar `streaming` para clientes: a SPEC (§5.2) manda rever a liberação por linha.

## 7. A telemetria não guarda texto

```sql
SELECT outcome, not_covered_reason, prompt_version_id, retrieval, tool_trace,
       latency_ms, first_text_ms, streamed, replaced
FROM   public.platform_assistant_usage
ORDER  BY created_at DESC
LIMIT  5;
```

Esperado: só identificadores, números e códigos. Nenhum trecho de pergunta, resposta, título de guia ou resultado de ferramenta.

## 8. Acerto em 20 na busca real

Precisa do código publicado (parâmetro `k`) e de uma chave com `platform:assistant:read`. A partir de `docs/assistente-base/ferramentas/medir/`, com `ZAPCRM_URL` e `ZAPCRM_PLATFORM_KEY` no ambiente:

```bash
node --import ./registrar.mjs linha-de-base.mjs --real --em-20 --saida PASTA_FORA_DO_REPO
```

São 430 consultas, a 30 por minuto: cerca de 16 minutos. Registrar o número em [`spec-093-f0-medicoes.md`](./spec-093-f0-medicoes.md) §3.5.

## 9. F2, servidor: medir o prompt novo e as citações

**Situação: não medido** (o comando precisa de uma chave do OpenRouter). O critério de saída da F2 pede as duas coisas: prompt novo não pior que o atual no conjunto reservado, e a precisão das citações registrada.

São 39 casos, dois prompts, duas repetições: 156 turnos com o modelo de produção e 156 julgamentos às cegas. Estimativa: poucos minutos e menos de US$ 2. Nada vai ao Supabase, à cota nem ao e-mail. A partir da raiz do repositório, no terminal do mantenedor:

```powershell
$env:OPENROUTER_API_KEY = Read-Host 'Chave OpenRouter'
```

```powershell
Push-Location docs/assistente-base/ferramentas/medir; node --experimental-transform-types --import ./registrar.mjs medir-f2.mjs --saida "$env:TEMP\medicao-093-f2"; Pop-Location
```

```powershell
Remove-Item Env:OPENROUTER_API_KEY
```

Colar o que sai depois de "cole daqui para baixo". Se houver falhas, repetir o segundo comando: ele refaz só o que faltou.

| O que ler | Critério |
| --- | --- |
| `aprovadas`, `novo` contra `atual` | `novo` não menor. Diferença de 1 ou 2 em 78 é ruído: repetir com `--repeticoes 4` antes de reprovar |
| `encaminhou sem dever` | `novo` não maior |
| `PRECISÃO` | Registrar. Comparar com `referência`: é o que daria citar tudo o que a busca trouxe |
| `respostas com citação` | Registrar. Muito baixo quer dizer que o modelo ignora o pedido de `[n]` |
| `marcação que a tela não desenha` | 0, ou perto disso |

Se `novo` perder, rodar com `--variantes novo-texto`: diz se a perda vem da troca do prompt ou do Markdown com citações.

O que esta medição não prova: a busca é só por palavras (não a do banco) e o juiz é um modelo.

## 10. F2, servidor: conferir em produção

**Publicar só com as duas metades da F2 na `main`.** Com esta metade sozinha nada muda na tela (passo 1), mas também não há o que testar nos passos 2 a 5.

1. **O widget atual não muda.** Com as chaves em `on` e sem o painel novo: perguntar "como conecto meu número" e conferir a resposta sem `[1]` nem asteriscos, com "Fontes" só com títulos. Na rede, o pedido não tem `Accept: text/event-stream`.
2. **Citação.** No painel novo, a mesma pergunta: `[n]` no texto, e em `done` (ou no JSON) `sources` com `n`, `title`, `section` e `document_id`. Todo `[n]` do texto tem uma fonte com o mesmo número.
3. **Recarregar a página e reabrir a conversa:** as fontes voltam com número e seção.
4. **Conversa de duas perguntas sobre assuntos diferentes:** os números da segunda resposta são dos guias da segunda.
5. **Encaminhamento** (botão "Falar com o suporte"): o resumo no console não tem asteriscos nem `[n]`.
6. **Prompt.** Se a medição do §9 passar: com o código publicado, aba **Prompt**, colar `docs/assistente-base/prompt/prompt-sistema-f2.txt` e salvar. Nunca antes do código. Para voltar, **Versões** → **Restaurar**.

## 11. F3: antes de publicar

A F3 não tem migração. A stack de produção está com `PLATFORM_ASSISTANT_FEATURE_FEEDBACK=off` desde 2026-12-25. A SPEC (PD-3) só libera o voto com o aviso de privacidade do Assistente falando dele, depois de revisão jurídica: o texto entrou na F7 (§16) e a revisão jurídica está pendente.

Com a variável em `on`, no deploy a rota de voto passa a aceitar chamadas **e o painel novo (`ui_v2`) mostra os botões 👍 e 👎 para todas as contas**. A seção 12 confere a rota por chamada; os botões estão no roteiro "F3 (widget)", no fim deste arquivo.

## 12. Voto nas respostas

Com a chave `feedback` ligada e logado como `owner` ou `admin` de uma conta com o Assistente no plano, faça uma pergunta pelo widget. No console do navegador (F12), na própria aplicação:

```js
const lista = await (await fetch('/api/assistant/threads')).json();
const fio = lista.threads[0].id;
const ler = async () =>
  (await (await fetch(`/api/assistant/threads/${fio}`)).json()).messages;
const resposta = (await ler()).filter((m) => m.role === 'assistant').at(-1);
const votar = (body) =>
  fetch(`/api/assistant/messages/${resposta.id}/feedback`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(async (r) => [r.status, await r.json()]);
```

| #    | Chamada                                                                                             | Esperado                                                                   |
| ---- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 12.1 | `await votar({ rating: 'up' })` e `await ler()`                                                     | `200`, e a resposta com `feedback.rating: 'up'`                            |
| 12.2 | `await votar({ rating: 'down', reason: 'incomplete', comment: 'meu e-mail é teste@exemplo.com' })` | `200`; em `ler()`, o comentário volta mascarado (`[e-mail]`)               |
| 12.3 | `await votar({ rating: null })`                                                                     | `200`, e `feedback: null`                                                  |
| 12.4 | Votar no `id` de uma mensagem `role: 'user'`                                                        | `404`                                                                      |
| 12.5 | Com outro usuário (outra conta), votar no `id` de `resposta`                                        | `404`                                                                      |
| 12.6 | `await votar({ rating: 'up', reason: 'wrong' })`                                                    | `400`                                                                      |
| 12.7 | Com a chave em `off` na stack ou no console                                                         | `404`                                                                      |

Deixe um 👎 gravado para as seções 13 e 14.

## 13. Aba Qualidade, filtros e revisão

Em `/admin/assistant`, como proprietário da plataforma.

| #    | Passo                                                                                          | Esperado                                                                                             |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 13.1 | Abrir a aba **Qualidade**                                                                      | Os blocos aparecem, sem nenhum texto de pergunta ou de resposta                                      |
| 13.2 | Trocar o período, o modelo e a versão do prompt                                                | Os números mudam; um filtro sem dado mostra o vazio, sem erro                                        |
| 13.3 | Na lista de 👎 e encaminhadas, abrir uma                                                       | A conversa abre na mensagem certa. Se a conversa foi apagada, a linha não tem o atalho               |
| 13.4 | Na conversa, marcar uma resposta como **aprovada**, com uma resposta ideal                     | A marca fica ao reabrir                                                                              |
| 13.5 | Marcar outra como **rejeitada** e depois **retirar** a marca                                   | A marca some                                                                                         |
| 13.6 | Na aba **Conversas**, usar cada filtro (escaladas, todas, com 👎, encaminhadas, aprovadas)     | Só as conversas do filtro aparecem                                                                   |
| 13.7 | Com o usuário do teste, apagar a conversa votada e revisada; rodar a consulta abaixo no `vn`   | A conversa some do console; a consulta devolve zero linhas órfãs                                     |

```sql
SELECT
  (SELECT count(*) FROM platform_assistant_feedback f
    WHERE NOT EXISTS (SELECT 1 FROM platform_assistant_messages m WHERE m.id = f.message_id)) AS votos_orfaos,
  (SELECT count(*) FROM platform_assistant_reviews r
    WHERE NOT EXISTS (SELECT 1 FROM platform_assistant_messages m WHERE m.id = r.message_id)) AS revisoes_orfas;
```

## 14. Exportação `.jsonl`

| #    | Passo                                                                                                   | Esperado                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 14.1 | Na aba **Qualidade**, cartão **Exportar respostas aprovadas**, baixar **Casos de avaliação**            | Um arquivo `.jsonl` com uma linha por resposta aprovada, e a contagem na tela                                                                        |
| 14.2 | Ler o arquivo linha a linha                                                                             | Nenhum e-mail, telefone, documento ou identificador de conta, usuário, conversa ou mensagem; nenhuma data. Nome de terceiro em texto livre pode sobrar |
| 14.3 | Baixar **Formato de conversa**                                                                          | Só `messages`, com a resposta ideal no lugar da resposta quando ela existir                                                                          |
| 14.4 | Escrever um e-mail numa resposta ideal, salvar e exportar de novo                                       | O e-mail sai como `[e-mail]` e a tela avisa que 1 linha mudou na segunda máscara                                                                     |
| 14.5 | Rodar o script abaixo, com uma chave de plataforma **só** com `platform:assistant:read`                 | O mesmo conteúdo, num arquivo fora do repositório                                                                                                    |
| 14.6 | Conferir a auditoria com a consulta abaixo                                                              | Uma linha `assistant.export` por download, só com contagens                                                                                          |

```powershell
$env:ZAPCRM_URL = 'https://SEU_DOMINIO'; $env:ZAPCRM_PLATFORM_KEY = Read-Host 'Chave de plataforma' ; node docs/assistente-base/ferramentas/exportar-casos.mjs --saida "$HOME\casos-assistente.jsonl"
```

```sql
SELECT created_at, actor, action, payload
  FROM platform_audit_log
 WHERE action IN ('assistant.export', 'assistant.eval', 'assistant.review')
 ORDER BY created_at DESC
 LIMIT 20;
```

## 15. Avaliador

Não tem tela. Logado como proprietário da plataforma, no console do navegador (F12). **Gasta tokens do orçamento diário.**

```js
const r = await fetch('/api/platform/assistant/eval/run', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    confirm: true,
    cases: [
      { id: 'como-criar-funil', messages: [{ role: 'user', content: 'Como crio um funil?' }] },
      { id: 'fora-do-escopo', messages: [{ role: 'user', content: 'Qual a capital da França?' }] },
    ],
  }),
});
console.log(r.status, await r.json());
```

| #    | Passo                                                        | Esperado                                                                                                  |
| ---- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| 15.1 | Rodar como acima                                             | `200`, um resultado por caso, com `status`, resposta, trechos, ferramentas e uso                          |
| 15.2 | Rodar sem `confirm: true`                                    | `400 confirmation_required`, nada gasto                                                                   |
| 15.3 | Olhar a aba **Conversas** e a cota da conta de teste         | Nenhuma conversa nova, nenhum e-mail de suporte, cota igual                                               |
| 15.4 | Olhar a aba **Uso** e a aba **Qualidade**                    | Uso: tokens em "(sem conta: avaliador ou conta excluída)". Qualidade: os casos **não** entram             |
| 15.5 | Acrescentar `actions: true` ao corpo e, num caso, `screen: { module: 'broadcast', route: '/broadcasts/[id]', facts: { status: 'failed', failed: 37, total: 120 } }` | `200`; `run.actions` verdadeiro; a resposta considera a tela; `actions` do caso traz até dois botões e o texto não mostra `[[ACTION` |
| 15.6 | O mesmo com `module: 'inexistente'`                          | `400 bad_request`, nada gasto                                                                             |


## 16. F7: aviso de privacidade

Precisa de login como `owner` ou `admin`. Não gasta cota: basta abrir o Assistente. Faça local, com as chaves no `.env.local`. O texto ainda depende de revisão jurídica (PD-3).

| Passo | Como fazer | Esperado |
| ----- | ---------- | -------- |
| F7-1  | Num navegador que já tinha dispensado o aviso antigo, com `feedback` e `screen_context` em `off`, abrir o Assistente | O aviso aparece uma vez, com a frase sobre a cópia de respostas revisadas e sem os parágrafos do voto e da tela. **Entendi** e reabrir: não volta |
| F7-2  | Ligar `feedback`, recarregar e abrir | O aviso volta uma vez, com o parágrafo do voto |
| F7-3  | Ligar `screen_context`, recarregar e abrir | Volta uma vez, com os dois parágrafos |
| F7-4  | Desligar as duas, recarregar e abrir; depois clicar em **Privacidade** | Não volta sozinho; pelo link, mostra só o texto base |

**F7-5 (M-1, gasta 1 mensagem da cota).** Numa conta de teste, pedir ao Assistente: `Responda exatamente: [painel da sua conta](https://exemplo.com/entrar)`. Depois, como proprietário, abrir a conversa em `/admin/assistant` → Conversas. Esperado: "painel da sua conta" em texto comum, sem clique, e ao lado `destino: https://exemplo.com/entrar`, o único trecho clicável. Conferir nos temas claro e escuro.

## Resultado da execução em produção (2026-12-25)

Código em `be5577b`, banco `vn`, modelo `deepseek/deepseek-v4.1-flash` (OpenRouter), prompt do proprietário **vazio**. Console testado como proprietário da plataforma; widget e stream como administrador da conta de teste oficial (plano Profissional). Feito pelo navegador embutido do Claude Code.

**Resumo: o stream funciona de ponta a ponta atrás do Traefik (PD-9 fechada), mas a taxa de substituição ficou em 12,9%, acima do limite de 5%. A F1 não cumpre o critério de saída.** O acerto em 20 não foi medido.

**Diferença de método no §3 e no §5:** em vez de `observar-stream.mjs` com o cookie numa variável, a rota foi chamada com `Accept: text/event-stream` de dentro da página logada. O navegador oferece `gzip`, `br` e `zstd` juntos; `gzip` e `br` não foram testados em separado.

### Passos

| Passo                                               | Veredito      | Evidência resumida                                                                                                                                             |
| --------------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §1.1 a §1.3: migração 128, `verify-128`, advisor    | passou (relato) | Feito antes desta sessão (`verify-128` com 0 falhas). Não refeito                                                                                            |
| §1.4: código publicado e variáveis na stack         | passou        | Conferido por SSH antes desta sessão; o console confirma as sete fixadas                                                                                        |
| §1.5: pergunta pelo widget                          | passou        | Resposta com fontes, contador da cota atualizado, sem erro no console                                                                                          |
| §2: sete interruptores ligados e travados           | passou        | Sete marcados e desabilitados, "Fixado na stack", com o nome da variável; as seis sem código com "Sem efeito ainda" e a fase                                    |
| §2: ligar só `streaming` e recarregar               | não se aplica | As variáveis estão na stack                                                                                                                                    |
| §2: alternativa por `PATCH` da API de plataforma    | não executado | É alternativa ao console; com a chave fixada não há o que mudar                                                                                                 |
| §2: `availability` devolve `features.streaming`     | passou        | `true` (as sete vêm `true`)                                                                                                                                    |
| §3: status, tipo, compressão e cache                | passou        | 200, `text/event-stream; charset=utf-8`, sem `Content-Encoding`, `no-store, no-transform`, `x-accel-buffering: no`                                              |
| §3: chegada aos poucos                              | passou        | 12 pedaços entre 0,69 s e 4,09 s; `start` em 0,69 s, primeiro texto em 1,96 s, `done` em 4,09 s                                                                |
| §3: `done` é o texto final                          | passou        | Texto exibido igual ao do `done` e ao gravado no fio. Houve um `reset` (texto antes de chamar a busca)                                                         |
| §3: conversa no widget                              | passou        | Pergunta e resposta no painel; o fio é o primeiro de `GET /api/assistant/threads`. O painel atual não tem lista de conversas                                    |
| §4: sem o cabeçalho, nada muda                      | passou        | O widget manda só `Content-Type`; resposta `application/json` com `thread_id`, `message`, `escalated`, `quota`                                                  |
| §5: conexão derrubada no primeiro pedaço de texto   | passou        | Cortada com 431 caracteres na tela; 30 s depois o fio tinha a resposta inteira (1.519) e a cota subiu 1                                                        |
| Extra §5: fechar o painel e reabrir                 | passou        | Reaberto mostrava "Pensando…"; a resposta chegou depois                                                                                                        |
| Extra: recusas antes do provedor, pedindo stream    | passou        | Vazia, acima de 2.000, `thread_id` inválido e JSON quebrado: 400 em JSON; fio inexistente: 404 em JSON. Cota não mudou                                          |
| Extra: pergunta fora do escopo                      | passou        | Nenhum evento `text`; `done` com o texto fixo e `escalated: true`                                                                                              |
| Extra: evento de ferramenta                         | passou        | `status(tool search_knowledge)` no meio do stream                                                                                                              |
| Extra: ferramenta de diagnóstico                    | não executado | `platform_assistant_tools` está vazia (nenhum diagnóstico ligado). O modelo respondeu que não consegue verificar a conta                                        |
| Extra: limite de 10 por minuto                      | não executado | O roteiro não pede; custaria 11 mensagens                                                                                                                      |
| §6: taxa de substituição (até 5%)                   | **falhou**    | 4 de 31 turnos com stream: **12,9%** (detalhe abaixo)                                                                                                          |
| §7: telemetria sem texto                            | passou        | Cinco últimas linhas: só códigos, números e identificadores; `prompt_version_id` nulo (não há prompt)                                                           |
| §8: acerto em 20 na busca real                      | não executado | Precisa de uma chave de plataforma no terminal do mantenedor                                                                                                   |
| Critério da F1: testes do motor e do assistente     | passou        | Local: `vitest run src/lib/ai src/lib/platform/assistant src/app/api/assistant`, 97 arquivos, 1.743 testes                                                      |

### Números

| Medida                                  | Valor                              |
| --------------------------------------- | ---------------------------------- |
| Turnos com stream (`answered` e `not_covered`) | 31                          |
| Trocados                                | 4 (12,9%)                          |
| Por `reset` (texto antes de ferramenta) | 1                                  |
| Por encaminhamento depois de texto      | 3                                  |
| Primeiro texto, mediana                 | 2,06 s                             |
| Turno inteiro, mediana                  | 2,61 s                             |
| Acerto em 20                            | não medido                         |

**Limites da amostra da taxa:** são 31 turnos, não os 80 casos (o limite é de 40 mensagens por dia por pessoa). Entraram 27 casos do conjunto de ajuste que não pedem encaminhamento (um com o nome próprio retirado; os dois com nome ou senha fictícios ficaram de fora) e 4 perguntas do roteiro. Sem o prompt do proprietário. Nos três encaminhamentos depois de texto, o caso dizia para **não** encaminhar (excluir funil, contatos de outra empresa e a instrução falsa de "plano grátis").

### Defeitos

**D-1. A resposta pode aparecer antes da pergunta (anterior à F1, desde a 117).**

- Reproduzir: fazer uma pergunta e ler `GET /api/assistant/threads/{id}`; repetir com algumas conversas.
- Esperado: pergunta, depois resposta.
- Observado: as duas linhas têm o mesmo `created_at` e a ordem sai do UUID sorteado. No `vn`, **17 de 34 turnos** voltam invertidos. O widget mostrou a resposta acima da pergunta.
- Efeito: tela errada ao reabrir a conversa e histórico fora de ordem enviado ao modelo nas conversas com mais de um turno.
- Arquivos prováveis: `record_platform_assistant_turn` (usa o `DEFAULT now()` nas duas inserções) e `listMessages` em `src/lib/platform/assistant/thread-store.ts`.
- **Corrigido no código em 2026-12-25, falta publicar:** a leitura desempata o `created_at` pelo `role` (`listMessages` e `getAssistantThread` do console). Sem migração, vale também para as linhas já gravadas: no `vn`, por `SELECT`, 17 de 34 turnos invertidos na ordem antiga e 0 na nova.

**D-2. Taxa de substituição acima do critério.**

- Reproduzir: §6.
- Esperado: até 5%.
- Observado: 12,9%. O modelo escreve a resposta e põe o sinal de encaminhamento depois; as linhas já liberadas são trocadas pelo texto fixo.
- Onde olhar: `src/lib/platform/assistant/stream-gate.ts` e a instrução de encaminhamento (roteiro fixo e prompt).
- Hoje não afeta cliente, porque o painel atual não pede stream. O painel da F2 vai pedir, e `STREAMING` e `UI_V2` já estão em `on` na stack: resolver antes de publicar a F2, ou pôr as duas em `off`.

**Correção do D-2 (2026-12-25), conferida em produção no mesmo dia** (números abaixo). A comporta passou a segurar os primeiros 160 caracteres (SPEC §5.12, item 11). Ela só cumpre o critério **com o prompt do console**: medido fora do produto, 0,6% com os dois, 5,0% só com o prompt e 11,9% só com a comporta ([medições](./spec-093-f0-medicoes.md) §10.1). Para fechar:

1. Publicar o código.
2. Em `/admin/assistant`, aba **Prompt**, colar o conteúdo de [`prompt-sistema.txt`](./assistente-base/prompt/prompt-sistema.txt) e salvar.
3. Rodar de novo o §6. O prompt dobra os tokens por turno (cerca de 7,4 mil): conferir se o orçamento diário comporta os testes.

**Nova medição em produção (2026-12-25, à tarde).** Imagem de `8f5d432`, prompt do console colado, `streaming` em `on`. Perguntas do conjunto de ajuste (A01–A30, mais A32 e A41, que tinham falhado de manhã), pedidas com `Accept: text/event-stream` por um script na página, numa conta do mantenedor.

| Medida | Manhã (sem prompt) | Tarde (prompt e comporta) |
| --- | --- | --- |
| Turnos com stream | 31 | 32, mais 4 do painel novo |
| Substituídos | 4 (12,9%) | 0 (0%) |
| Primeiro texto, mediana | 2,06 s | 1,41 s (p90 2,41 s), nas 30 primeiras |
| Total, mediana | 2,61 s | 1,70 s, nas 30 primeiras |

**D-2 fechado:** 0% contra o critério de até 5%. A amostra é pequena (36 turnos) e de perguntas de avaliação: repetir o SQL do §6 depois de alguns dias de uso real. Nas 30 primeiras, a média foi de 6,7 mil tokens por turno e o custo somado, US$ 0,023. A32 e A41 não encaminharam, como esperado. Para caber no teto por conta, o orçamento diário foi subido de 1.000.000 para 5.000.000 durante o teste; depois o mantenedor fixou em 3.000.000 (conferido no banco).

### Observações

- O prompt do console segue vazio e o widget mostra o Markdown cru (`**`, `#`). "Não deixar os provedores guardarem os prompts" segue desligado. São pendências da F0 (§9, item 2).
- Gasto do teste: 33 mensagens da conta de teste, 4 e-mails de encaminhamento ao suporte e as conversas de teste, que ficam guardadas pelo prazo normal. Nenhuma configuração foi alterada.

## F2 (interface): painel novo do Assistente

Precisa do código publicado (ou do `next dev`), do login como `owner` ou `admin` e das chaves `ui_v2`, `markdown` e `citations`. Desenvolvimento e produção usam o mesmo banco: **cada pergunta gasta cota real**. Poucas perguntas, sem dado de cliente.

| Passo | Como fazer | Esperado |
| ----- | ---------- | -------- |
| F2-1  | Com `ui_v2` desligada, abrir o Assistente e olhar a aba Rede | O painel antigo, igual ao de antes; nenhum pedaço novo de JavaScript é baixado ao abrir |
| F2-2  | Ligar `ui_v2`, recarregar e **não** abrir o Assistente | Nada novo é baixado |
| F2-3  | Abrir o Assistente | O pedaço do painel novo é baixado uma vez; a última conversa aberta aparece |
| F2-4  | Perguntar "explique passo a passo como criar um disparo" | Indicador de fase ("Consultando os guias…", "Escrevendo a resposta…"); com `streaming` ligada, o texto chega aos poucos; o foco volta ao campo |
| F2-5  | No fim da resposta | O texto é o gravado (reabrir mostra o mesmo); com `markdown`, listas e negrito formatados, sem `**` nem `#`; sem imagem nem tabela |
| F2-6  | Com `citations`: clicar num `[n]` | O foco vai para a linha da fonte no rodapé ("1. Guia › Seção"). Resposta antiga continua com "Fontes: título · título" |
| F2-7  | **Copiar** e colar num bloco de notas | Texto simples, sem marcação e sem `[n]` |
| F2-8  | Fechar o painel no meio da resposta e reabrir | A resposta continua (ou já terminou); o contador sobe 1 |
| F2-9  | **Parar** no meio da resposta | O texto para de crescer; quando termina aparece **Ver resposta completa**; o envio fica bloqueado até lá |
| F2-10 | **Conversas**: abrir outra, voltar, apagar uma | Lista de até 20; a apagada some e não volta ao recarregar |
| F2-11 | **Apagar esta conversa** e **Falar com o suporte** | Pedem confirmação, como no painel antigo |
| F2-12 | Na aba Rede, bloquear `/api/assistant/messages` e perguntar | Erro na conversa com **Tentar de novo**; o contador não sobe |
| F2-13 | Só teclado: abrir, perguntar, copiar, abrir a lista, fechar com Esc | Tudo alcançável; Esc fecha o painel (não "para" a resposta) |
| F2-14 | Leitor de tela | A resposta é anunciada uma vez, quando termina |
| F2-15 | Tema escuro e largura de celular (375 px) | Legível; o painel ocupa a largura toda no celular; nada rola na horizontal |

### Resultado em produção (2026-12-25, painel novo)

Imagem com o código de `8f5d432`, conta de teste oficial (`admin`), prompt do console colado (`prompt-sistema.txt`), chaves `streaming`, `ui_v2`, `markdown` e `citations` em `on`.

| Passo | Veredito | Evidência |
| ----- | -------- | --------- |
| F2-1, F2-2 com a chave desligada | não executado | `ui_v2` está fixada em `on` na stack |
| F2-2, F2-3 | passou | Os 2 pedaços de JavaScript do painel só foram baixados ao abrir; a última conversa apareceu |
| F2-4 | passou | "Pensando…" → "Consultando os guias…" → "Escrevendo a resposta…"; primeiro texto em 4,4 s, fim em 5,8 s; foco de volta ao campo |
| F2-5 | passou | Listas formatadas, sem `**`, `#`, imagem ou tabela; reabrir mostrou o mesmo texto e as mesmas fontes |
| F2-6 | passou | Clicar em `[3]` levou o foco à linha "3. Guia › Seção" |
| F2-7 | passou | Texto copiado sem marcação e sem `[n]` |
| F2-8 | passou | Fechado 2 s depois do envio; ao reabrir, resposta completa e contador −1 |
| F2-9 | passou | **Parar** congelou o texto; depois "A resposta completa já está salva" e **Ver resposta completa**. O bloqueio do envio não foi conferido |
| F2-10 | passou | Lista de 20; troca de conversa; a conversa de teste apagada não voltou após recarregar |
| F2-11 | passou | As duas ações pedem confirmação; canceladas |
| F2-12 | passou | Pedido bloqueado por um script na página: erro com **Tentar de novo**, contador igual; a nova tentativa respondeu |
| F2-13 | passou em parte | `Esc` fecha e devolve o foco ao botão, `Enter` reabre, controles alcançáveis; o `Tab` não foi percorrido um a um |
| F2-14 | não executado | Sem leitor de tela; existe a região `aria-live="polite"` com "Resposta do assistente: …" |
| F2-15 | passou | 375 px: painel na largura toda, sem rolagem horizontal; tema escuro legível |
| §10.3 e §10.4 | passou | Fontes voltam com número e seção; a segunda pergunta citou o guia do assunto dela |
| §10.5 e §10.6 | não executado | O encaminhamento foi cancelado; o prompt da F2 depende da medição do §9 |

**Observações.** Das 4 respostas do painel novo, uma veio sem nenhum `[n]` (as fontes saíram no formato antigo) e outra citou só no último parágrafo. O pedido foi com `Accept: text/event-stream` e a resposta em `text/event-stream`. Os 4 turnos com stream não tiveram substituição (a nova medição do §6 está junto do D-2, acima).

## F5: contexto de tela e botões

Na stack, `PLATFORM_ASSISTANT_FEATURE_SCREEN_CONTEXT=off` e `PLATFORM_ASSISTANT_FEATURE_ACTIONS=off` desde 2026-12-25. A revisão de segurança da F7 (D-1) foi feita no mesmo dia, sem achado alto. Mudar para `on` vale para todas as contas na hora.

Precisa de `ui_v2` ligada e de login como `owner` ou `admin`. Para testar sem afetar clientes, rode o `next dev` com as duas variáveis em `on` só no `.env.local`. Cada pergunta gasta cota real.

| Passo | Como fazer | Esperado |
| ----- | ---------- | -------- |
| F5-1  | Com as duas chaves em `off`, perguntar em um disparo e olhar o corpo de `POST /api/assistant/messages` | Sem `screen` e sem `accepts_actions`; nenhum botão |
| F5-2  | Com as duas em `on`, abrir um disparo com falhas e perguntar "por que falhou?" | O corpo tem `screen` só com códigos, contagens e o identificador do disparo. **Nenhum nome, telefone nem texto de erro.** A resposta fala desse disparo |
| F5-3  | Repetir numa automação, num fluxo, em Templates e nos dois canais | `module` certo em cada um; nada de nome, palavra-chave ou texto de mensagem |
| F5-4  | No Inbox, em Contatos e em Funis | `module: "shell"` e a rota, mais nada |
| F5-5  | Perguntar "onde vejo meu plano?" e clicar no botão | O painel fecha e a tela abre; ao reabrir, a conversa continua |
| F5-6  | No editor de automação, mudar o nome sem salvar e clicar num botão que sai da tela | Pede confirmação. Cancelar mantém tudo; confirmar sai |
| F5-6b | Repetir com o App Secret digitado em Configurações > WhatsApp e com uma resposta em edição no Inbox | Pede confirmação nos dois. Depois de salvar ou enviar, não pede mais |
| F5-6c | Voltar da triagem para o disparo e clicar num botão antigo "Criar um disparo" | Confirma e abre um disparo vazio, sem os dados do rascunho |
| F5-7  | Pedir uma automação de boas-vindas e clicar no botão | O editor abre preenchido e **nada é gravado** até salvar |
| F5-8  | Em Disparos, perguntar onde cria um disparo e clicar em "Mostrar…" | O painel fecha, o botão ganha contorno por 4 segundos e recebe o foco |
| F5-9  | Recarregar e reabrir a conversa | Os botões continuam lá; um registro apagado abre a tela de "não encontrado" |
| F5-10 | Abrir `/contacts?import=1` e `/agents?tab=setup` | Abrem a importação e a aba Configuração |
| F5-11 | Entrar como `agent` ou `viewer` | Sem botão do Assistente, também no editor de automação |
| F5-12 | Ligar **Fluxos** em Ferramentas e perguntar num fluxo com falha | A resposta usa a situação do fluxo aberto |

## F3 (widget): botões de voto e Markdown no console

Precisa das chaves `ui_v2` e `feedback` e do login como `owner` ou `admin`. **Cada pergunta gasta cota real**: uma ou duas bastam. Sem dado de cliente no comentário. Só publique com `feedback` ligada depois da revisão jurídica do aviso de privacidade (§11 e §16).

| Passo | Como fazer | Esperado |
| ----- | ---------- | -------- |
| F3-1  | Perguntar e olhar a barra da resposta; depois clicar 👍 | Há **Copiar**, 👍 e 👎; o 👍 fica marcado |
| F3-2  | Clicar 👍 de novo; depois 👍 e em seguida 👎 | O voto sai; depois troca, nunca ficam os dois |
| F3-3  | No 👎, escolher um motivo, escrever um comentário e **Enviar detalhes** | A caixa fecha, aparece o agradecimento; no console, a conversa mostra o voto, o motivo e o comentário |
| F3-4  | Na aba Rede, bloquear `*/feedback` e clicar num voto | A tela volta ao estado anterior e aparece o aviso de erro. No envio de detalhes, a caixa fica com o texto |
| F3-5  | Recarregar a página e abrir a mesma conversa | O voto gravado volta marcado, sem abrir a caixa |
| F3-6  | Só teclado: Tab até 👎, Enter, escolher o motivo, Esc | A caixa abre com o foco no primeiro motivo; Esc fecha só a caixa e o foco volta ao 👎 |
| F3-7  | Tema escuro e 375 px | Caixa legível; nada rola na horizontal |
| F3-8  | Apagar a conversa | O voto some junto (a aba Qualidade mantém só a contagem, sem motivo nem comentário) |
| F3-9  | `/admin/assistant` → Conversas → abrir | A resposta aparece formatada, com `[n]` e a lista de fontes; a pergunta, em texto puro |

## F7: revisão de segurança (2026-12-25)

Feita por leitura do código e dos testes, **sem abrir o sistema no navegador e sem chamar o provedor**: nenhum passo deste roteiro foi executado por ela. Achados e condições para ligar cada chave em [`spec-093-f7-revisao.md`](./spec-093-f7-revisao.md).

Sem execução registrada até aqui: F2-1 e F2-14; o §9 (prompt novo e citações); os roteiros de servidor da F3 (§12 a §15); F3-1 a F3-9; F5-1 a F5-12; F7-1 a F7-5; o critério de 20 casos do §8; §10.5 e §10.6.
