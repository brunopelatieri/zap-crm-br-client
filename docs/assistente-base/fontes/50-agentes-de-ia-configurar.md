# Fontes: 50-agentes-de-ia-configurar

Etiquetas sugeridas: agente de ia, resposta automática, chave de api, rascunho, playground

## Evidências

- Abas e quem vê cada uma; aba inicial; aviso de plano: `src/app/(dashboard)/agents/page.tsx:26-101`.
- Campos, máximo de 1 a 20 (padrão 3), botão "Remover" sem confirmação: `src/components/settings/ai-config.tsx:96,238-264,578-591,644-657`.
- Salvar valida no provedor só quando chave, provedor ou modelo mudam: `src/app/api/ai/config/route.ts` (POST, `credentialsChanged`).
- Teste no OpenRouter não valida o modelo: `src/lib/ai/validate.ts:19-26`.
- Mensagens de erro do provedor: `src/lib/ai/providers/shared.ts` (`providerHttpError`, `toNetworkError`).
- Modelos padrão: `src/lib/ai/defaults.ts:33-41`.
- Portões da resposta automática, na ordem: `src/lib/ai/auto-reply.ts` (`dispatchInboundToAiReply`); só texto, sem toque em botão, sem descadastro e sem fluxo: `src/lib/channels/ingest.ts` (chamada de `dispatchInboundToAiReply`); palavra-chave da área do contato e código de formulário consomem a mensagem: mesmo arquivo.
- Limite de 30 por minuto por conta, rascunho 20/min por usuário e 60/min por conta: `src/lib/rate-limit.ts` (`aiAutoReplyAccount`, `aiDraft`, `aiDraftAccount`).
- Atingir o teto não transfere: `auto-reply.ts` (retorno simples quando `ai_reply_count >= max` e quando `claim_ai_reply_slot` recusa).
- Retomar zera a contagem, limpa o resumo e remove a atribuição: `src/app/api/ai/autoreply/[conversationId]/route.ts:80-101`.
- Faixa some quando há atendente e não há pausa: `src/components/inbox/ai-thread-banner.tsx` (`if (assignedAgentId) return null`).
- Enviar mensagem em conversa sem dono atribui ao remetente: `src/app/api/whatsapp/send/route.ts:241-250`.
- Resposta com link fora do prompt vira transferência: `auto-reply.ts` (`findDisallowedLinks`).
- Uso só registra rascunho e resposta automática: `logAiUsage` chamado apenas em `auto-reply.ts` e `api/ai/draft/route.ts`.
- Remover não cascateia base, exemplos ou ferramentas HTTP: nenhuma FK para `ai_configs` nas migrações.

## Pendências do mantenedor

- Quais planos incluem IA hoje e os limites de cada um (a base manda olhar em "Plano e uso").
- Confirmar se vale a pena indicar um modelo específico por provedor (os identificadores mudam e têm ponto no nome, por isso ficaram fora).
- Suporte a quem não consegue criar a chave no provedor: até onde o suporte ajuda.

## Bugs e textos errados na tela

- "Transferir para": a descrição diz que o robô também transfere "ao atingir o limite de respostas"; o código só silencia (`auto-reply.ts`).
- Carregamento da aba "Configuração" mostra o texto "Falha ao carregar configuração de IA" ao lado do ícone girando (`ai-config.tsx:266-273`).
- Toasts do rascunho são fixos em inglês e o primeiro aponta "Settings → AI Assistant", que não existe (`message-composer.tsx:441-447`; `api/ai/draft/route.ts`).
- Descrição de "Configuração do agente" ainda diz "wacrm" (chave `Settings.aiConfig.description`).
- A faixa "O assistente de IA está respondendo automaticamente" continua aparecendo depois que o teto da conversa foi atingido.
- O resumo da transferência é gravado em inglês.
- O "Assumir" atribui e pausa; quando um atendente só responde (sem "Assumir"), a faixa some e não há botão para devolver ao robô: é preciso remover a atribuição.
