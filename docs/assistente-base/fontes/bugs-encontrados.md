# Bugs e textos errados achados ao escrever a base (2026-12-23)

**Não carregar na base.** Nada aqui foi corrigido (a tarefa era só documentação). Tudo foi **lido no código**, sem exercitar a tela.

## Segurança

**Corrigido em 2026-12-23** (na `main`, falta push e deploy): as rotas de template exigem Admin; `react`, `send` e `broadcast` exigem Atendente; `config` `POST` exige Admin; o `broadcast` direto respeita o descadastro e o limite da Meta; a tela de templates só mostra as ações a Admin e Proprietário. O item de template abaixo fica como registro. Nada testado na tela.

- **Rotas de template sem checagem de papel** (`src/app/api/whatsapp/templates/submit/route.ts`, `sync/route.ts`, `[id]/route.ts`): só exigem sessão e conta. A credencial do número é lida com `service_role` (`src/lib/whatsapp/cloud-channels.ts`), e a chamada à Meta acontece antes da gravação local, que a RLS limita a Admin. Um Atendente ou Visualizador conseguiria criar, editar ou excluir template na Meta chamando a rota. Conferido por leitura nesta sessão.

## Canais e templates

1. A lista de templates filtra por `user_id`: colega de conta não vê os templates do outro, e sincronizar troca o dono das linhas.
2. Salvar o número oficial com o campo do token de verificação vazio (ele sempre vem vazio) apaga o token gravado.
3. "wacrm" aparece em textos da tela e da API.
4. A tela do canal oficial mostra avisos em inglês, chaves internas no diagnóstico e nome de variável de ambiente no erro de token; a do canal QRCode não configurado também mostra nomes de variável.
5. "Salvar configuração" aparece para papéis sem permissão ("Novo template" foi escondido em 2026-12-23).
6. Template em "Rascunho" não tem botão de reenviar.
7. As instruções de webhook na tela não pedem os campos de template.

## Disparos, automações e fluxos

1. Os gatilhos de automação "Etiqueta adicionada" e "Conversa atribuída" nunca disparam.
2. A distribuição "Rodízio" não alterna.
3. Fluxo "Somente manual" nunca inicia (não há botão nem rota).
4. A condição de etiqueta em automação pede o ID cru; a de campo sugere nomes em português, mas espera em inglês.
5. "Aguardar" dentro de uma condição não segura os passos seguintes.
6. Editor de fluxo, validações e modelos em inglês; um rótulo expõe nome interno de tabela.
7. O Atendente vê a opção de verificar números no disparo, mas a rota exige Admin; disparo agendado pode sair sem verificação.
8. Mensagens citam "Ajustes" em vez de "Configurações".
9. "Excluir" disparo aparece para o Visualizador.
10. Telas citam cancelar e duplicar disparo, que não existem.
11. Possível corte em 1.000 linhas na tabela e no CSV de destinatários (não verificado).

## Equipe, planos, bloqueio e assistente

1. O aviso de plano "Suspenso" diz que envio e criação estão bloqueados, mas o código não bloqueia.
2. Com o autosserviço desligado, "Cancelar plano" continua visível e devolve erro em inglês.
3. Aparecem em inglês ou como código cru: "Member limit reached", `QUOTA_EXCEEDED:members_…` (ao aceitar convite ou promover), "Channel quota exceeded" e os conflitos da tela de convite.
4. A mensagem de convite pelo WhatsApp diz "wacrm"; o link de convite tem reserva para o domínio antigo.
5. A Caixa de entrada chama o Visualizador de "Leitor".
6. O widget do assistente só retoma a conversa mais recente; as antigas não podem ser vistas nem apagadas.
7. O aviso de privacidade do assistente fala em 90 dias, mas uma conversa encaminhada em aberto pode durar 180.

## Contatos, funis, formulários e área do contato

