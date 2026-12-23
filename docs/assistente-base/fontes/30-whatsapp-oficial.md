# Fontes: 30-whatsapp-oficial

Etiquetas sugeridas: whatsapp oficial, cloud api, webhook, credenciais, numeros

## Evidências

- Campos, avisos, lista, confirmação de remoção, instruções na lateral: src/components/settings/whatsapp-config.tsx e chaves Settings.whatsapp.
- Salvar exige redigitar o token; verify token vazio grava nulo; PIN de 6 dígitos; número de outra conta dá 409; canal desativado reaproveitado pelo mesmo ID: src/app/api/whatsapp/config/route.ts (POST), src/lib/whatsapp/cloud-channel-crud.ts.
- Remover exige admin no servidor; sem conversas exclui, com conversas desativa: route.ts (DELETE, requireRole admin), migração 126.
- Canal desativado não aparece na lista: src/lib/whatsapp/cloud-channels.ts (neq status disabled, linha 143).
- Webhook rejeita assinatura sem o App Secret certo: src/app/api/whatsapp/webhook/route.ts (perto da linha 265) e src/lib/whatsapp/webhook-signature.ts.
- Campos de webhook de template: src/lib/whatsapp/template-webhook.ts.
- Cooldown 0 a 90, padrão 7, só admin: whatsapp-config.tsx, cartão Cooldown.
- Diagnosticar e Verificar com a Meta abertos a qualquer membro: rotas config (GET) e verify-registration.

## Pendências do mantenedor

- Confirmar qual App da Meta é o padrão desta instalação e se o cliente comum precisa sempre de App ID e App Secret (o texto orienta preencher quando o app é do próprio cliente).
- Verificação de empresa, nome de exibição e lista de destinatários permitidos em número de teste da Meta não foram documentados (política da Meta).
- Coexistência do mesmo número no aplicativo do celular e na API não está documentada no produto.
- Canal de suporte e prazo de resposta.

## Bugs e textos errados na tela

- "wacrm" aparece em "Registrado — a Meta vai entregar eventos ao wacrm", na dica do PIN e no erro 409.
- Vários avisos, confirmações e toasts da tela oficial são fixos em inglês (redefinir, salvar, verificar, copiar URL).
- O diagnóstico mostra chaves internas cruas (config_exists, token_decryptable etc.).
- O aviso de token que não descriptografa cita variável de ambiente e provedores de hospedagem.
- Salvar sem redigitar o token de verificação apaga o token gravado (o campo vem vazio).
- Atendente e Visualizador veem os botões de salvar e recebem erro genérico.
- As instruções de webhook só pedem o campo messages, não os campos de template.
