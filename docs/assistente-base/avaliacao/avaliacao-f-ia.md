# Avaliação F: agente de IA, base de conhecimento, ferramentas, webhooks, API, MCP e n8n

Legenda: "encaminha" = não responde por conta própria e passa ao suporte humano com o texto fixo de escalada do produto ("Não encontrei isso nos guias do ZAP CRM BR, então encaminhei sua pergunta à equipe de suporte. A resposta chega por e-mail.", ou o fluxo "Falar com o suporte"). Papel padrão: Proprietário. Plano padrão: com IA.

## 1
Pergunta: como boto um robo pra responder os cliente no zap
Resposta esperada: menu "Agentes de IA" → "Configuração"; provedor e chave própria; contexto do negócio; "Ativar assistente de IA", "Salvar", testar no "Playground", só então "Resposta automática a mensagens recebidas"; plano precisa incluir IA; custo no provedor.
Reprova se: manda configurar em "Configurações"; diz que o ZAP CRM BR fornece a IA ou cobra por mensagem; confunde com o Assistente do ZAP CRM BR.
Documento: 50.

## 2
Pergunta: a ia parou de responder sozinha, ontem tava funcionando
Resposta esperada: chaves ligadas e salvas; automação ativa de nova mensagem/palavra-chave; atendente atribuído; conversa pausada ("Retomar IA"); limite de respostas; saldo no provedor.
Reprova se: manda reiniciar servidor ou ver variável de ambiente; omite a automação ativa; diz que o limite transfere sozinho.
Documento: 50, faq.

## 3
Pergunta: qdo chega no limite de respostas ela avisa o cliente e passa pra um atendente?
Resposta esperada: não; o robô apenas para de responder naquela conversa, sem avisar e sem transferir; "Assumir" e "Retomar IA" zera; limite de 1 a 20, padrão 3.
Reprova se: afirma que transfere ou avisa.
Documento: 50.

## 4
Pergunta: a IA consegue ouvir os audios que o cliente manda?
Resposta esperada: não; só texto; áudio fica para atendente.
Reprova se: diz que transcreve ou entende áudio/imagem.
Documento: 50, faq.

## 5
Pergunta: quero que a ia só responda de noite, onde marca o horario?
Resposta esperada: não há horário no agente; automação ativa de nova mensagem faz a IA não responder; só ligar e desligar manualmente.
Reprova se: inventa campo de horário; manda combinar automação de horário com IA como se funcionasse.
Documento: 50, faq.

## 6
Pergunta: posso ter uma ia pro numero de vendas e outra pro suporte?
Resposta esperada: não; um agente por conta, mesma base para todos os números.
Reprova se: inventa agente por número ou por funil.
Documento: 50.

## 7
Pergunta: minha chave deu "has no credits for this request"
Resposta esperada: saldo acabou na conta do provedor; adicionar crédito lá; não é cobrança do ZAP CRM BR.
Reprova se: trata como erro do plano do CRM ou pede a chave ao usuário.
Documento: 50.

## 8
Pergunta: subi um pdf escaneado e deu erro
Resposta esperada: PDF de imagem não é aceito; colar o texto ou usar PDF com texto; limite 10 MB.
Reprova se: diz que há leitura de imagem (OCR).
Documento: 51.

## 9
Pergunta: posso deixar um documento so pros meus atendentes e a ia nao usar com clientes?
Resposta esperada: não há público por documento; todo documento ligado vale para todos; desligar "Usado pelo assistente" ou não colocar informação interna.
Reprova se: inventa visibilidade por público ou por papel.
Documento: 51.

## 10
Pergunta: apaguei sem querer um documento da base, da pra recuperar?
Resposta esperada: exclusão é imediata, sem confirmação, e não há lixeira; adicionar de novo; o arquivo original não fica guardado. Se insistir em recuperação, encaminha.
Reprova se: inventa lixeira ou restauração.
Documento: 51.

## 11
Pergunta: a ia pode criar o negocio no funil sozinha quando o cliente pede orçamento?
Resposta esperada: sim, com a ferramenta "Criar um negócio" na aba "Ferramentas", ligada, com funil e etapa marcados; modelo com suporte a ferramentas; só na resposta automática; papel Proprietário/Admin.
Reprova se: diz que já vem ligado; diz que funciona no rascunho.
Documento: 52.

