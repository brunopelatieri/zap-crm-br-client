# Fontes: 53-webhooks

Etiquetas sugeridas: webhooks, integração, repetidor da meta, webhook de entrada, log de webhook

## Evidências

- Eventos de saída: `src/lib/webhooks/events.ts` e `docs/public-api.md`. Sem tela de cadastro: só `/api/v1/webhooks` (escopo `webhooks:manage`).
- Uma tentativa, 5 s, sem redirecionamento, 15 falhas desativam: `src/lib/webhooks/deliver.ts:31-34,133`.
- Assinatura `t=,v1=` HMAC-SHA256 no cabeçalho `X-Wacrm-Signature` (também `X-Wacrm-Event` e `X-Wacrm-Webhook-Id`): `src/lib/webhooks/sign.ts`, `deliver.ts:123`. Os nomes ficaram fora da base porque contêm o nome antigo do produto.
- Repetidor: rótulos `Settings.apiKeys.metaRelay.*`; só admin (`src/app/api/account/meta-relay/route.ts:46`); teto de 50 por segundo (`src/lib/rate-limit.ts:292`).
- Webhook de entrada: `src/app/api/v1/ingest/contact/route.ts`, `src/lib/ingest/validate.ts` (webhook_id `^\d{16,}$`, nome até 120), `src/lib/phone/br.ts:111-150` (aceita estrangeiro com 12 a 15 dígitos).
- Log: `Settings.webhookLog.*`; ver para qualquer membro, limpar só admin (`src/app/api/account/webhook-logs/route.ts`). Purga de 90 dias existe mas não é agendada pela migração 065.

## Pendências do mantenedor

- Decidir se o assistente pode citar os nomes dos cabeçalhos `X-Wacrm-*` e os nomes dos eventos (contêm o nome antigo ou um ponto, que a trava de links recusa). Hoje a base manda consultar a documentação.
- Como entregar a documentação técnica da API ao cliente (o assistente não pode escrever endereço).
- Retenção do log: só vale se a purga estiver agendada no servidor.

## Bugs e textos errados na tela

- Os cabeçalhos de assinatura ainda carregam o nome antigo do produto, inclusive na descrição do repetidor (`Settings.apiKeys.metaRelay.description`).
- O item de plano "Webhooks de saída" (`webhooks_out_enabled`) não é conferido em nenhuma rota.
