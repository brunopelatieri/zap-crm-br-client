# SPEC 093, F7: revisão de segurança do Assistente

**Data:** 2026-12-25. **Base revisada:** `main` em `fca32b0`, com F1, F2, F3 e F5. A **F4 não está na `main`**: o ramo `claude/nifty-pascal-2d6f44` tem só scripts de medição em `docs/assistente-base/ferramentas/medir/`, sem mudança em `src/`. O que a F4 mudar depois não foi revisado aqui.

**Escopo:** o que as chaves `screen_context`, `actions` e `feedback` ligam, mais o isolamento por conta e papel, os diagnósticos, a injeção de prompt e a RLS das tabelas novas (SPEC 093 §6).

**Como foi feita:** leitura do código e dos testes, e um teste temporário que comparou a trava de links com o que o Markdown do widget torna clicável (196 variações, 156 com link clicável, nenhuma passou). **A RLS e os privilégios da migração 128 foram conferidos pelo texto do arquivo, não de novo no `vn`**: o registro ao vivo é o do [`status.md`](./context/status.md) (2026-12-24, `verify-128` com 0 falhas).

## Resultado

**Nenhum achado alto.** Do lado desta revisão, `screen_context` e `actions` podem ser ligadas. `feedback` continua dependendo da revisão jurídica do aviso (PD-3).

Ligar uma chave na stack de produção vale na hora, para todas as contas (SPEC 093 §5.12, itens 9 e 10). O roteiro manual de cada uma ainda não foi executado (fim deste documento).

## Achados, por gravidade

### Alto

Nenhum.

### Médio

**M-1. Na aba Conversas, um endereço digitado pelo cliente pode voltar como link com texto trocado.** A trava de links aceita o endereço que a própria pessoa escreveu. Se ela pedir ao assistente a resposta `[painel da sua conta](https://endereco-dela)`, o console (`thread-answer.tsx`, com o `AssistantMarkdown`) mostrava só o texto, clicável, no navegador do proprietário da plataforma. O cliente consegue forçar o encaminhamento ao suporte para que a conversa seja aberta. Não dependia de nenhuma das três chaves; depende de `markdown`, já ligada. **Corrigido em 2026-12-25** (vale em produção só depois do deploy).

- **O que mudou, só no console:** o texto do link deixa de ser clicável. Ao lado dele aparece `destino:` com o endereço, que é a única coisa clicável e é igual ao `href`: como o navegador o lê (domínio de letras parecidas em punycode), sem o usuário antes do `@`, sem o `title` do Markdown. Testes em `thread-answer.test.tsx`.
- **Por que não bastou pôr o destino ao lado do link:** a revisão da correção (subagente em Opus) mostrou três contornos com o texto ainda clicável: autolink dentro do texto do link (link dentro de link, com um `destino:` falso primeiro), muitas quebras de linha empurrando o destino para fora do diálogo, e caractere de direção fora do link trocando os destinos de lugar. Os três têm teste.
- **O que o `b2e2841` já cobria:** o texto gravado, recolhido abaixo da resposta, permite ler o endereço escrito no Markdown. Não cobria: ele nasce fechado, o link enganoso continuava clicável acima, referência fica longe do link e entidade ou punycode não mostram o destino de verdade.
- **Fica de fora:** o cliente ainda pode escrever um texto que imita o `destino:` (não é clicável); um domínio que começa com o nosso (`zap.local.ia.br.exemplo.com`) aparece por inteiro, sem destaque do host.
- **Widget do cliente, não alterado:** o texto do link continua clicável, o `title` passa (anuncia outro endereço ao passar o mouse) e o autolink aninhado também vale. A conversa é filtrada por conta e usuário (`thread-store.ts`), então quem lê é quem escreveu; o risco que sobra é alguém colar no Assistente um texto pronto por terceiro, ou a base de conhecimento ser envenenada.

**M-2. O aviso de privacidade não falava do voto, do contexto da tela nem da cópia de respostas revisadas.** A exportação (F3) já está publicada e a cópia exportada dura mais que os 90 dias da conversa. **Corrigido nesta fase** (abaixo), **pendente de revisão jurídica**.

### Baixo

**B-1.** `POST /api/assistant/messages` e `PUT /api/assistant/messages/{id}/feedback` leem o corpo JSON sem teto de tamanho próprio. Só dono e administrador autenticados chegam lá, e os campos usados têm teto. Não corrigido.

