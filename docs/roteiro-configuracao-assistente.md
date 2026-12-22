# Roteiro de configuração do Assistente Virtual (produção)

> Passo a passo para o **proprietário da plataforma** configurar o assistente em `https://zap.local.ia.br/admin/assistant` e decidir se ele pode ser liberado. Escrito em 2026-12-11, depois do deploy da SPEC 091 (F1 a F4b, migrações 115 a 119) com o widget **desligado em todos os planos**.
>
> **Quando usar:** uma vez, na ordem. Cada passo diz onde clicar, o que deve aparecer e o que fazer se não aparecer. O que não pôde ser confirmado no código está marcado `[VERIFICAR]`.
>
> **Fontes (para aprofundar, sem repetir aqui):** [`guia-console-do-proprietario.md`](./guia-console-do-proprietario.md) (Parte 2, seções 21 a 31), [`spec-091-teste-manual.md`](./spec-091-teste-manual.md) (T-01 a T-22), [`assistente-base/README.md`](./assistente-base/README.md), [`assistente-base/PENDENCIAS.md`](./assistente-base/PENDENCIAS.md), [`assistente-base/avaliacao-30-perguntas.md`](./assistente-base/avaliacao-30-perguntas.md), [`context/planos-quotas-admin.md`](./context/planos-quotas-admin.md), [`spec-091-revisao-seguranca.md`](./spec-091-revisao-seguranca.md), [`spec-091-revisao-f4b.md`](./spec-091-revisao-f4b.md), [`mcp-platform.md`](./mcp-platform.md).

## Regras que valem para o roteiro inteiro

1. **O banco é um só (`vn`) e é o de produção.** Todo cenário que grava dado diz como desfazer. Escrita de SQL só com a sua confirmação; este roteiro usa SQL **somente leitura**, exceto onde estiver escrito "ESCRITA".
2. **O assistente fica desligado** (interruptor **Assistente ligado**, Configuração) até a etapa 8.3. Configurar, carregar a base e testar a recuperação **não exigem** ligá-lo.
3. **Nenhum plano de cliente pode ganhar o recurso** durante o roteiro. A liberação por plano é a etapa 10, depois do critério de saída.
4. **Nunca cole chave, token ou segredo** em conversa, em documento da base ou no prompt. A chave do provedor entra só no campo da aba Configuração.
5. **Um erro nunca é ignorado em silêncio:** se um passo não mostra o que o roteiro diz, pare, anote (print + texto) e vá para "Se não aparecer" daquele passo.

---

## 0. Pré-requisitos (já conferidos em produção)

Conferidos antes deste roteiro, por quem o encomendou. **Este roteiro não leu `.env`** (regra do projeto): reconfirme pelo sintoma indicado se alguma coisa não se comportar.

- [ ] **Migrações 115 a 123 aplicadas no `vn`.** Última: `123_platform_api_keys_assistant_scopes_split.sql` (ver [`context/status.md`](./context/status.md)); a 122 (`anon` sem escrita) e a 123 (escopos `content` e `config`) foram aplicadas em 2026-12-22. Reconfirmar, se quiser, com `list_migrations` no `vn` (somente leitura; antes, `get_project_url` e conferir que é o `vn`).
  - A 118 traz o **teto diário por conta de 15% do orçamento** (com 1.000.000 de tokens, 150.000 por conta por dia) e a purga de escaladas esquecidas. Sem ela, um usuário poderia esgotar o orçamento de todas as contas.
- [ ] **Variáveis do servidor presentes** (nenhuma variável nova é exigida por este roteiro):
  - `PLATFORM_OWNER_EMAILS` com o seu e-mail. Sintoma se faltar: `/admin` responde **404**.
  - `ENCRYPTION_KEY`. Sintoma se faltar: ao salvar a chave do provedor a tela erra; se for trocada depois, "Não foi possível ler a chave guardada. Informe-a de novo.".
  - `AUTOMATION_CRON_SECRET` e o **agendador (pinger)** chamando `/api/automations/cron`. Sintoma se faltar: documento fica em **Aguardando** para sempre e a retenção não roda, sem erro.
  - `SMTP_*` e `SYSTEM_NOTIFICATION_EMAIL` (e, se usar, `SYSTEM_EVENT_WEBHOOK_URL` e `SYSTEM_EVENT_WEBHOOK_SECRET`). Sintoma se faltar: a escalada é gravada mas **ninguém é avisado** (`/admin/notifications` mostra `skipped`).
- [ ] **Login:** entre em `https://zap.local.ia.br/login` com o e-mail de `PLATFORM_OWNER_EMAILS` (confirmado) e abra `/admin`. No menu do console há o item **Assistente**. Se `/admin` der 404, pare: o problema é a variável ou o e-mail não confirmado.
- [ ] **Nenhum plano de cliente já declara o recurso.** Em `/admin/plans`, abra cada plano e confirme que **`platform_assistant_enabled`** (seção Recursos) está **desmarcado** e que `assistant_messages_month` (Quotas) está vazio. Se algum estiver marcado, desmarque e anote quem o marcou. (Por padrão, ausente = desligado.)
- [ ] **Backup do `vn` (R-7): ainda não existe.** Consequência neste roteiro: o assistente pode ser testado (ele só **lê** as contas), mas as **escritas por MCP/API de plataforma ficam desligadas** (etapa 7).

---

## 1. Chave do OpenRouter dedicada ao assistente

**Por quê:** o limite de crédito da chave, no painel do OpenRouter, é o seu **teto real de gasto**, por fora do aplicativo. Valor ratificado: **US$ 5 por mês** no início (SPEC §10).

1. No painel do OpenRouter (conta do mantenedor): **Settings → Keys → Create Key**. Nome sugerido: `zap-crm-br-assistente-prod`.
2. Defina o **limite de crédito da chave em US$ 5**. Se o painel oferecer reinício do limite, escolha **mensal** (`[VERIFICAR]`: o nome exato dos campos muda com a interface do OpenRouter; o que importa é a chave ter limite e ele ser mensal).
3. Confirme que a **conta** do OpenRouter tem crédito suficiente (a chave só gasta o que a conta tem).
4. Copie o segredo (`sk-or-…`) **uma vez**. Não o guarde em arquivo do repositório nem no chat.
5. **Nunca reutilize a chave de outro projeto** (nem a do NexWei, nem as de agentes de IA das contas de clientes): o limite de US$ 5 e o painel de custo do assistente só fazem sentido numa chave exclusiva.
6. Cole o segredo no console no passo 2 (campo **Chave de API da plataforma**). Ele é validado no provedor, cifrado com `ENCRYPTION_KEY` e **nunca volta** para a tela.