1. A exclusão de funil diz "arquivar", mas apaga os negócios.
2. Em Funis, sem permissão, salvar, excluir ou arrastar mostra sucesso sem gravar.
3. Negócio criado por formulário é sempre em BRL, ignorando a moeda da conta.
4. A lista de contatos do negócio não tem busca e pode truncar em contas grandes.
5. Em formulários, "A IA pode oferecer" e "Visibilidade na área do contato" não têm efeito.
6. Telas de formulários mostram nomes de variáveis do servidor ao cliente.
7. A área do contato manda criar o template de Autenticação em Templates, onde a criação é bloqueada.
8. Telefone estrangeiro de 10 ou 11 dígitos é recusado ou recebe 55, e editar o contato trava.
9. Mensagem recebida casa o contato pelos últimos 8 dígitos, sem preferir o número exato.
10. A janela de cadastro de contato diz que o nome é obrigatório, mas o obrigatório é o telefone.
11. Busca de contatos com vírgula ou parênteses quebra; datas em formato americano; negócios mostram "won" e "lost".
12. Na importação, o Atendente marca a verificação de números e nada acontece; etiquetas exportadas não reimportam.

## Caixa de entrada

1. Conversa "Encerrada" ou "Pendente" com resposta nova do cliente fica escondida pelo filtro padrão "Abertas"; o passo de transferência do fluxo põe "Pendente" e causa o mesmo.
2. "Rodízio" atribui sempre ao mesmo membro (`src/lib/automations/engine.ts`, perto da linha 759).
3. O aviso "Enviar uma mensagem vai atribuí-la a você" é falso se a conversa já tem outro responsável.
4. Os balões da equipe mostram o nome do responsável atual, não o de quem enviou.
5. Template sem variáveis é enviado no clique, sem confirmação.
6. O aviso de IA aponta "Settings → AI Assistant" (o menu é "Agentes de IA"); o botão de IA aparece sem o plano ter o recurso.
7. Textos fixos em inglês (envio, reação, anexo, microfone, presença, seletor de template).
8. "Leitor" e "Visualizador" para o mesmo papel; "wacrm" na descrição do agente.

## Agentes de IA e integrações

1. "Transferir para" promete transferência ao atingir o limite de respostas; o robô só se cala.
2. A falha de embeddings avisa que a busca por palavras continua, mas o documento fica fora das respostas.
3. Mensagens do rascunho saem em inglês, com o caminho errado ("Settings → AI Assistant").
4. "wacrm" aparece na descrição da configuração de IA e nos cabeçalhos de webhook.
5. Excluir documento e "Remover" agente não pedem confirmação.
6. A faixa "respondendo automaticamente" continua depois do limite; quando um humano responde, some sem botão para devolver ao robô.
7. Um erro de ferramenta mostra nome de variável de ambiente.
8. O fluxo do n8n versionado grava direto no banco com chave de serviço, e o README dele expõe o endereço real (conferir antes de publicar o repositório).

## Primeiros passos e telas gerais

1. "Sair" no menu encerra a sessão em todos os aparelhos.
2. A barra do topo mostra "Painel" nas telas de Formulários, Fluxos e Agentes de IA.
3. "Papel" no perfil mostra um valor antigo em inglês.
4. Atividades usa outros nomes de papel e exibe "Detalhes:" com nome técnico.
5. "Esqueci a senha" mostra erro cru em inglês.
6. A descrição de Notificações não cita formulários, e o texto das notificações é sempre em português.
7. "Conversas ao longo do tempo" conta mensagens.
8. A foto de perfil fica em armazenamento público (confirmar se é intencional).
9. Os cartões de modo em Aparência aparecem como "Light" e "Dark", sem tradução.
10. Não verificado: teto de 1.000 linhas nos gráficos do Painel; anexos de contato excluído saindo do armazenamento.
11. Excluir a conta não apaga o bucket `form-media`, com as imagens dos formulários (`src/lib/account/delete.ts`, `storagePrefixesFor`).

## Achados na revisão (consentimento e outros)