**B-2.** Com `streaming`, `citations` e `actions` desligadas, um marcador `[[ACTION:…]]` escrito pelo modelo sem ter sido pedido ficaria visível na resposta gravada. Só aparência: nada é executado. Não corrigido.

### Fora do Assistente (visto de passagem)

`/automations/new?template=constructor`: a página indexa `AUTOMATION_TEMPLATES` sem `Object.hasOwn`. Anterior à SPEC 093.

## O que foi conferido e passou

| Área | O que garante |
| ---- | ------------- |
| `screen` (contexto de tela) | Catálogo fechado, só enumeração, inteiro e booleano; `Object.hasOwn`; teto de 2 KB; referências só `uuid`; bloco do prompt montado no servidor a partir dos valores já validados; só o módulo é gravado |
| `accepts_actions` | Só `true` booleano vale |
| Voto e comentário | Corpo validado; a RPC confere conta, usuário e papel `assistant` da mensagem; `404` igual para tudo que não é do dono; 30 por minuto; comentário mascarado |
| Papel e conta | Mínimo `admin`; `404` uniforme; apagar a própria conversa exige só a sessão, de propósito |
| Botões | Catálogo fechado, no máximo dois, destinos fixos; destacar um elemento não clica nele; o marcador é reanalisado ao reler do banco |
| `/agents?tab=setup` e `/contacts?import=1` | Só abrem a aba ou a janela de importação, respeitando a permissão; nenhuma escrita |
| Diagnósticos, incluindo `get_flow_status` | Cliente de **sessão** (RLS) com `account_id` explícito; referência de outra conta não devolve nada; sem contato, conversa nem respostas coletadas |
| Injeção de prompt | Trechos da base e resultados de ferramenta passam pelo neutralizador, que desarma marcador de ação, tags e sinal de encaminhamento; o Markdown descarta imagem e HTML e só aceita link `http(s)` absoluto |
| RLS da migração 128 | Tabelas novas com RLS e nenhuma policy; `REVOKE` de `PUBLIC`, `anon` e `authenticated`; funções `SECURITY DEFINER` com `search_path` fixo, guarda de papel e `EXECUTE` só de `service_role` |
| Console e API de plataforma | Todas as rotas do console atrás de `requirePlatformOwner`; `v1` com escopos; avaliador sem acesso a conta; exportação com segunda máscara e identificadores trocados |
| Telemetria | Só ids, números e nomes de lista fechada |

O limite de chamadas é em memória, por instância (comportamento já documentado).

## Aviso de privacidade (pendente de revisão jurídica, PD-3)

O que mudou no widget:

- O texto base ganhou a frase sobre a cópia de respostas revisadas. Quem já tinha dispensado o aviso o vê **uma vez** de novo.
- Dois parágrafos novos, mostrados só com o recurso ligado: o do voto (`feedback`) e o da tela (`screen_context`). Ligar um deles reabre o aviso uma vez.

Os textos estão em `messages/pt-BR.json` e `messages/en.json`, chaves `Assistant.privacyNotice`, `privacyNoticeFeedback` e `privacyNoticeScreen`.

Para quem fizer a revisão jurídica, além dos três textos:

- O aviso diz que as conversas ficam 90 dias, mas o resumo de uma conversa encaminhada ao suporte e não resolvida pode durar até 180. Já era assim antes da SPEC 093.
- O mascaramento não reconhece nome de pessoa digitado em texto livre.
- A política de privacidade do SaaS (fora deste repositório) precisa dizer o mesmo que o aviso.

## Condições para ligar

| Chave | Falta |
| ----- | ----- |
| `screen_context` | Roteiro manual da F5 numa conta de teste; recarregar o documento 64 da base |
| `actions` | O mesmo |
| `feedback` | Revisão jurídica do aviso (PD-3); roteiro manual do voto (F3) |

## Roteiro manual: o que não foi executado

Esta fase não abriu o sistema no navegador nem chamou o provedor. Seguem sem execução registrada em [`spec-093-teste-manual.md`](./spec-093-teste-manual.md):

- F2-1 e F2-14, e a medição do prompt novo e das citações (§9);
- os roteiros de servidor da F3 (§12 a §15) e o do voto no widget (F3-1 a F3-9);
- o da F5 (F5-1 a F5-12);
- o aviso de privacidade desta fase (F7-1 a F7-4, §16) e o destino do link no console (F7-5, §16);
- o critério de 20 casos do §8 e os passos §10.5 e §10.6.