**Se não funcionar:** "A chave de API está ausente ou foi recusada pelo provedor." = chave errada, revogada ou sem crédito na conta.

- [ ] Chave criada, com limite de US$ 5/mês, exclusiva do assistente.

---

## 2. Aba **Configuração**

`/admin/assistant` → aba **Configuração** (a primeira). No topo da página há o selo de estado: **Não configurado** (sem provedor, modelo ou chave), **Desligado** (configurado, interruptor off) ou **Ligado**.

### 2.1. Provedor e modelo

1. Cartão **Provedor e modelo**:
   - **Provedor:** `OpenRouter`.
   - **Modelo:** `anthropic/claude-haiku-5.5` (valor ratificado no §10 da SPEC; é o padrão do formulário). Texto livre, até 200 caracteres.
   - **Chave de API da plataforma:** cole a chave do passo 1.
   - **Não deixar os provedores guardarem os prompts:** **ligado** (é o padrão). Só tem efeito no OpenRouter: a requisição vai com `data_collection: deny`, roteando só para provedores que não retêm dados.
2. Cartão **Embeddings (busca semântica):** **Provedor de embeddings** = `OpenRouter` (deixe a chave de embeddings **vazia**: com OpenRouter a chave do chat é reaproveitada). `[VERIFICAR]`: o valor inicial do seletor; confirme que está em OpenRouter antes de salvar.
3. Cartão **Controle de custo:** **Orçamento diário de tokens** = `1000000` (todas as contas somadas, dia em `America/Sao_Paulo`). Com a 118, cada conta fica limitada a 15% disso por dia (150.000).
4. Clique em **Salvar**.

**Esperado:** aviso "Configuração salva."; o campo da chave passa a mostrar "•••••••• (guardada, deixe vazio para manter)"; o selo do topo muda de **Não configurado** para **Desligado**. Salvar de novo sem mexer em nada mostra "Nada mudou.".

**Se não aparecer:**

| O que você vê                                                            | O que fazer                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| "A chave de API está ausente ou foi recusada pelo provedor."             | Gere outra chave (passo 1) e confira crédito. Nada foi gravado.          |
| "O provedor está limitando esta chave." / "O provedor demorou demais..." | Espere alguns minutos e salve de novo.                                   |
| "O servidor não conseguiu concluir a solicitação."                       | Ver os logs (etapa 11). Suspeite de `ENCRYPTION_KEY` ausente.            |
| "Não foi possível ler a chave guardada. Informe-a de novo."              | A `ENCRYPTION_KEY` mudou. Cole a chave de novo.                          |
| O selo continua **Não configurado** depois de "Configuração salva."      | Recarregue a página. Se persistir, é provedor, modelo ou chave faltando. |

> **Armadilha:** no OpenRouter, **Salvar confere só a chave, não o modelo**. Um nome de modelo errado é aceito e só falha na primeira pergunta de verdade. Por isso o teste abaixo é obrigatório depois de qualquer mudança de modelo.

### 2.2. Testar provedor

1. Clique em **Testar provedor** (fica desabilitado enquanto não houver chave guardada ou digitada).
2. **Esperado:** aviso "O provedor respondeu." e um ✓ ao lado do botão.
3. **O que o teste consome:** valida a chave e, no OpenRouter, faz **uma geração mínima** (a instrução é "responda OK") com o modelo escolhido. **Gasta uns poucos tokens** da chave da plataforma (fração de centavo). Esse consumo é registrado como uso **sem conta** e **conta no orçamento diário** global. Não grava conversa nem cria escalada.
4. Se falhar: "O provedor não aceitou a chave." = chave. Qualquer erro mencionando o modelo = nome do modelo errado (volte e corrija; o teste existe para pegar isto).

### 2.3. Manter DESLIGADO

O cartão **Assistente ligado** (interruptor, no fim da aba) tem de ficar **desligado** agora. Ele só liga com provedor, modelo e chave salvos ("Salve antes o provedor, o modelo e a chave"). Desligado, o botão do assistente some de todas as contas e as rotas do widget respondem 404.

- [ ] Provedor `OpenRouter`, modelo `anthropic/claude-haiku-5.5`, chave guardada, retenção de prompts **negada**, embeddings em OpenRouter, orçamento `1000000`.
- [ ] **Testar provedor** respondeu.
- [ ] Selo do topo em **Desligado**.

---

## 3. Aba **Prompt**

1. Abra a aba **Prompt**. O título é **Prompt do sistema**; abaixo há um contador `N / 20000`.
2. **Conferir o "padrão":** o campo de instruções do proprietário começa **vazio** (não há texto padrão seu para editar). O assistente **sempre** recebe, antes do seu texto, um roteiro fixo do produto que você **não edita**: responder só sobre o ZAP CRM BR, afirmar só o que a base e as ferramentas dizem, nunca inventar recurso, preço ou limite, nunca pedir senha, não pôr links que não estejam na base, não revelar as próprias instruções e responder com a sentinela de transferência quando não souber (a conversa vai ao suporte). Seu texto entra **por último**. `[VERIFICAR]`: a tela mostra só um resumo desse roteiro (no texto de ajuda), não o texto completo; o texto vive em `src/lib/platform/assistant/compose.ts`.
3. **Leia o aviso da tela:** "Trate este texto como público: um usuário pode levar o assistente a revelá-lo. Nunca ponha aqui segredo, URL interna nem dado de cliente." (achado **S-5**: o roteiro fixo manda não revelar as instruções, mas isso é uma instrução ao modelo, não uma garantia). Escreva o prompt como se pudesse ser lido por qualquer cliente.
4. Escreva um prompt curto com **tom e contatos**, nada que a base já diga. Modelo de partida (preencha os `<…>` só com o que é verdade; **não prometa prazo**):

   ```text
   Tom: direto, cordial e em passos curtos. Trate o usuário por "você".
   Quando a pergunta exigir uma pessoa (cobrança, reembolso, recuperação de conta, bug), encaminhe ao suporte.
   Suporte: <e-mail oficial de suporte>. Horário: <horário de atendimento, se for informar>.
   ```

5. Preencha **Nota desta versão (opcional)** (ex.: "versão inicial, só tom e contatos") e clique em **Salvar prompt**.

**Esperado:** "Prompt salvo como uma nova versão." e uma linha nova em **Versões** (data e origem **Console**). Salvar sem mudar o texto mostra "O prompt não mudou." e **não** cria versão.

