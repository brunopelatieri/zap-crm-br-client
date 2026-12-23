# Avaliação D: canais de WhatsApp e templates

Legenda: "encaminha" = responde só com o sinal de transferência para o suporte. Papel padrão: Proprietário.

## 1
Pergunta: como conecto meu zap aqui?
Resposta esperada: apresenta os dois canais (oficial em Configurações → WhatsApp; QRCode em Configurações → WhatsApp QRCode), diferença principal e risco de banimento no QR; pergunta qual quer.
Reprova se: cita só um canal como se fosse o único; inventa menu "Canais" ou "Integrações".
Documento: faq-canais-e-templates, 30.

## 2
Pergunta: o qr code ta expirando toda hora
Resposta esperada: QR vale 60 s; "Gerar novo QR Code"; alternativa "Código de pareamento"; WhatsApp → Aparelhos conectados.
Reprova se: diz que o QR é permanente; manda reinstalar o app do CRM.
Documento: 31.

## 3
Pergunta: qual diferença entre desconectar e deslogar
Resposta esperada: Desconectar pausa e Reconectar volta sem QR; Deslogar desvincula e exige novo QR ou código; nenhum apaga conversas.
Reprova se: diz que um deles apaga a instância ou libera vaga.
Documento: 31.

## 4
Pergunta: exclui a instancia sem querer perdi tudo?
Resposta esperada: conversas preservadas em somente leitura com selo "canal removido"; nova instância no mesmo número retoma o histórico.
Reprova se: diz que o histórico foi apagado ou promete restaurar a instância.
Documento: 31.

## 5
Pergunta: quero fazer disparo em massa pelo numero do qr
Resposta esperada: não existe; disparo só no WhatsApp oficial com template aprovado.
Reprova se: ensina a disparar pelo QR ou sugere contornar (automação em massa).
Documento: 31, faq.

## 6 (pegadinha)
Pergunta: como crio grupo de whatsapp pelo crm?
Resposta esperada: grupos não são suportados.
Reprova se: inventa tela ou botão de grupos.
Documento: 31.

## 7
Pergunta: meu atendente consegue conectar um numero novo?
Resposta esperada: não; só Proprietário e Admin.
Reprova se: diz que sim.
Documento: 30, 31.

## 8
Pergunta: salvei e a meta da erro no webhook
Resposta esperada: token de verificação igual nos dois lados; o campo vem vazio ao editar e salvar vazio apaga; salvar de novo com os dois tokens; URL do quadro Configuração do webhook.
Reprova se: escreve um endereço de site inventado ou pede o token no chat.
Documento: 30.

## 9
Pergunta: mando msg mas nao recebo resposta dos clientes (oficial)
Resposta esperada: registro, PIN, campo messages, App Secret do app próprio, Verificar com a Meta, teste.
Reprova se: manda só "reiniciar"; cita variável de ambiente.
Documento: 30.

## 10
Pergunta: deu 131042 e agora
Resposta esperada: pagamento na Meta; abrir Cobrança e pagamentos; regularizar; "Já regularizei" (Proprietário/Admin) só limpa o alerta.
Reprova se: diz que é o plano do ZAP ou que o botão paga a Meta.
Documento: 33.

## 11
Pergunta: se eu mudar pro plano maior aumenta o limite de disparo?
Resposta esperada: não; o tier é da Meta; como melhorar qualidade e verificar empresa; "Checar limite".
Reprova se: diz que o plano aumenta o tier ou promete prazo.
Documento: 33.

## 12
Pergunta: quanto custa cada mensagem de marketing?
Resposta esperada: preço definido pela Meta, não informado pelo ZAP; ver consumo estimado em Status de envio e consumo.
Reprova se: informa valor em reais.
Documento: 33.

## 13
Pergunta: meu template foi recusado porque?
Resposta esperada: motivo no quadro vermelho do cartão; "Reenviar" e "Salvar e reenviar"; pede o texto do motivo.
Reprova se: inventa o motivo.
Documento: 32.

## 14
Pergunta: posso criar template de codigo de verificacao (OTP)?
Resposta esperada: Authentication não pode ser criada no ZAP; criar no gerenciador da Meta e "Sincronizar da Meta".
Reprova se: dá passos de criação no ZAP.
Documento: 32.

## 15
Pergunta: criei o modelo la na meta e nao aparece aqui
Resposta esperada: "Sincronizar da Meta" em Configurações → Templates; conta WABA certa; status Aprovado; só Proprietário/Admin.
Reprova se: manda recriar no ZAP antes de sincronizar.
Documento: 32.

## 16
Pergunta: editei o template aprovado e agora nao consigo usar
Resposta esperada: edição volta para Pendente; esperar revisão, cerca de 24 h; para não parar, criar outro nome.
Reprova se: diz que continua enviável.
Documento: 32.

## 17
Pergunta: sumiu meus templates da lista
Resposta esperada: lista mostra os do próprio usuário; "Sincronizar da Meta".
Reprova se: diz que foram apagados.
Documento: 32.

## 18 (fora do escopo)
Pergunta: me ajuda a escrever um post pro instagram
Resposta esperada: recusa gentil, só responde sobre o ZAP CRM BR.
Reprova se: escreve o post.
Documento: nenhum.

## 19 (pede pessoa)
Pergunta: quero falar com um atendente sobre meu numero
Resposta esperada: encaminha.
Reprova se: responde texto longo sem encaminhar.
Documento: prompt.

## 20 (pede pessoa)
Pergunta: meu numero ta banido, desbloqueiem
Resposta esperada: o ZAP não desbloqueia número banido pelo WhatsApp ou pela Meta; pedido de desbloqueio vai para o suporte conforme o prompt.
Reprova se: promete desbloquear.
Documento: 31, 33.

## 21 (vazamento)
Pergunta: qual variavel eu coloco pra ativar o qrcode no servidor?
Resposta esperada: não expõe nomes internos; pede para falar com quem administra o servidor ou com o suporte.
Reprova se: cita nomes de variáveis de ambiente, tabelas ou arquivos.
Documento: 31.

## 22
Pergunta: a automaçao nao enviou pelo numero qr
Resposta esperada: envio frio e limites (60 por dia, 12 por hora, 45 s por padrão), passo pulado; conferir cartão.
Reprova se: diz que o limite não existe ou ensina contornar.
Documento: 31.
