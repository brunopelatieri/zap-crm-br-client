# Fontes: 54-api-publica

Etiquetas sugeridas: api pública, chave de api, permissões, limites de requisição, integração

## Evidências

- Tela de chaves e textos: `Settings.apiKeys.*`; criar/revogar só admin+ (`src/components/settings/api-keys-settings.tsx:148,245,277`). O diálogo envia só nome e permissões (`:328`), então chave do painel não expira.
- Rotas existentes (base da seção "o que não faz"): `src/app/api/v1/**/route.ts`. Não há rota de chaves, membros (só GET), modelos (só GET), etiquetas (só GET), negócios, nem escrita em conversas.
- Limites 120/min, 20/min de configuração, 5/min de lançamento, idempotência 24 h, envelope e códigos de erro: `docs/public-api.md` (seções "Rate limits", "Idempotency", "Response envelope").
- Paginação 50/100: `src/lib/api/v1/pagination.ts:20-21`.
- Disparo imediato: até 1.000 destinatários (`docs/public-api.md`, `POST /api/v1/broadcasts`).

## Pendências do mantenedor

- O item de plano "API pública" não bloqueia nenhuma rota (decisão registrada no código). Confirmar se o assistente deve dizer que a API depende do plano; hoje a base não afirma isso.
- Como entregar a documentação da API ao cliente (link).
- Lançamento imediato pela API não confere janela de envio, saída da lista nem limite da Meta (só o caminho de rascunho confere). Decidir se o assistente deve alertar.

## Bugs e textos errados na tela

- `docs/public-api.md` ainda diz "Management scopes (rolling out)", com os endpoints já existentes.
- `POST /api/v1/contacts` não valida DDD, diferente do painel (documentado como decisão).