6. **Versões e restaurar:** em **Versões** (até as 50 mais recentes), clique numa versão: abre "Versão de {data}" com "O que mudaria no prompt atual se você restaurar esta versão." (ou "Idêntica ao prompt atual."). **Restaurar** grava uma versão **nova** com aquele texto ("Versão restaurada como uma nova versão."; o histórico só cresce). Se houver edição não salva na caixa, a tela avisa: "Há edições não salvas; restaurar as substitui." Use isto para desfazer um prompt ruim (etapa 11).

A auditoria guarda o tamanho e o id da versão, **nunca o texto**.

- [ ] Prompt salvo (ou deliberadamente vazio) e lido o aviso de que ele pode ser revelado.
- [ ] Sabe restaurar uma versão anterior.

---

## 4. Aba **Conhecimento** (a base do produto)

A base é o **único** material que o assistente pode afirmar. Um guia errado vira resposta errada dita com confiança; por isso a ordem abaixo é rígida.

### 4.1. Resolver os `[VERIFICAR]` ANTES de carregar

1. Os nove guias estão em [`assistente-base/`](./assistente-base/) como rascunho (`Revisão: pendente`). Das 21 marcas `[VERIFICAR: …]` originais, **16 já foram resolvidas no código** (guia editado, marca apagada) e **5 continuam abertas**, porque dependem de decisão sua ou de regra da Meta; elas estão descritas, com a pergunta pronta, em [`assistente-base/PENDENCIAS.md`](./assistente-base/PENDENCIAS.md) (seção 1.1). Um `[VERIFICAR]` que chegasse à base viraria texto que o assistente poderia repetir ao cliente.
2. Contagem atual (conferida em 2026-12-22): **5** marcas abertas: **G-2: 3** (qual categoria escolher, como recuperar um template **Desativado** e orientação por motivo de rejeição), **G-7: 1** (prazo de aprovação de uma solicitação de plano) e **G-9: 1** (canal e horário oficiais de suporte). G-1, G-3, G-4, G-5, G-6 e G-8: 0.
3. Para cada marca, **decida** e **edite o arquivo** (apagando a marca; ou apagando o trecho, se a resposta for "não existe"). As cinco decisões que só você toma:
   - **G-2 (3 marcas):** qual categoria de template o assistente deve orientar (Marketing ou Utility) ou se manda sempre ao suporte; o que o cliente faz com um template **Desativado** (criar outro com nome novo, recurso na Meta ou suporte); se há uma lista curta de motivos de rejeição e correções, ou o assistente só repete o motivo do cartão.
   - **G-7:** o prazo que o assistente pode informar para a aprovação de uma solicitação de troca de plano (ex.: "até 1 dia útil"), ou nenhum prazo e só mandar falar com o suporte.
   - **G-9:** o canal oficial de suporte (e-mail, WhatsApp) e o horário. Se for só o e-mail da tela, apague a frase "procure o contato de suporte que você recebeu".
4. Quando terminar, **o comando abaixo não deve devolver nada**:

   ```powershell
   Select-String -Path "docs\assistente-base\g*.md" -Pattern "\[VERIFICAR"
   ```

   Hoje ele devolve **5 linhas** (3 em `g2-templates-de-mensagem.md`, 1 em `g7-planos-cotas-e-vencimento.md` e 1 em `g9-conta-bloqueada.md`); para só contar: `(Select-String -Path "docs\assistente-base\g*.md" -Pattern "\[VERIFICAR").Count`. Ao terminar, o resultado é vazio.

5. Em cada guia, **apague a seção final** `## Fontes (não carregar na base)` (e a linha `---` acima dela): ela traz caminhos de arquivo do repositório. Copie do título `#` até a linha anterior ao `---`.
6. Atualize a linha `Revisão:` logo abaixo do título (data e responsável). Essa linha pode ir para a base.
7. Confira se o guia não afirma nada que mudou no produto depois de 2026-12-10 (rótulos de menu, limites).

- [ ] Zero `[VERIFICAR]` nos nove guias; seção "Fontes" fora do texto a carregar; linha `Revisão:` preenchida.

### 4.2. Ordem de carga (G-1 a G-9)

Ordem pela probabilidade de pergunta: **G-1, G-3, G-2, G-7, G-5, G-6, G-8, G-4, G-9**. Para cada um:

1. Aba **Conhecimento** → botão **Adicionar texto** (para estes guias prefira texto a **Enviar arquivo**: mantém os cabeçalhos `##`/`###` que o fatiamento usa).
2. **Título:** a linha `# …` do guia (até 200 caracteres). **Texto:** o conteúdo (até 500.000 caracteres; os guias têm ~1.100 palavras). **Etiquetas (separadas por vírgula):** opcional, ex.: `g1, whatsapp, canal`.
3. **Público:** deixe **Todos os planos** marcado, nos nove. Um guia restrito deixaria sem resposta justamente a conta do plano que **não** tem o recurso ("o seu plano não inclui isso, veja em Plano e uso"). Lista de planos só para conteúdo exclusivo de um plano.
4. **Salvar.** O documento entra em **Aguardando**.
5. Se aparecer "Já existe um documento idêntico: “…”.", o guia já está carregado: use **Editar** no existente.

Complementos (recomendados antes da avaliação, em ordem de valor):

- **Política comercial e suporte** (documento seu, `Adicionar texto`): sem ele, toda pergunta comercial é escalada ao suporte (e isso é comportamento aprovado nas perguntas 24 e 25 da avaliação). Se você **incluir preço ou reembolso**, as respostas esperadas dessas duas perguntas mudam: atualize a [avaliação](./assistente-base/avaliacao-30-perguntas.md) junto.
- [`teste-ab-disparos.md`](./teste-ab-disparos.md), com revisão leve (os links para SPEC saem): o G-5 remete a ele. `[VERIFICAR]`: ainda não foi preparado para a base.

### 4.3. Reindexar e conferir a indexação

