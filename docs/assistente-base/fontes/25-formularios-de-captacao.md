# Evidências de base/25-formularios-de-captacao.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: formulários, captação de leads, link e QR code, respostas, incorporar no site

## Evidências

- Domínio, plano (`forms_enabled` fail-closed) e página neutra: `docs/context/formularios.md`, `src/lib/forms/public-service.ts:286-292` (link genérico desligado).
- Papéis: construtor admin (`Forms.builder.state.forbidden`), respostas para todos (`viewerNote`), link agent+ (`src/app/api/forms/[id]/link/route.ts`).
- Limites: 100 blocos, 100 opções, 20 faixas (`src/lib/forms/account-input.ts:61-63`); 10 origens de embed (`validate.ts:112`); uploads 5/16 MB (`uploads.ts:24-36`); tempo mínimo 3 s (`public-service.ts:96`); prova de telefone 10 min.
- Link pessoal sem botão no painel: só `POST /api/forms/[id]/link` sem chamador na UI e `/api/v1/forms/{id}/links`.
- IA não envia formulário: `src/lib/ai/tools/types.ts:191-194` (send_form_link não implementado). Portal sem formulários: `src/app/(portal)/area/painel/page.tsx`. Nenhum evento de webhook/gatilho de formulário (`src/lib/webhooks`, `src/lib/automations`).
- Domínio próprio (SPEC 087): nenhum código em `src`.
- Contato criado já no início (antes do envio): `public-service.ts` (identidade no `start`); abandonado após 24 h: cron.

## Pendências do mantenedor

1. Quais planos incluem formulários e os limites (nenhum número foi publicado na base).
2. LGPD: contato criado antes do envio e respostas abandonadas; texto de consentimento é responsabilidade da conta.
3. Se o link pessoal deve ganhar botão no painel.

## Bugs e textos errados na tela

- Ajustes "A IA pode oferecer este formulário" e "Visibilidade na área do contato" não têm efeito hoje; o texto da tela sugere que funcionam.
- "Configurações" → "Formulários" mostra nomes de variáveis do servidor (FORM_LINK_SECRET, TURNSTILE_*) ao cliente; o construtor também.
- `Forms.errors.FORM_LINK_SECRET_MISSING` e textos afins expõem nome de variável.
