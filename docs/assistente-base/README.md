# Base de conhecimento do Assistente do ZAP CRM BR

Prompt do sistema, base de conhecimento, avaliação e pendências do **Assistente da Plataforma** (SPEC 091), configurado em `/admin/assistant`. Feito para funcionar bem mesmo num modelo pequeno e barato. Conferido no código em 2026-12-23; **nada foi carregado no console**, e o único teste de modelo foi por aproximação (ver [`PENDENCIAS.md`](./PENDENCIAS.md), "Limites desta entrega"). O prompt foi trocado em 2026-12-24, com o antes e o depois medidos fora do produto: [`avaliacao/medicao-2026-12-24.md`](./avaliacao/medicao-2026-12-24.md).

## O que há aqui

| Caminho | O que é | Vai para o console? |
| --- | --- | --- |
| `prompt/prompt-sistema.txt` | Prompt do proprietário (cerca de 11.600 dos 20.000 caracteres) | **Sim**, aba **Prompt** |
| `prompt/prompt-sistema-f2.txt` | O mesmo prompt sem a seção "FORMATO DA RESPOSTA", que na SPEC 093 F2 passou para o roteiro fixo do código. **Ainda não medido** | Só depois de publicar o código da F2 e de a medição passar ([roteiro](../spec-093-teste-manual.md), §9) |
| `base/` | 46 documentos da base de conhecimento | **Sim**, aba **Conhecimento** |
| `manifesto.json` | Ordem, etiquetas e público de cada documento | Usado pelo script |
| `ferramentas/carregar-base.mjs` | Carga em lote pela API de plataforma | Não |
| `ferramentas/exportar-casos.mjs` | Baixa em `.jsonl` as respostas aprovadas no console; o arquivo fica **fora** do repositório | Não |
| [`avaliacao-30-perguntas.md`](./avaliacao-30-perguntas.md) | 30 perguntas essenciais e 11 casos de segurança | Não |
| [`avaliacao/`](./avaliacao/) | Casos completos por área, conjunto reservado (`reservado.json`) e o registro da última medição do prompt | Não |
| [`ferramentas/medir/`](./ferramentas/medir/README.md) | Banco de medição do prompt fora do produto e verificador da base (`verificar-base.mjs`) | Não |
| [`matriz-de-cobertura.md`](./matriz-de-cobertura.md) | Tela ou recurso e o documento que o cobre | Não |
| [`PENDENCIAS.md`](./PENDENCIAS.md) | Perguntas que só o mantenedor responde | Não |
| `fontes/` | Evidência (arquivo e linha) de cada documento, regras de redação e bugs achados | **Nunca** |

Só o que está em `base/` e em `prompt/` pode ir ao console. `fontes/` traz caminhos de arquivo e detalhes internos.

## Como colocar no ar

### 1. Prompt

Aba **Prompt** → apague o que houver → cole o conteúdo inteiro de `prompt/prompt-sistema.txt` → **Salvar prompt**. Ele complementa o roteiro fixo que o código já injeta antes (só responder sobre o produto, não inventar, sinal de transferência, não revelar instruções). Trate o texto como público: não acrescente segredo nem endereço interno. Se quiser informar canal e horário de suporte, ponha num documento da base, não no prompt: endereço e telefone na resposta são mascarados ou descartam a resposta.

### 2. Configuração

| Campo | Valor recomendado | Por quê |
| --- | --- | --- |
| Provedor | `OpenRouter` | Já é o usado |
| Modelo | `anthropic/claude-haiku-5.5` (atual) ou `deepseek/deepseek-v4.1-flash` | Ver abaixo |
| Embeddings | `OpenRouter` | Sem eles a busca é só por palavras |
| Não deixar os provedores guardarem os prompts | ligado | Privacidade; confira com **Testar provedor** |
| Orçamento diário de tokens | `1000000` | Valor ratificado; cada conta usa no máximo 15% por dia |
| Ferramentas | as sete ligadas | O prompt manda diagnosticar a conta quando a pessoa relata um problema; sem elas, ele explica onde conferir na tela |