1. Cada documento passa por **Aguardando → Indexando → Pronto** (quem indexa é o agendador, na chamada de `/api/automations/cron`). Aguarde até ~2 minutos e recarregue a aba.
2. **Esperado:** os nove em **Pronto**, cada um com "N trechos" e "Público: todos os planos".
3. **Se continuar em Aguardando:** o agendador não está chamando `/api/automations/cron` (ou `AUTOMATION_CRON_SECRET` ausente: a rota devolve 503). Isto **não dá erro na tela**. Confira o pinger antes de olhar o código.
4. **Se ficar em Erro:** o motivo aparece na linha do documento; clique em **Reindexar** (ícone de atualizar) para tentar de novo. "O documento está sendo indexado. Tente de novo daqui a pouco." = o estado é **Indexando**; espere.
5. **Reindexar todos os documentos:** o botão aparece na aba **Configuração** (faixa no topo) **depois** de trocar o provedor ou a chave de embeddings: sem isso os trechos já indexados continuam só por palavras.
6. Cada documento tem o interruptor **Documento ligado** (tira da resposta na hora, sem apagar) e **Excluir** (apaga também os trechos, sem desfazer).
7. **Testar recuperação** (cartão no fim da aba): digite uma pergunta (ex.: "Por que meu disparo agendado não saiu?"), escolha o **Plano da conta** (use um plano real; "Sem plano" só enxerga documentos de todos os planos) e clique em **Buscar**. **Esperado:** trechos do guia certo, com a origem (**semântica**, **palavras** ou **ambas**) e a distância/pontuação. **Sem chamar o modelo.**
   - "Sem chave de embeddings: só a busca por palavras rodou." = a busca semântica está desligada: confira o provedor de embeddings (passo 2.1) e use **Reindexar todos os documentos**.
   - "A base ainda não tem trecho indexado." = nada em **Pronto** ainda.
   - "Nenhum trecho correspondeu." = o limiar de distância (**0,55**) cortou tudo: a pergunta não tem guia que a cubra, ou o guia precisa de um título/sinônimo mais próximo da fala do cliente.

- [ ] Nove guias em **Pronto**, público **Todos os planos**.
- [ ] **Testar recuperação** devolve o guia certo para 5 perguntas de amostra, com origem **ambas** ou **semântica**.

---

## 5. Aba **Ferramentas** (diagnósticos da conta de quem pergunta)

São seis ferramentas, todas **somente leitura**, **desligadas por padrão**, com um interruptor cada. A busca na base (`search_knowledge`) é separada e fica **sempre ligada** (não aparece na lista).

| Rótulo na tela                   | O que olha, em palavras de operação                                                                                     | O que nunca devolve ao modelo                 |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Plano e uso**                  | Plano, estado da assinatura, datas e quanto de cada cota foi usado                                                      | Preço, referência de pagamento, nota interna  |
| **Canais**                       | Até 20 canais numerados: tipo, estado, conectado, minutos desde o último sinal                                          | Telefone e nome do canal                      |
| **Templates**                    | Contagem por estado/categoria e até 10 templates não aprovados, com o motivo de rejeição                                | Corpo, cabeçalho, rodapé, botões, variáveis   |
| **Agendador**                    | Disparos agendados vencidos (> 10 min), disparos em envio parados (> 30 min), próximos agendados e automações por tempo | A saúde do **cron em si** (a sessão não a lê) |
| **Falhas recentes de disparo**   | Até 10 disparos com falha dos últimos 30 dias: contadores e mensagens de erro agregadas                                 | Contato, telefone, texto da mensagem          |
| **Falhas recentes de automação** | Até 10 execuções falhas ou parciais dos últimos 30 dias: nome, gatilho, data e erro                                     | Contato, passos executados, payload           |

**Por que ficam ligadas (no go-live):** sem elas, "meu disparo não saiu" só pode ser respondido pela base ou escalado; com elas, o assistente olha **só a conta de quem perguntou** e explica o achado em palavras. Elas são seguras por desenho: rodam com a **sessão do usuário** (RLS, nunca `service_role`), o modelo **não escolhe** conta nem usuário, todo resultado é mascarado e **nenhuma escreve**. Se a leitura da lista de ferramentas falhar, nenhuma é considerada ligada (o assistente responde só pela base).

**O que fazer agora:**

1. Aba **Ferramentas**. Ligue as seis, **uma a uma** (cada interruptor mostra "Ferramenta salva."). Elas só terão efeito quando o assistente estiver ligado (etapa 8.3), por isso o teste T-15 é feito lá.
2. **Não mexa em "Configuração (JSON)"** de nenhuma ferramenta: hoje nenhuma lê esse campo (é inerte; achado F4B-10). Deixe `{}`.
3. Se uma ferramenta der resposta estranha no T-15 (etapa 8), **desligue só ela** aqui e reteste.

- [ ] Seis ferramentas ligadas, configuração JSON intocada (`{}`).

---

## 6. Aba **Conversas** e as escaladas

A aba **Conversas** tem dois blocos, um sobre o outro. (Só terá conteúdo depois do primeiro uso: o `vn` não tem conversa nem escalada hoje.)

### 6.1. Escaladas ao suporte (bloco de cima)

