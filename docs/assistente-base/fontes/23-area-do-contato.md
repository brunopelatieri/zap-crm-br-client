# Evidências de base/23-area-do-contato.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: área do contato, portal do cliente, código de acesso, palavra-chave SENHA

## Evidências

- Portal só tem saudação, "Em breve" e Minha conta: `src/app/(portal)/area/painel/page.tsx`.
- Plano: `contact_portal_enabled` fail-closed (`src/lib/contact-portal/plan-gate.ts`); cartão some sem o item (`contact-portal-access-card.tsx`, 403).
- Papéis: status viewer; convite agent; bloquear/sessões admin; configurações admin (`src/app/api/contact-portal/**/route.ts`).
- Tela de configurações: `src/components/settings/contact-portal-settings.tsx` (ligar, canal, template, palavra-chave padrão SENHA, endereço).
- Palavra-chave (2-32, mensagem inteira, consome gatilhos): `src/lib/contact-portal/keyword.ts`.
- Qualquer contato não bloqueado pode pedir código: `supabase/migrations/093_contact_portal.sql:347-363`; resposta neutra: `src/app/(portal)/area/api/request-code/route.ts`.
- Limites: `src/lib/contact-portal/limits.ts` (60 s, 5/h por telefone, TTL 10 min e 24 h, 5 erros por código), sessão 30 dias.
- Senha: `src/lib/auth/password-policy.ts` (8+, maiúscula, minúscula, número, especial).
- Convite bloqueado para opted_out: `src/lib/contact-portal/journeys.ts:95-118`.
- Template de autenticação não é criado no painel: `src/components/settings/template-manager.tsx:449-451,971-978`.
- Entrega texto x template: `src/lib/contact-portal/delivery.ts` (`chooseDeliveryMode`).

## Pendências do mantenedor

1. Quais planos incluem a área do contato e o que dizer a quem pede o recurso (a base manda ver em "Plano e uso").
2. Texto dos "termos de uso" que o contato aceita: não há link nem conteúdo visível para a conta; decidir o que responder a respeito.
3. Roadmap de recursos da área ("Em breve"): a base não promete nada.

## Bugs e textos errados na tela

- `Settings.contactPortal.templateEmpty` manda criar o template de Autenticação em "Templates", mas o painel bloqueia a criação dessa categoria (só sincroniza da Meta).
- A caixa "aceito os termos de uso desta área" não oferece o texto dos termos (confirmar no navegador).
