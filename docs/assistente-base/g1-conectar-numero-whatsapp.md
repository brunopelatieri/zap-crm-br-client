# Conectar o número de WhatsApp (oficial e QRCode)

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

Conectar, editar, definir como padrão e remover um número são tarefas do **Proprietário** e do **Admin**. **Atendente** e **Visualizador** abrem a tela em Configurações, mas não conseguem salvar alterações: peça a um Admin.

## WhatsApp oficial ou WhatsApp QRCode: qual a diferença

Cada número conectado é um canal; os dois tipos são independentes.

- **WhatsApp oficial** (Configurações → WhatsApp): usa a API oficial do WhatsApp Business, da Meta. Aceita templates, botões, listas, janela de 24 horas e disparos em massa.
- **WhatsApp QRCode** (Configurações → WhatsApp QRCode): conecta um número escaneando um QR Code, com a tecnologia do WhatsApp Web. Não é homologado pela Meta: o número pode ser bloqueado ou banido a qualquer momento, sem aviso e sem recurso. Não use no número principal da empresa. Neste canal não existem templates, botões, listas nem disparo em massa.

## O que preparar na Meta antes de conectar o número oficial

Você precisa de um app do tipo "Empresa" na Meta com o produto WhatsApp (o quadro **Instruções de configuração**, na tela, explica). Separe:

- **ID do número de telefone** (um código da Meta, não o telefone) e **ID da conta do WhatsApp Business**;
- **Token de acesso permanente**, gerado em Configurações da empresa > Usuários do sistema;
- um **Token de verificação do webhook**: texto que você inventa e que deve ser igual aqui e na Meta;
- o **PIN de verificação em duas etapas** (6 dígitos), se o número for de produção. Números de teste da Meta não têm PIN.

## Conectar o número oficial, passo a passo

1. Abra Configurações → WhatsApp.
2. Preencha **ID do número de telefone**, **ID da conta do WhatsApp Business**, **Token de acesso permanente** e **Token de verificação do webhook**.
3. Preencha **App ID** e **App Secret** só se o token pertencer a um App da Meta diferente do padrão.
4. Digite o **PIN de verificação em duas etapas** (necessário para receber mensagens de um número de produção).
5. Clique em **Salvar configuração**. A Meta confere as credenciais antes de salvar.
6. No painel da Meta (WhatsApp > Configuração), em "Editar" no webhook, cole a **URL de callback do webhook** mostrada na tela, o mesmo token de verificação, e inscreva-se no campo "messages".
7. Clique em **Testar conexão com a API**. Aparece **Credenciais válidas**.

Se aparecer **Não registrado — a Meta não vai entregar eventos**, corrija o PIN e salve de novo; **Verificar com a Meta** mostra o que falhou.

## Conectar um número por QRCode

1. Abra Configurações → WhatsApp QRCode e clique em **Nova instância** (Proprietário e Admin).
2. Dê um **Rótulo** (ex.: Vendas) e clique em **Criar**.
3. Na janela **Conectar instância**, aba **QR Code**, abra no celular o WhatsApp → Aparelhos conectados e escaneie.
4. O QR vale **60 segundos** ("Expira em Ns"). Se aparecer "QR Code expirado", clique em **Gerar novo QR Code**.
5. Alternativa: aba **Código de pareamento**. Informe o telefone com DDI e DDD (ex.: 5511999999999), clique em **Gerar código de pareamento** e, no celular, use Aparelhos conectados → Conectar com número de telefone.
6. Ao conectar, a tela mostra "Instância conectada" e o status **Conectado**.

## Mais de um número: qual número responde

Cada número oficial tem a própria credencial: use **Conectar outro número**. A resposta sai pelo canal da conversa. **Definir como padrão** (Admin) escolhe o número usado quando nenhum outro é indicado. Em Disparos, o passo **Enviar por** escolhe o número. Um número de telefone só pode estar conectado em uma conta.

## O número oficial caiu ou parou de funcionar

O status é **Conectado**, **Desconectado**, **Conectando**, **Erro** ou **Desativado**. Clique em **Diagnosticar**: o resultado é "Conexão saudável.", "Conectado a {nome}." ou "Diagnóstico falhou — veja o detalhe do número para o motivo completo."

Causa comum: token expirado ou sem acesso ("Credencial sem acesso. Refaça o token deste número"). Gere um token novo na Meta, clique em **Editar** no número, digite o token de novo e clique em **Salvar configuração**.

## O número QRCode desconectou

1. Em Configurações → WhatsApp QRCode, o cartão mostra **Desconectado**.
2. Clique em **Reconectar**: retoma a sessão sem novo QR.
3. Se não voltar, clique em **Conectar** e escaneie um QR novo.