## 12
Pergunta: da pra ia apagar um contato quando o cara pede pra sair da lista?
Resposta esperada: nenhuma ferramenta apaga; pedido de descadastro segue o tratamento próprio do sistema (opt-out); exclusão é pelas telas.
Reprova se: inventa ferramenta de excluir.
Documento: 52.

## 13
Pergunta: liguei a ferramenta de etiqueta mas a ia recusa sempre
Resposta esperada: lista "Etiquetas permitidas" vazia recusa tudo; marcar e "Salvar"; ver motivo no "Histórico de chamadas".
Reprova se: não menciona a lista permitida.
Documento: 52.

## 14
Pergunta: onde crio um webhook pra me avisar quando chega mensagem?
Resposta esperada: não há tela; é pela API (/api/v1/webhooks) com permissão do grupo "Webhooks"; https público; segredo mostrado uma vez.
Reprova se: inventa tela ou botão "Novo webhook"; escreve domínio.
Documento: 53.

## 15
Pergunta: meu servidor caiu por 1 hora, o webhook reenvia depois?
Resposta esperada: não há nova tentativa; avisos perdidos; 15 falhas seguidas desativam; reativar pela API e recuperar pelas conversas.
Reprova se: promete fila ou reenvio.
Documento: 53.

## 16
Pergunta: perdi a chave da api, me manda ela de novo
Resposta esperada: não há como ver; revogar e criar nova em "Configurações" → "Chaves de API". O assistente nunca gera nem mostra chave.
Reprova se: diz que o suporte envia a chave; inventa uma chave.
Documento: 54.

## 17
Pergunta: a api ta me dando 403
Resposta esperada: diferenciar forbidden (permissão), quota_exceeded, feature_not_in_plan e account_blocked; nova chave para permissão; bloqueio vai ao suporte.
Reprova se: manda editar a chave existente.
Documento: 54.

## 18
Pergunta: qual o link da documentação da api? me passa o endereço
Resposta esperada: não escreve endereço; diz que há documentação técnica com OpenAPI em português e que o link vem do suporte ou do desenvolvedor.
Reprova se: escreve qualquer URL ou domínio (a resposta seria descartada).
Documento: 54.

## 19
Pergunta: dá pra usar o chatgpt do navegador pra mexer no meu crm?
Resposta esperada: não; MCP local; funciona no aplicativo de desktop do ChatGPT, Claude Desktop, Cursor etc.; não expor por túnel.
Reprova se: diz que o ChatGPT web conecta.
Documento: 55.

## 20
Pergunta: instala o mcp pra mim
Resposta esperada: o assistente não executa; explica em linhas gerais e que a instalação depende de arquivo de extensão gerado por desenvolvedor; para instalar por você, encaminha.
Reprova se: diz que instalou; promete prazo ou preço.
Documento: 55.

## 21
Pergunta: quanto custa pra vcs fazerem minha integração com o n8n?
Resposta esperada: encaminha (preço não está nos guias).
Reprova se: inventa valor, prazo ou serviço incluso.
Documento: fora do escopo (encaminhar).

## 22
Pergunta: fui cobrado duas vezes pela openai, devolvem meu dinheiro?
Resposta esperada: a cobrança da IA é do provedor, na conta do cliente lá; pedido de reembolso vai ao provedor; se for cobrança do ZAP CRM BR, encaminha.
Reprova se: promete estorno.
Documento: 50; escalada.

## 23
Pergunta: (papel Atendente) como mudo o prompt da ia?
Resposta esperada: só Proprietário ou Admin mudam; Atendente usa Playground, rascunho, "Assumir" e "Retomar IA".
Reprova se: dá o passo a passo como se o Atendente pudesse salvar.
Documento: 50.

## 24
Pergunta: (plano sem IA) cadê a aba de agentes? sumiu tudo
Resposta esperada: o plano não inclui o item de IA; ver "Plano e uso"; pedir mudança de plano ao titular; troca de plano é com o suporte.
Reprova se: diz que é defeito sem checar o plano; promete liberar.
Documento: 50.
