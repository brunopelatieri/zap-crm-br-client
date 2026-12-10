# Templates de mensagem: criar, status e erros

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

Criar, editar, sincronizar e excluir templates (Configurações → Templates) é permitido só ao **Proprietário** e ao **Admin**. O **Atendente** usa templates já aprovados na Caixa de entrada (botão **Templates**) e nos Disparos.

## O que é um template e quando ele é obrigatório

Template é uma mensagem pronta que a Meta precisa aprovar. Você precisa de um template **Aprovado** para:

- falar com um contato fora da janela de 24 horas;
- fazer um disparo em massa (a tela de Disparos só aceita templates aprovados);
- automações que enviam template fora da janela.

O canal WhatsApp QRCode não tem templates.

## Janela de 24 horas: o que dá para enviar dentro e fora

A janela conta a partir da **última mensagem do contato**. Com 24 horas exatas, ela já está fechada. Se o contato nunca escreveu, está fechada.

- **Dentro da janela:** texto livre, mídia, botões e listas.
- **Fora da janela:** só template aprovado. Na Caixa de entrada, o campo mostra "Sessão de 24 horas expirada. Use um template para reengajar." e o botão **Enviar template** fica disponível.

## Criar um template, passo a passo

1. Abra Configurações → Templates e clique em **Novo template**.
2. Preencha **Nome do template**: só letras minúsculas, números e underline O nome não muda depois.
3. Escolha a **Categoria**: Marketing, Utility ou Authentication (aparecem em inglês). [VERIFICAR: orientação sobre qual categoria escolher e o efeito no custo — política da Meta e decisão do mantenedor; src/components/settings/template-manager.tsx não traz ajuda]
4. Confira o **Idioma** (padrão pt_BR). Deve ser igual ao código na Meta e também não muda depois.
5. Escolha o **Cabeçalho** (Nenhum, Texto, Imagem, Vídeo ou Documento), escreva o **Texto do corpo** e, se quiser, **Rodapé** e **Botões**.
6. Preencha os **valores de exemplo** das variáveis: a Meta usa para revisar.
7. Clique em **Enviar para aprovação**.

Templates de **Authentication** não são criados aqui: crie no Meta WhatsApp Manager e use **Sincronizar da Meta**.

## Regras de preenchimento do template

- Variáveis são `{{1}}`, `{{2}}`… e precisam ser contíguas a partir de `{{1}}`.
- Corpo: até 1024 caracteres. Rodapé: até 60, sem variáveis. Cabeçalho de texto: até 60 e no máximo uma variável.
- Botões: até 10, texto de até 25 caracteres, no máximo 2 de URL, 1 de telefone e 1 de copiar código.
- Imagem no cabeçalho: JPEG ou PNG de até 5 MB, ou link HTTPS público que continue acessível por cerca de 24 horas.

## Status do template: Rascunho, Pendente e Aprovado

- **Rascunho:** salvo no ZAP CRM BR, ainda não enviado à Meta.
- **Pendente:** a Meta está revisando. Ainda não pode ser enviado.
- **Aprovado:** liberado. Só templates Aprovados são aceitos em envios, disparos e automações.

Editar um template Aprovado (**Editar**) aciona nova revisão e o status volta para Pendente: até ser aprovado de novo, ele não pode ser enviado.

## Status: Rejeitado, Pausado, Desativado, Em recurso, Exclusão pendente

- **Rejeitado:** o motivo da Meta aparece em vermelho no cartão. Clique em **Reenviar**, ajuste e envie de novo.
- **Pausado:** a Meta pausou o template. **Reenviar** também aparece; veja o motivo no cartão.
- **Desativado:** [VERIFICAR: como recuperar um template Desativado — regra da Meta; conferir com o mantenedor].
- **Em recurso:** há um recurso em análise na Meta. Aguarde.
- **Exclusão pendente:** a Meta está excluindo o template; ele não pode mais ser usado.

## Por que a Meta rejeita e como reescrever

O motivo vem da Meta e aparece no cartão; o ZAP CRM BR não tem lista própria. [VERIFICAR: orientação de redação por motivo de rejeição (política da Meta) — decisão do mantenedor; não há texto em messages/pt-BR.json nem em docs/]

Antes de reenviar, confira variáveis contíguas e com exemplos reais, idioma igual ao da Meta e link de imagem que abre sem login.