**Sobre o modelo.** `deepseek/deepseek-v4.1-flash` existe na OpenRouter, aceita ferramentas e o assistente já desliga o raciocínio dele. No catálogo público consultado em 2026-12-23 ele custava US$ 0,13 (entrada) e 0,59 (saída) por milhão de tokens, e o Haiku 5.5, US$ 0,10 e 0,50: o DeepSeek **não** sai mais barato na lista (há provedores e snapshots mais baratos, como `deepseek/deepseek-v4.1-flash-1214`). Na medição da SPEC 089 F0, feita com o DeepSeek V4 e não com o V4.1, o Haiku foi o único modelo barato que não inventou fato. Recomendação: mantenha o Haiku e compare os dois nas 41 perguntas antes de trocar; o desempate é a taxa de invenção, não o preço.

### 3. Base de conhecimento

Se os guias antigos (G-1 a G-9) já foram carregados, **desligue ou exclua** os nove depois: eles contradizem partes da base nova.

**Opção A, pelo script (recomendada para 46 documentos).** Precisa de uma chave de plataforma (`/admin/settings` → "Chaves de API da plataforma") com `platform:assistant:read` e `platform:assistant:content`. Antes de criar, leia o [roteiro §7](../roteiro-configuracao-assistente.md): ele recomenda não usar chave de escrita sem necessidade e exige conferir a correção F4B-1 em produção. Revogue a chave depois da carga. Na raiz do repositório, no PowerShell:

```powershell
$env:ZAPCRM_URL = "https://SEU-ENDERECO"
```

```powershell
$env:ZAPCRM_PLATFORM_KEY = Read-Host "Chave de plataforma"
```

```powershell
node docs/assistente-base/ferramentas/carregar-base.mjs
```

A linha acima só **simula** e mostra o que seria criado ou atualizado. Para gravar:

```powershell
node docs/assistente-base/ferramentas/carregar-base.mjs --aplicar
```

O script casa cada arquivo com o documento de mesmo título, atualiza o que mudou e **nunca apaga**. Leva alguns minutos, por causa do limite de chamadas. Sem as variáveis, só lista o manifesto.

**Opção B, pelo console.** Aba **Conhecimento** → **Enviar arquivo**, um arquivo de `base/` por vez: deixe o **Título** vazio (vale o `#` da primeira linha), copie as **Etiquetas** da tabela abaixo e deixe **Público** em **Todos os planos**. Não use **Adicionar perguntas e respostas** para os arquivos `faq-*`: eles já estão no formato certo para envio como arquivo.

**Público: todos os planos, em todos.** Um documento restrito deixaria sem resposta justamente a conta cujo plano não tem o recurso.

### 4. Conferir

1. Todos os documentos em **Pronto**. Se ficar muito tempo em **Aguardando**, confira o agendador (roteiro §4.3).
2. **Testar recuperação** com as perguntas da [avaliação](./avaliacao-30-perguntas.md) e depois as mesmas no widget.

## Ordem, título e etiquetas

Método para todos: arquivo Markdown (**Enviar arquivo** ou script). Público: **Todos os planos**.