**Desconectar** pausa a sessão. **Deslogar** desvincula o aparelho: só um novo QR ou código reconecta.

## Remover um número

- **Oficial:** lixeira "Remover {nome}" (com mais de um número) ou **Redefinir configuração**. Com histórico de conversas, as credenciais são apagadas e o número fica **Desativado**, com o histórico preservado; sem histórico, é excluído. Conectar o mesmo número depois o reativa.
- **QRCode:** **Excluir**, digitando o nome da instância. As conversas ficam somente leitura, com o selo "canal removido".

## Pagamento pendente na Meta (erro 131042)

A Meta recusou um envio por problema na forma de pagamento. A cobrança do WhatsApp oficial é da Meta, não do ZAP CRM BR.

O alerta "Pagamento pendente na Meta" aparece no cartão **Status de envio e consumo**, em Configurações → WhatsApp. Se esse cartão não aparecer na sua tela, o painel de consumo não está ativo neste ambiente: regularize a forma de pagamento direto na Meta.

1. Clique em **Abrir Cobrança e pagamentos na Meta** e regularize lá.
2. O Admin clica em **Já regularizei** e confirma. O alerta volta se a Meta recusar outro envio por pagamento.

## Limites do plano que afetam este recurso

O limite depende do seu plano; veja em **Plano e uso**: "Números oficiais do WhatsApp" e "Instâncias WhatsApp QRCode". No limite, **Conectar outro número** fica desativado ("Seu plano não inclui outro número oficial"). No QRCode a tela mostra "{usadas} de {limite} instâncias usadas" e "Limite da conta atingido" (ou "Limite do deployment atingido", um teto geral do servidor).

## Erros comuns e como resolver

### "Meta API error: …" ao salvar

A Meta recusou as credenciais. Confira o ID do número de telefone e o token.

### "Saved, but Meta couldn't register the number: …"

Credenciais salvas, registro falhou. Digite o PIN (exatamente 6 dígitos) e salve de novo.

### Número conectado, mas mensagens recebidas não chegam

Se o número está sob um App da Meta diferente do padrão, preencha **App ID** e **App Secret** do número. Sem isso, a Meta assina os eventos com outro segredo e as mensagens são recusadas em silêncio.

### "This WhatsApp phone number is already linked to another account on this instance"

O número já está em outra conta: fale com o suporte.

### "O WhatsApp QRCode não está configurado neste deployment"

O canal QRCode não está habilitado no servidor. Só o suporte resolve.

### "Instância criada, mas o passo inicial de conexão falhou" ou "Falha ao carregar o QR Code"

Clique em **Conectar** (ou **Gerar novo QR Code**) e tente de novo, ou use o **Código de pareamento**.

## Quando falar com o suporte

Fale com o suporte para problemas do servidor (QRCode "não configurado", "Limite do deployment atingido", número em outra conta) ou se o número continuar fora do ar depois de refazer o token. Informe:

- o nome do número ou rótulo da instância e o tipo (oficial ou QRCode);
- o status, o texto exato do erro e o resultado do **Diagnosticar**;
- quando começou e o que mudou antes.

Nunca envie token, App Secret ou PIN ao suporte.

---

## Fontes (não carregar na base)

- docs/spec-091-f0-estimativa-e-base.md (§2.2, G-1)
- docs/context/whatsapp-cloud.md
- docs/context/canais-e-qrcode.md
- docs/prd-047-canais-e-whatsapp-qrcode.md
- docs/spec-048-canal-whatsapp-qrcode.md (§7, §8.3)
- docs/spec-064-multiplos-numeros-oficiais.md (D-7, D-8, D-11, D-12)
- docs/spec-076-monitor-cobranca-whatsapp-cloud-api.md (§6.3, D-8)
- messages/pt-BR.json (Settings.whatsapp, Settings.whatsappQrcode, Settings.sections, Plan, Inbox.transferChannel, Broadcasts.wizard.chooseChannel)
- messages/en.json (conferência das chaves)
- src/components/settings/whatsapp-config.tsx
- src/components/settings/whatsapp-qrcode-config.tsx
- src/components/settings/whatsapp-billing-card.tsx
- src/app/api/whatsapp/config/route.ts
- src/app/api/channels/evolution/instances/route.ts
- src/app/api/channels/evolution/instances/[id]/ (logout, disconnect, reconnect)
- src/lib/channels/capabilities.ts
- src/lib/auth/roles.ts
- src/lib/meta-errors.ts
- supabase/migrations/017_account_sharing.sql (políticas de acesso por papel)