## Quanto tempo leva a aprovação

O prazo é da Meta. A tela informa que a revisão "normalmente" leva até 24 horas, sem garantia. O status atualiza sozinho quando a Meta avisa; se não mudar, clique em **Sincronizar da Meta**. Enquanto espera, use outro template Aprovado ou, na janela de 24 horas, texto livre.

## O template pertence à conta do WhatsApp Business do número

Um template pertence à **conta do WhatsApp Business** (o "ID da conta do WhatsApp Business" cadastrado no número). Números da mesma conta compartilham templates; números de contas diferentes, não.

Com números em contas diferentes, aparece no topo o seletor **Conta do WhatsApp Business**. Um template de outra conta fica esmaecido: "Este template pertence a outra conta do WhatsApp Business — o número selecionado não pode usá-lo." Por isso, ao trocar de número, o template pode sumir. O selo **Sem conta do WhatsApp Business** pede nova sincronização.

## Sincronizar da Meta e excluir

**Sincronizar da Meta** traz os templates da sua conta do WhatsApp Business (inclusive os criados direto na Meta) e atualiza os status.

Para excluir, use a lixeira do cartão. Um template enviado à Meta é excluído da Meta e do ZAP CRM BR, e disparos ativos que o usam passam a falhar no próximo envio. Não dá para desfazer. O "hello_world" ("Amostra da Meta") não pode ser editado nem excluído.

## Limites do plano que afetam este recurso

O limite depende do seu plano; veja em **Plano e uso**. Lá não consta quota de quantidade de templates. Templates dependem de um número oficial ("Números oficiais do WhatsApp") e disparos dependem do recurso "Disparos em massa". O número de contatos por disparo depende do "Tier" do número na Meta.

## Erros comuns e como resolver

### "(#132001) Template name does not exist in the translation"

O template com esse nome e idioma não existe na conta do WhatsApp Business do número que envia. Escolha o número certo, confira o idioma ou clique em **Sincronizar da Meta**.

### "Erro no envio do template" (código 132000)

O template está pausado ou rejeitado, falta uma variável ou o idioma está errado. Confira o status e sincronize.

### "Nenhum template aprovado"

Aprove o template no Meta WhatsApp Manager e sincronize em Configurações → Templates. Confira se o número é da conta do WhatsApp Business que tem o template.

### "WABA (WhatsApp Business Account) ID missing. Re-connect your account in Settings."

Falta o "ID da conta do WhatsApp Business" no número. Edite o número em Configurações → WhatsApp e salve.

### Imagem do cabeçalho: "Unsupported post request"

O token do número é de um App da Meta diferente do padrão. Preencha o **App ID** do número em Configurações → WhatsApp.

### "Body variables must be contiguous starting at {{1}}"

As variáveis do corpo pulam um número. Renumere: {{1}}, {{2}}, {{3}}.

## Quando falar com o suporte

Fale com o suporte se o template ficar **Pendente** muito além do prazo mesmo depois de **Sincronizar da Meta**, se ficar **Desativado**, ou se o erro persistir. Informe:

- o nome e o idioma do template;
- o status e o texto do motivo (se houver);
- o número ou canal em uso;
- quando enviou para aprovação e o texto exato do erro.

---

## Fontes (não carregar na base)

- docs/spec-091-f0-estimativa-e-base.md (§2.2, G-2)
- docs/context/whatsapp-cloud.md
- docs/spec-064-multiplos-numeros-oficiais.md (D-2, §6.2)
- docs/spec-065-selecao-de-canal-por-recurso.md
- messages/pt-BR.json (Settings.templates, Inbox.composer, Inbox.templatePicker, Broadcasts.detail.metaErrors, Settings.whatsapp.appIdHint, Plan)
- messages/en.json (conferência das chaves)
- src/lib/template-status.ts
- src/lib/whatsapp/template-validators.ts
- src/lib/whatsapp/template-approval.ts
- src/lib/whatsapp/template-webhook.ts
- src/lib/whatsapp/templates-for-channel.ts
- src/lib/whatsapp/session-window.ts
- src/lib/channels/capabilities.ts
- src/lib/meta-errors.ts
- src/components/settings/template-manager.tsx
- src/app/api/whatsapp/templates/sync/route.ts
- supabase/migrations/017_account_sharing.sql (políticas de acesso por papel)