| Ordem | Arquivo em `base/` | Título | Etiquetas |
| --: | --- | --- | --- |
| 1 | 01-visao-geral-e-menu.md | Visão geral do ZAP CRM BR e o menu | visao-geral, menu, navegacao, o-que-nao-faz, canais |
| 2 | 02-primeiros-passos.md | Primeiros passos: cadastro, login e configuração inicial | cadastro, login, senha, primeiros-passos, convite |
| 3 | 03-painel-inicial-e-atividades.md | Painel inicial e tela de Atividades | painel, metricas, graficos, atividades, auditoria |
| 4 | 04-configuracoes-gerais.md | Configurações: perfil, senha, aparência, idioma e mais | configuracoes, perfil, senha, aparencia, idioma, moeda, respostas-rapidas |
| 5 | 05-notificacoes.md | Notificações, avisos, e-mails e presença da equipe | notificacoes, avisos, email, presenca, webhook |
| 6 | 06-privacidade-e-seguranca.md | Privacidade, segurança e LGPD no ZAP CRM BR | privacidade, seguranca, lgpd, dados, papeis |
| 7 | 07-glossario.md | Glossário: o que significa cada termo | glossario, termos, sinonimos, conceitos, vocabulario |
| 8 | 10-caixa-de-entrada-conversas.md | Caixa de entrada: conversas, abas e filtros | caixa de entrada, conversas, atendimento, filtros, contatos |
| 9 | 11-caixa-de-entrada-mensagens.md | Caixa de entrada: enviar e gerenciar mensagens | caixa de entrada, mensagens, anexos, audio, apagar, exportar, ia |
| 10 | 12-janela-24h-e-reengajamento.md | Janela de 24 horas e reengajamento | janela de 24 horas, template, reengajamento, canais, automacoes |
| 11 | 13-atribuicao-e-quadro.md | Atribuição de conversas e quadro do time | atribuicao, fila, quadro, transferencia, ia, supervisao |
| 12 | 20-contatos-cadastro-etiquetas-campos.md | Contatos: cadastro, etiquetas e campos | contatos, etiquetas, campos personalizados, consentimento, excluir contato |
| 13 | 21-importar-e-exportar-contatos.md | Importar e exportar contatos | importar contatos, exportar contatos, planilha, csv, google planilhas |
| 14 | 22-telefone-brasileiro-e-checagem-de-numeros.md | Telefone brasileiro e verificação de números | telefone, ddd, nono digito, numero invalido, verificar whatsapp |
| 15 | 23-area-do-contato.md | Área do contato: acesso do seu cliente | area do contato, portal do cliente, codigo de acesso, palavra-chave senha |
| 16 | 24-funis-e-negocios.md | Funis de vendas e negócios (Kanban) | funil de vendas, negocios, kanban, moeda, ganho e perdido |
| 17 | 25-formularios-de-captacao.md | Formulários de captação de leads | formularios, captacao de leads, link e qr code, respostas, incorporar no site |
| 18 | 30-whatsapp-oficial.md | WhatsApp oficial: conectar e gerenciar números | whatsapp oficial, cloud api, webhook, credenciais, numeros |
| 19 | 31-whatsapp-qrcode.md | WhatsApp QRCode: conectar, reconectar e limites | whatsapp qrcode, instancia, pareamento, envio frio, canal nao oficial |
| 20 | 32-templates.md | Templates: modelos de mensagem do WhatsApp oficial | templates, modelo de mensagem, aprovacao meta, categorias, variaveis |
| 21 | 33-limites-e-cobranca-da-meta.md | Limites e cobrança da Meta no WhatsApp oficial | cobranca meta, limite de envio, tier, erros meta, 131042 |
| 22 | 40-disparos-criar-e-audiencia.md | Disparos: criar campanha e escolher a audiência | disparos, campanha, audiencia, planilha, triagem |
| 23 | 41-disparos-agendar-status-e-erros.md | Disparos: agendar, status, relatório e erros | disparos, agendamento, status, erros meta, relatorio |
| 24 | 42-disparos-teste-ab-e-rascunho.md | Disparos: teste A/B e rascunho | disparos, teste a/b, rascunho, editar campanha |
| 25 | 43-automacoes.md | Automações: gatilhos, passos, condições e registros | automacoes, gatilhos, condicoes, janela de 24h, registros |
| 26 | 44-fluxos.md | Fluxos: construtor visual de conversas com botões | fluxos, chatbot, botoes, menu, transferencia |
| 27 | 45-agendamentos-que-nao-disparam.md | Agendamentos que não disparam: como diagnosticar | agendamento, nao disparou, automacao, aguardar, janela de 24h |
| 28 | 50-agentes-de-ia-configurar.md | Agentes de IA: configurar e usar | agente de ia, resposta automatica, chave de api, rascunho, playground |
| 29 | 51-base-de-conhecimento-da-conta.md | Base de conhecimento do agente de IA da conta | base de conhecimento, documentos, indexacao, embeddings, perguntas e respostas |
| 30 | 52-ferramentas-e-ajuste-do-agente.md | Ferramentas e ajuste do agente de IA | ferramentas do agente, ferramentas http, ajuste, exemplos, avaliacao |
| 31 | 53-webhooks.md | Webhooks de saída e de entrada | webhooks, integracao, repetidor da meta, webhook de entrada, log de webhook |
| 32 | 54-api-publica.md | API pública para integrações | api publica, chave de api, permissoes, limites de requisicao, integracao |
| 33 | 55-mcp-e-n8n.md | MCP da conta e integração com n8n | mcp, claude desktop, n8n, integracao, automacao externa |
| 34 | 60-equipe-e-papeis.md | Equipe, papéis e convites | equipe, membros, papeis, convite, permissoes |
| 35 | 61-planos-cotas-e-vencimento.md | Planos, cotas, vencimento e pagamento | plano, cota, limite, pagamento, vencimento |
| 36 | 62-conta-bloqueada-ou-suspensa.md | Conta bloqueada, suspensa ou login recusado | bloqueio, acesso suspenso, suspenso, login, suporte |
| 37 | 63-excluir-conta-e-dados.md | Excluir a conta, exportar dados e sair | excluir conta, exportar, apagar dados, sair, lgpd |
| 38 | 64-o-assistente-virtual.md | O Assistente virtual do ZAP CRM BR | assistente, ajuda, suporte, privacidade, limites |
| 39 | 65-suporte.md | Suporte do ZAP CRM BR: como pedir ajuda | suporte, atendimento, chamado, ajuda |
| 40 | faq-caixa-de-entrada.md | Dúvidas comuns sobre a Caixa de entrada | perguntas frequentes, caixa de entrada, atendimento, janela de 24 horas, atribuicao |
| 41 | faq-canais-e-templates.md | Perguntas frequentes: WhatsApp e templates | perguntas frequentes, whatsapp, qrcode, templates, meta |
| 42 | faq-contatos-e-funis.md | Perguntas frequentes sobre contatos e funis | contatos, funil, formularios, area do contato, perguntas frequentes |
| 43 | faq-disparos-e-automacoes.md | Perguntas sobre disparos, automações e fluxos | perguntas frequentes, disparos, automacoes, fluxos |
| 44 | faq-equipe-e-planos.md | Perguntas frequentes sobre equipe, plano e acesso | equipe, plano, acesso, perguntas frequentes |
| 45 | faq-ia-e-integracoes.md | Perguntas sobre agente de IA e integrações | perguntas frequentes, agente de ia, api, webhooks, n8n, mcp |
| 46 | faq-primeiros-passos.md | Perguntas frequentes: começo, telas gerais e ajustes | faq, primeiros-passos, login, senha, painel |

