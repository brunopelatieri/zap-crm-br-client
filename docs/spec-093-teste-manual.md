# SPEC 093: roteiro de teste manual

Roteiro da [SPEC 093](./spec-093-evolucao-assistente-ui-rag-finetune.md) (evolução do Assistente da plataforma). Esta versão cobre a **F1**: migração 128, stream e telemetria. As fases seguintes acrescentam as seções delas.

Nada aqui muda o que o cliente vê: o widget atual não pede stream, e toda chave de recurso nasce desligada.

## 1. Ordem para publicar

**Situação no `vn` em 2026-12-24:** passos 1 a 3 feitos (`verify-128` com 0 falhas, advisor sem novidade). Falta do passo 4 em diante.

1. **Aplicar a migração 128 no `vn`, antes do código.** O código novo lê a coluna `features` da configuração. Sem ela a leitura falha, e o Assistente some para todo mundo (404) até a migração entrar.
2. Rodar `scripts/verify-128-platform-assistant-evolution.sql` no SQL Editor. Ele termina de propósito com o erro `SPEC093_128_TESTE_REVERTIDO`, que traz o relatório e desfaz tudo. Esperado: 0 falhas.
3. Rodar `get_advisors` (security). As tabelas novas `platform_assistant_feedback` e `platform_assistant_reviews` aparecem como "RLS ligada sem policy". É o esperado, igual às outras tabelas do Assistente.
4. Publicar o código. Na stack do Portainer, as sete variáveis `PLATFORM_ASSISTANT_FEATURE_*` estão em `on` (§2): o stream já liga ao subir o container, e as outras seis ainda não têm código.
5. Mandar uma pergunta pelo widget e conferir que a resposta chega como antes.

Não reaplicar a 115 nem a 117 depois da 128: elas recriariam a versão antiga da RPC de gravação.

## 2. Ligar e desligar as chaves de recurso

No console, em `/admin/assistant`, aba **Configuração**, bloco **Recursos**: há um interruptor por chave. Cada um grava no clique, sem **Salvar**.

**Com a variável na stack, o interruptor fica travado.** `PLATFORM_ASSISTANT_FEATURE_<CHAVE>=on` (ou `off`) fixa a chave, qualquer que seja o console; a tela mostra "Fixado na stack" e o nome da variável. A stack de produção sobe com as sete em `on`, então os sete interruptores aparecem ligados e travados, e só **Resposta em stream** tem efeito: pule o clique e vá direto à conferência no fim desta seção. As outras seis passam a valer sozinhas, para todas as contas, no deploy da fase de cada uma; confira a stack antes de publicar a F2, a F3 e a F5. Para desligar nesse caso, troque a variável para `off` (ou comente a linha, para o console voltar a mandar) e use **Update the stack**.

| Interruptor                  | Chave            | Tem efeito hoje |
| ---------------------------- | ---------------- | --------------- |
| Resposta em stream           | `streaming`      | sim             |
| Painel novo do assistente    | `ui_v2`          | não, F2         |
| Resposta formatada           | `markdown`       | não, F2         |
| Citações numeradas           | `citations`      | não, F2         |
| Voto nas respostas           | `feedback`       | não, F3         |
| Contexto da tela             | `screen_context` | não, F5         |
| Botões de ação               | `actions`        | não, F5         |

Para este roteiro, sem a variável na stack, ligue só **Resposta em stream**, recarregue a página e confira que a posição se manteve. As outras seis mostram a marca "Sem efeito ainda". Se alguma ficar ligada, ela passa a valer sozinha quando a fase for publicada.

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

O veredito olha só a chegada dos pedaços. Uma resposta de uma linha só sai num pedaço único de texto e pode dar "de uma vez" sem que nada esteja segurando: repita com uma pergunta que peça passos.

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