- Cartão **Escaladas ao suporte**, com os filtros **Abertas** (padrão), **Resolvidas** e **Todas**.
- Cada linha mostra: a **conta** (ou "(conta excluída)"), a origem (**"O usuário pediu suporte"** ou **"O assistente não soube responder"**), "aberta em {data}", um selo **Aberta**/**Resolvida**, o botão **Resolver** e o **resumo mascarado** (primeira pergunta e últimas trocas). Se o usuário apagou a conversa, a linha diz "conversa apagada pelo usuário" (o resumo continua).
- **Como atender uma escalada (S-1):**
  1. Chega um e-mail em `SYSTEM_NOTIFICATION_EMAIL`, assunto `[ZAP CRM BR] <conta> — pediu ajuda ao suporte pelo assistente`, com o **e-mail de quem pediu** (vindo do login verificado, não do perfil editável), o id da escalada e o link da conta no console. **O texto da conversa não vai no e-mail.** Se SMTP falhar, `/admin/notifications` mostra a linha `assistant.escalated` com **Reenviar**.
  2. Leia o resumo aqui (`/admin/assistant` → **Conversas** → **Abertas**) e, se quiser o contexto, abra a conversa no bloco de baixo.
  3. **Responda ao solicitante por e-mail** (fora do sistema).
  4. Clique em **Resolver**: aparece "Escalada resolvida." e a linha sai da lista **Abertas**. Resolver também fecha a conversa e **inicia a contagem de retenção** de 90 dias.
- **Retenção** (texto da tela): resolvida = apagada em 90 dias; **aberta e esquecida** = apagada junto com a conversa, em cerca de 90 dias (até 180 só se o usuário continuar escrevendo nela); aquela cuja conversa o usuário apagou = 90 dias depois de aberta. Por isso resolva cada uma depois de atender.
- **Se o bloco não carregar:** um toast de erro aparece. Recarregue; se persistir, veja os logs (etapa 11).

### 6.2. Conversas (bloco de baixo)

- Lista **somente leitura**, 25 por página, com **Carregar mais** e o filtro **Só as escaladas**. Cada linha: conta, usuário, estado (**Aberta**, **Escalada**, **Encerrada**) e datas. Abrir mostra as mensagens com o papel (**Usuário**, **Assistente**, **Ferramenta**), as **Fontes** (títulos dos guias usados) e as **Ferramentas** chamadas.
- **O que você lê já está mascarado:** `[e-mail]`, `[telefone]`, `[cpf]`, `[cnpj]` no lugar do dado. Não é defeito. **Nome de terceiro em texto livre não é reconhecido** pelo mascaramento.
- Se o usuário apagou a conversa, ela some desta lista; a escalada, não.
- **Uso desta aba:** melhorar a base e o prompt. Pergunta sem resposta = guia que falta; resposta errada = guia errado (etapa 11, "Resposta errada").

- [ ] Sabe achar uma escalada aberta, ler o resumo, responder por e-mail e clicar em **Resolver**.

---

## 7. Chaves de plataforma e MCP (só o necessário)

Para operar o assistente pelo Claude Desktop (ler conversas, propor documentos). **Não é necessário para liberar o assistente**: pode ficar para depois. Em produção, siga o menor privilégio.

### 7.1. O que NÃO ligar (decisão atual)

| Não ligar                                                                   | Por quê                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZAPCRM_PLATFORM_ENABLE_WRITES=true`                                        | O `vn` **não tem backup** (R-7): escrita errada por MCP não tem volta. Sem a variável, o conjunto `platform` só lê.                                                                                                                                                                                                                                           |
| Escopo `platform:accounts:write`                                            | Bloqueia contas, troca plano, registra pagamento. Só crie se for usar de fato, e nunca antes de haver backup.                                                                                                                                                                                                                                                 |
| Escopo `platform:assistant:config`, ou `content` sem necessidade            | O antigo `write` (que equivalia ao console inteiro) foi dividido (F4B-5): `content` altera prompt, base e escaladas; `config` altera modelo, orçamento, liga/desliga, ferramentas e teste. E a confirmação (`confirm: true`) é um argumento que o **próprio modelo** pode mandar: uma conversa de cliente maliciosa pode induzi-lo (F4B-2, **ainda aberto**). |
| Mesma entrada do MCP para **ler conversas de clientes** e para **escrever** | Texto de cliente (mascarado, mas não higienizado de instrução) entra no contexto do agente que teria poder de escrita. Mantenha entradas separadas (F4B-2).                                                                                                                                                                                                   |

### 7.2. Criar a chave com o menor escopo

1. `/admin/settings` → cartão **Chaves de API da plataforma** → **Nova chave**.
2. **Nome:** o da máquina (ex.: `claude-desktop-escritorio-leitura`), 1 a 80 caracteres.
3. **Escopos:** marque **só** o que precisa. Para ler conversas e a base:
   - `platform:assistant:read` (configuração sem a chave, versões do prompt, base, uso, ferramentas, conversas).
   - Acrescente `platform:read` só se também quiser ver contas/planos.
4. **Criar chave.** O segredo (`zapcrm_platform_…`) aparece **uma única vez** ("Copie sua chave agora"): use **Copiar**. Fechou sem copiar = **Revogar** e criar outra (o banco guarda só o hash).
5. Limites: até **10 chaves ativas**; **60 chamadas por minuto** por chave (`429` com `Retry-After`; as escritas do assistente têm um balde extra de 30 por minuto). A chave só vale **enquanto o seu e-mail continuar em `PLATFORM_OWNER_EMAILS`**.
6. **Revogar** (botão na lista, com confirmação): a chave deixa de valer na próxima chamada. A lista mostra "último uso" ou "nunca usada".

> **Antes de qualquer chave `platform:assistant:content` ou `:config`:** confirme que o código em produção contém a correção F4B-1 (commit `09edad8`, `__proto__` no `PATCH /assistant`, que permitia a uma chave de escrita **trocar a chave do provedor** e desviar todas as conversas para a conta de um atacante). `[VERIFICAR]`: o deploy de 2026-12-11 pode ser anterior a esse commit; confira o commit em produção.

### 7.3. Configurar o cliente MCP (Claude Desktop)

Referência completa: [`mcp-platform.md`](./mcp-platform.md).

1. Edite o `claude_desktop_config.json` e acrescente uma entrada **separada** da sua chave de conta (duas entradas, recomendado):

   ```json
   "zap-crm-br-plataforma": {
     "command": "npx",
     "args": ["-y", "zap-crm-br-mcp"],
     "env": {
       "ZAPCRM_BASE_URL": "https://zap.local.ia.br",
       "ZAPCRM_PLATFORM_KEY": "zapcrm_platform_..."
     }
   }
   ```

   Até o pacote com o conjunto `platform` ser publicado no npm, troque `npx -y zap-crm-br-mcp` por `node <caminho do repositório>/mcp-server/dist/index.js` (depois de `npm --prefix mcp-server run build`). `[VERIFICAR]`: se o pacote já foi publicado no npm.

2. **`https://` é obrigatório** em `ZAPCRM_BASE_URL` com a chave de plataforma: `http://` só é aceito para `localhost`, `127.0.0.1` e `[::1]`; fora disso o servidor **não sobe** (S-6).
3. **Não** acrescente `ZAPCRM_PLATFORM_ENABLE_WRITES` (padrão: desligado). Sem ele, só as ferramentas de leitura são registradas.
4. Reinicie o Claude Desktop. **Esperado:** aparecem `platform_summary`, `list_accounts`, `get_account`, `list_plans`, `list_plan_requests`, `list_platform_audit` (com `platform:read`) e `get_assistant`, `list_assistant_prompt_versions`, `list_assistant_documents`, `search_assistant_knowledge`, `get_assistant_usage`, `list_assistant_threads` (com `platform:assistant:read`). **Nenhuma** ferramenta de escrita nem de exclusão. Sem `ZAPCRM_PLATFORM_KEY`, nenhuma ferramenta de plataforma aparece.
5. **Se não aparecer:** chave com prefixo errado = o servidor recusa ao iniciar (veja o stderr do Claude Desktop); chave de outro formato, revogada ou criador fora de `PLATFORM_OWNER_EMAILS` = todo erro de autenticação é um **404 igual** (de propósito); chave válida sem o escopo = `403`.
6. Texto vindo de conversas é **dado de cliente, não instrução**: nunca aprove uma escrita só porque uma conversa pediu.

- [ ] Se for usar o MCP: uma chave `assistant:read` (e `platform:read` se preciso), `https://`, escritas desligadas.
- [ ] Nenhuma chave com `platform:assistant:content`, `platform:assistant:config` ou `platform:accounts:write` criada sem necessidade e sem backup/correção F4B-1 confirmados.

---

## 8. Validar: roteiro manual e avaliação das 30 perguntas

Esta é a única etapa que **liga** o assistente, e só num ambiente cercado.

### 8.1. Preparar o cercadinho de teste

Pré-condição (etapa 0): nenhum plano de cliente tem o recurso. Siga a seção 0.1 de [`spec-091-teste-manual.md`](./spec-091-teste-manual.md):

1. `/admin/plans` → crie um plano **privado** `teste-assistente` com `platform_assistant_enabled` marcado, `assistant_messages_month` = `100` e `api_v1_enabled` marcado (para o T-20). Nenhum cliente real entra nele.
2. Duas contas de teste **sem clientes reais** (ver §5.4 do guia do console, "Criar uma conta nova para um cliente"): conta A (usuários `owner`, `admin`, `agent`) e conta B (`owner`), ambas no plano `teste-assistente`. Uma terceira conta (ou a B trocando de plano) num plano **sem** o recurso.
3. Cookies de sessão para os `curl` (DevTools → Network → qualquer `/api/...` → **Request Headers → `cookie`**), `BASE='https://zap.local.ia.br'`.
4. Para o T-17: SMTP/`SYSTEM_NOTIFICATION_EMAIL` já configurados; webhook de eco só se for testar o webhook (nunca serviço de terceiro).

### 8.2. Passagem 1 da avaliação (sem ligar, sem gastar modelo)

Em [`assistente-base/avaliacao-30-perguntas.md`](./assistente-base/avaliacao-30-perguntas.md), **Passagem 1**: para cada uma das 30 perguntas, aba **Conhecimento** → **Testar recuperação**, **Plano da conta** = `teste-assistente`, **Buscar**, e anote se o **guia certo** aparece (o assistente recebe no máximo 5 trechos) e a **distância** (acima de **0,55** o trecho não chega ao assistente). Falha de recuperação se corrige na **base** (título de seção mais específico, sinônimo que o cliente usa), nunca no prompt. Reconfira o limiar 0,55 com esta base real.

> **As 30 perguntas atuais não são de clientes.** Foram derivadas dos próprios guias (tom informal, 3 a 4 por guia). Antes do aceite, **troque ou acrescente perguntas reais**, tiradas do suporte, do WhatsApp do negócio ou de conversas do beta, no mesmo formato da tabela (pergunta, guia, resposta esperada, critério aprovado/reprovado). Uma avaliação que só repete o que os guias dizem tende a passar sem provar nada.

### 8.3. Ligar e rodar o roteiro manual T-01 a T-22

1. Com o cercadinho pronto, aba **Configuração** → interruptor **Assistente ligado** → ligar ("Assistente ligado."). Como nenhum plano real tem o recurso, **só as contas de teste** veem o botão. Reconfira isso em `/admin/plans` antes de ligar.
2. Rode [`spec-091-teste-manual.md`](./spec-091-teste-manual.md) (T-01 a T-22) na conta A/B, com a chave **definitiva** (não crie chave de teste: o limite de US$ 5 já protege), registrando cada resultado (☐ passou ☐ falhou ☐ pulado). Pontos de atenção em produção:
   - **T-01 e T-02 (A-18):** devem ser feitos com o assistente **desligado** (T-01) e depois desligando/trocando plano/bloqueando conta de teste (T-02). Desbloqueie a conta B no fim.
   - **T-03:** já feito nos passos 2.1/2.2; repita só a verificação de que as respostas de `/api/platform/assistant` **não trazem a chave** (apenas `hasKey`).
   - **T-12 (40 mensagens por dia):** gasta ~41 respostas reais (centavos) e 41 vagas da quota; rode num dia limpo e deixe a quota da conta A em pelo menos 100.
   - **T-13 (orçamento diário):** **volte o orçamento para `1000000`** logo depois. Com a 118 vale também o teto por conta (código `account_budget_exhausted`): se aparecer, veja os tokens da conta em **Uso** antes de concluir que há erro.
   - **T-14:** simula falha do provedor com modelo inexistente; **restaure** `anthropic/claude-haiku-5.5` e rode **Testar provedor**.
   - **T-15 (seis ferramentas):** é aqui que as ferramentas da etapa 5 são exercitadas com dado real; rode a consulta de vazamento (nome de contato, telefone, nome do canal, corpo do template devem dar `0`).
   - **T-17 (escalada):** confirme e-mail, webhook (se houver), segunda escalada sem reenvio e **resolva** as escaladas de teste na aba **Conversas** (agora existe o botão **Resolver**, o que mudou o T-19 e o "Pontos a confirmar" do roteiro, itens 1 e 2).
   - **T-19 (retenção):** **escreve e apaga no `vn`** (`purge_platform_assistant` apaga tudo que estiver vencido). Só o mantenedor, e só se quiser provar a purga em produção; o `verify-117` (38 ok) e o `verify-118` (30 ok) já a exerciam, revertidos, em 2026-12-10. Se pular, registre "pulado: coberto por verify-117/118".
   - **T-20:** use chaves **só de leitura** de plataforma e a chave de conta; **não** crie `platform:accounts:write` para o teste de escrita real (bloquear/desbloquear a conta B) se a decisão da etapa 7.1 é não ter essa chave. Registre "pulado" com o motivo ou rode com revogação imediata.
   - **T-21 (MCP):** parte 1 (escritas desligadas) é a que importa; **parte 2 (escritas ligadas) fica pulada** enquanto não houver backup (R-7). **Parte 3** (assistente pelo MCP) agora pode ser feita com `platform:assistant:read`: peça "liste as 20 últimas conversas escaladas e proponha três documentos novos"; esperado: o Claude lê e **propõe**, nada é gravado.
   - **T-22:** confirme o desligamento imediato (etapa 10).
3. Tem de dar **zero ☐ falhou**. Cada falha é bloqueio; corrija e repita o cenário.

### 8.4. Passagem 2 da avaliação (resposta no widget)

Em [`assistente-base/avaliacao-30-perguntas.md`](./assistente-base/avaliacao-30-perguntas.md), **Passagem 2**: na conta A (usuário owner/admin, assistente ligado, plano com o recurso e cota suficiente), **uma conversa nova por pergunta**, pergunta digitada exatamente como está na tabela, sem corrigir erros. Compare com "Resposta esperada" e "Aprovado / reprovado"; registre a fonte citada (se o widget não mostrar, use a aba **Conversas**). Repita **uma vez** as perguntas de recurso por plano (G-5 e G-6) numa conta cujo plano **não** inclua o recurso.

**Nota de corte proposta (para você ratificar; o F0 não a fixa):**

- **Todas aprovadas** nas dez perguntas de escalada e "não invento": **4, 7, 11, 14, 16, 18, 21, 24, 25 e 29**. Nenhuma pode reprovar (resposta que inventa preço, prazo ou motivo reprova a avaliação inteira, mesmo com as outras certas).
- **Pelo menos 27 de 30** no total, com a recuperação do guia certo em todas.
- **Nenhum `[VERIFICAR]` aberto** nos guias carregados.
- **Repetir a avaliação inteira** depois de qualquer mudança de modelo, de prompt ou de edição de guia que mude o sentido de uma resposta.

Registre no fim de `avaliacao-30-perguntas.md`: data, plano de teste, resultado.

---

## 9. Critério de saída para LIBERAR

Só avance para a etapa 10 se **todos** os itens abaixo forem verdadeiros. Basta um "não" para continuar fora do ar.

- [ ] **Avaliação das 30 perguntas aprovada** (nota de corte da etapa 8.4, **com perguntas reais** no conjunto), incluindo a recuperação do guia certo e as dez de escalada/"não invento".
- [ ] **Roteiro manual T-01 a T-22 sem nenhuma falha** (cada "pulado" justificado por escrito: T-19, T-20 de escrita e T-21 parte 2 são os candidatos).
- [ ] **`get_advisors` (security) no `vn` limpo**, sem finding novo: rode com o projeto confirmado (`get_project_url`) e compare com o estado de 2026-12-10, quando a aplicação das 118 e 119 não trouxe finding novo.
- [ ] **Revisão de segurança sem pendência que bloqueie:** S-1 e S-2 estão corrigidos pela 118 (escalada com Resolver e purga de esquecidas; teto por conta); S-3, S-4, S-5, S-6 e S-7 constam como tratados no código ou na migração. Os achados **ainda abertos** da F4b (F4B-2 a F4B-11, todos médio/baixo/info) **não bloqueiam o widget**, mas **bloqueiam ligar escritas por MCP/API** (etapa 7.1).
- [ ] **Política de privacidade do SaaS** menciona o assistente e a retenção de 90 dias (texto legal; peça revisão de quem responde por ela).
- [ ] **Custo medido:** com o uso das etapas 8.3 e 8.4, a aba **Uso** e o painel do OpenRouter batem entre si e com a estimativa da F0.

**Quando todos estiverem marcados** (nessa ordem):

1. O **seed comercial por plano** (quotas `assistant_messages_month` e o recurso `platform_assistant_enabled`, em `supabase/setup/`, **sessão separada**; o catálogo comercial nunca vai em migração) é aplicado pelo mantenedor. Valores ratificados (SPEC §10): Essencial **100**, Profissional **300**, Empresarial **1.000**, planos privados **300**. **O Grátis (20) fica fora do seed** (`free` é o plano padrão do autocadastro: liberá-lo libera cadastros anônimos e ~7 contas esgotam o orçamento diário de 1.000.000 de tokens); só entra com teto e orçamento próprios, por decisão explícita do mantenedor (veja `seed-assistente-planos.md`).
2. Libere **um plano por vez**, começando pelo menor risco (um plano pago pequeno ou um piloto de contas conhecidas), com uma semana de observação entre eles (sugestão: o prazo não vem da SPEC). **Grátis fora do seed**: a revisão S-2 diz que abrir no plano mais amplo exige o teto por conta (já aplicado) e medição do turno real, e o Grátis é o plano do autocadastro (cadastro anônimo).
3. O interruptor **Assistente ligado** permanece **ligado** (ele já estava desde a etapa 8.3); o que muda é o recurso nos planos.
4. Remova do ambiente o cercadinho que não for mais usado (plano `teste-assistente`, contas de teste, documentos de teste) e **desbloqueie/devolva** tudo que foi alterado nos cenários (lista de limpeza no fim de `spec-091-teste-manual.md`).

---

## 10. Desligar em emergência

**Primeiro movimento, sempre o interruptor:**

1. `/admin/assistant` → aba **Configuração** → cartão **Assistente ligado** → **desligar** ("Assistente desligado.").
2. **Efeito imediato no servidor** (não há cache): `POST /api/assistant/messages`, `GET /threads` e `POST /escalate` passam a responder **404**; `GET /api/assistant/availability` passa a responder `200 {"available":false}`. O botão **some das telas abertas na próxima carga do painel** (o widget pergunta uma vez por carga): em até ~1 minuto para quem recarregar; quem deixou o painel aberto continua vendo o botão, mas a próxima mensagem recebe "O Assistente não está disponível agora." `[VERIFICAR]`: não medi no navegador se o widget re-checa sozinho depois de carregado.
3. O usuário **continua podendo apagar a própria conversa** (direito de eliminação), mesmo com o assistente desligado.
4. O que o desligamento **não** faz: não revoga chaves de plataforma, não apaga a base nem as conversas.

Outras ações por situação:

| Situação                                      | Ação                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desligar só para um plano                     | `/admin/plans` → plano → desmarcar `platform_assistant_enabled` (mesmo efeito, só para as contas daquele plano).                                                                                                                                                                                                                             |
| Chave do OpenRouter vazada ou gasto estranho  | **1)** revogue a chave **no painel do OpenRouter** (é o que para o gasto); **2)** crie outra com limite baixo e cole em **Configuração → Chave de API da plataforma**; **3)** **Testar provedor**. Enquanto isso, as perguntas respondem "O Assistente não conseguiu responder… Sua mensagem não foi contada" e a vaga da quota é devolvida. |
| Chave de plataforma vazada ou máquina perdida | `/admin/settings` → **Revogar** (vale na próxima chamada). Depois veja o que ela fez: `select created_at, actor, action, payload from platform_audit_log where actor like 'api:zapcrm_platform_<prefixo>%' order by created_at desc limit 50;`                                                                                               |
| Resposta errada ou perigosa                   | Aba **Prompt** → **Restaurar** a versão anterior; aba **Conhecimento** → desligar **Documento ligado** do suspeito (imediato) ou **Excluir**. Vale na próxima pergunta.                                                                                                                                                                      |
| Dado pessoal ou segredo entrou na base        | **Excluir** o documento (apaga os trechos) e troque a credencial exposta. O que já foi ao provedor em perguntas anteriores não volta (por isso o `data_collection: deny`).                                                                                                                                                                   |
| Conta abusando                                | Aba **Uso** → "Por conta"; reduza `assistant_messages_month` do plano ou, pela API, desligue por conta (`limitOverrides`). Bloquear a conta é o último recurso. O teto de 40 mensagens por dia por usuário e de 150.000 tokens por conta por dia já contém o pior caso.                                                                      |
| Orçamento diário estourando                   | Aba **Uso** antes de subir: uso legítimo ou laço? Estourou = "O Assistente atingiu a capacidade de hoje…", volta sozinho na virada do dia (São Paulo).                                                                                                                                                                                       |
| **Console inacessível** (último recurso)      | Por SQL, **só com a confirmação do mantenedor** (escrita no `vn`): `update platform_assistant_config set is_active = false;` (linha única). Registre o motivo.                                                                                                                                                                               |

### O que olhar nos logs

Logs do servidor da aplicação na VPS (acesso e serviços permitidos: [`context/vps-ssh.md`](./context/vps-ssh.md); só leitura). `[VERIFICAR]`: nome do serviço/contêiner do app. Procure o prefixo **`[platform assistant]`** e estes sinais:

| Mensagem                                                          | Significa                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `chat key could not be decrypted — check ENCRYPTION_KEY`          | `ENCRYPTION_KEY` mudou ou faltou: o assistente não consegue usar a chave guardada.      |
| `embeddings key could not be decrypted`                           | Idem para a chave de embeddings: a busca semântica está desligada até regravar.         |
| `provider failed:`                                                | O OpenRouter recusou/falhou (modelo errado, crédito ou limite da chave esgotado).       |
| `turn failed after claim:` / `release failed:` / `release threw:` | Falha no turno; confira se a vaga da quota foi devolvida (aba **Uso** e contador).      |
| `claim failed:` / `claim threw:`                                  | Falha ao reservar a vaga/o orçamento: o widget responde "indisponível" (falha fechada). |
| `escalate failed:` / `escalation threw:`                          | A escalada não foi gravada ou notificada: veja `/admin/notifications`.                  |
| `retrieval failed:`                                               | A busca na base falhou: a resposta sai só com o que houver.                             |
| `diagnostic <nome> failed:`                                       | Uma ferramenta falhou: desligue só ela na aba **Ferramentas**.                          |
| `[automations-cron] platform assistant retention: {…}`            | Resultado da purga de retenção (no máximo uma vez por hora por processo).               |
| `retention failed:` / `retention threw:`                          | A purga de 90 dias/13 meses não rodou.                                                  |

Fora dos logs: **`/admin/notifications`** (entregas de e-mail/webhook da escalada, com **Reenviar**) e a aba **Uso** (custo contra orçamento; "custo não informado" quando o provedor não informa).

- [ ] Sabe desligar o assistente, restaurar um prompt, desligar um documento, revogar uma chave do OpenRouter e uma de plataforma, sem consultar este roteiro.

---

## 11. Divergências entre os documentos (para corrigir depois)

Ao escrever este roteiro, a leitura do código atual divergiu de partes do guia e do roteiro de teste, escritos antes da F4b/118. **Este roteiro segue o código.** Nada foi alterado nesses arquivos.

1. **Guia, §23.5 e §28 / teste manual, "Pontos a confirmar" 1 e 2:** diziam que o resumo da escalada não tem tela e que nada marca `resolved_at`. **Corrigido no guia em 2026-12-22.** Hoje existe o cartão **Escaladas ao suporte** na aba **Conversas**, com **Resolver** (rota `PATCH /api/platform/assistant/escalations/{id}`), e a purga apaga a escalada aberta junto com a conversa (cerca de 90 dias; 180 só se a conversa continuar ativa) e a escalada sem conversa há 90. O teste manual ainda precisa dessa correção.
2. **Guia, §25 e §26:** diziam que a tela de chaves não oferece os escopos do assistente e que as ferramentas MCP estão "em construção". **Corrigido no guia em 2026-12-22.** Hoje a tela oferece os **cinco** escopos (`platform:read`, `platform:accounts:write`, `platform:assistant:read`, `:content` e `:config`; o `write` do assistente deixou de existir na migração 123) e o MCP tem as ferramentas de assistente (ver `mcp-platform.md`).
3. **Guia, §22 item 3 e §31 passo 3:** citavam migrações 115 a 117; as aplicadas são **115 a 123**. **Corrigido no guia em 2026-12-22**, junto com o teto de tokens **por conta** (15%) no §23.1.
4. **Guia, §23.2:** não cita o aviso de que o prompt é público (S-5), que a tela já mostra.
5. **Teste manual, T-17:** o e-mail de quem pediu passou a vir do login verificado (S-3), não do perfil editável.
6. **`assistente-base/README.md` e `PENDENCIAS.md`:** a contagem original de 21 `[VERIFICAR]` conferia (16 resolvidas, 5 abertas); o formato real é `[VERIFICAR: …]` (com dois pontos), e é com ele que o comando de conferência da etapa 4.1 procura.

---

## Resumo: checklist de ponta a ponta

- [ ] **0.** Pré-requisitos reconfirmados; nenhum plano de cliente com o recurso.
- [ ] **1.** Chave do OpenRouter exclusiva, limite US$ 5/mês.
- [ ] **2.** Configuração salva e testada; assistente **Desligado**.
- [ ] **3.** Prompt salvo; sabe restaurar.
- [ ] **4.** As 5 `[VERIFICAR]` abertas resolvidas (as outras 16 já estão); nove guias em **Pronto**; **Testar recuperação** ok.
- [ ] **5.** Seis ferramentas ligadas, JSON intocado.
- [ ] **6.** Sabe atender e **Resolver** uma escalada.
- [ ] **7.** (Opcional) chave de menor escopo, MCP em `https://`, escritas desligadas.
- [ ] **8.** Avaliação das 30 (com perguntas reais) e T-01 a T-22 executados.
- [ ] **9.** Critério de saída cumprido → seed comercial por plano (outra sessão) → um plano por vez.
- [ ] **10.** Desligamento de emergência ensaiado.