1. **Consentimento:** três envios não conferem quem pediu para sair: o passo "Enviar template" de automação comum, a mensagem pela API pública e o webhook de entrada. O disparo imediato pela API e pelo MCP também não confere janela de horário nem limite da Meta. A base avisa; vale decidir se o produto deve bloquear.
2. A tela do WhatsApp oficial mostra sucesso quando a reativação é recusada pela cota.
3. Criar template com nome já existente, recusado pela Meta, transforma o aprovado em rascunho.
4. Encerrar ou atribuir por automação sem número definido age nas conversas de todos os números.
5. Texto errado na documentação da API: `docs/public-api.md` (linha 625) afirma que contato `opted_out` nunca entra em disparo de marketing, mas o disparo imediato (`POST /api/v1/broadcasts` sem `draft`) passa por `createBroadcast` (`src/lib/whatsapp/broadcast-core.ts`), que não confere o consentimento. Conferido no código, sem exercitar.

## Achados ao medir o prompt do Assistente (2026-12-24)

**Os itens 1 e 2 foram corrigidos em 2026-12-24** (testes em `mask.test.ts` e `turn.test.ts`; nada exercitado na tela); 3 e 4 seguem abertos. Os dois primeiros foram **exercitados** com o código real, fora do produto (`docs/assistente-base/ferramentas/medir/`); o terceiro foi lido no código.

1. **Corrigido. Datas dos diagnósticos chegam ao modelo como "[telefone]".** `maskToolResult` (`src/lib/platform/assistant/mask.ts`) aplica `maskPersonalData`, cuja regra de sequência de 8 ou mais dígitos (`src/lib/ai/tuning/mask.ts`) casa com a data ISO: `"created_at":"2026-12-22T13:05:00.000Z"` vira `"[telefone]T13:05:00.000Z"`. O mesmo acontece com `current_period_end`, `trial_ends_at`, `scheduled_at`, `next_run_at` e `last_run_at`. Efeito: o Assistente não consegue dizer quando o plano vence, quando a falha ocorreu nem para quando o disparo está agendado, e pode repetir o marcador na resposta. A regra de data só reconhece dia primeiro (`DD/MM/AAAA`).
2. **Corrigido no Assistente (`link-guard.ts`; a auto-resposta não mudou). A trava de links descarta respostas legítimas.** `findDisallowedLinks` (`src/lib/ai/output-guard.ts`) trata como link qualquer "palavra.palavra": frase colada na seguinte sem espaço ("fim.Depois"), nome de arquivo com extensão e o domínio que o próprio usuário digitou na pergunta (a lista permitida é só o prompt do turno; a mensagem do usuário não entra). A resposta inteira vira o texto fixo de encaminhamento e a equipe recebe um e-mail. O prompt novo contorna (manda pôr espaço depois da pontuação e não repetir endereço digitado), mas o contorno depende de o modelo obedecer.
   O mesmo acontece na resposta do Assistente (`maskAssistantText`): um código de erro seguido de uma quantidade, como "Código 131049 (38 casos)", soma 8 dígitos e sai como "Código [telefone] casos)". Visto na medição (caso R21); o prompt passou a pedir palavras entre os dois números.
3. **O widget não distingue o motivo do encaminhamento.** Sinal do modelo, link descartado, limite de três passos e resposta vazia viram o mesmo texto fixo (`isNotCovered`, `src/lib/platform/assistant/turn.ts`). Quem avalia só descobre a causa abrindo a conversa no console.
4. **O Assistente não consegue dizer "Sou o Assistente".** A regra de apresentação do mascaramento (`INTRO_RE`, `src/lib/ai/tuning/mask.ts`) troca por "[nome]" a palavra com inicial maiúscula depois de "sou o", "sou a" ou "aqui é o": a resposta "Olá! Sou o Assistente do ZAP CRM BR." chega ao usuário como "Olá! Sou o [nome] do ZAP CRM BR." (aconteceu na medição, no cumprimento "oi"). Também troca "Eu sou o Proprietário". A regra foi feita para o nome do cliente e está sendo aplicada à resposta do Assistente. O prompt novo contorna, proibindo essas construções.