## Como o assistente usa a base

- Cada documento é cortado em trechos nos títulos `##`; o trecho leva o prefixo "título do documento › título da seção". Por isso cada seção se explica sozinha.
- Até 10 trechos entram em cada pergunta (eram 5 até a SPEC 093 F4); a busca mistura sentido (limiar 0,55) e palavras. A consulta usa as últimas 3 mensagens da pessoa.
- A tela mostra texto puro e, em "Fontes", os títulos dos documentos usados (o cliente vê os títulos).
- Resposta com algo que pareça endereço de site, e que não esteja no prompt do turno nem tenha sido escrito pela própria pessoa, é descartada e vira encaminhamento ao suporte. Nome de arquivo com extensão comum (CSV, planilha, PDF, imagem) passa, e uma frase colada na seguinte ganha o espaço que faltava.
- Telefone, e-mail, CPF e números longos saem mascarados. Datas no formato ano-mês-dia e o código de erro da Meta seguido de uma quantidade passam.
- Cada pessoa: 10 mensagens por minuto e 40 por dia, além da cota mensal do plano e do teto diário de tokens por conta.

## Manutenção

Quando um rótulo, limite ou comportamento mudar, mude o documento de `base/` junto (a mudança em `messages/pt-BR.json` é o gatilho mais comum), siga [`fontes/como-escrever.md`](./fontes/como-escrever.md) e rode o script de novo. Os bugs listados em [`fontes/bugs-encontrados.md`](./fontes/bugs-encontrados.md) muitos têm texto correspondente na base: ao corrigir um, atualize o documento.
