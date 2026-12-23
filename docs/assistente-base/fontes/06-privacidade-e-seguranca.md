# Fontes de 06-privacidade-e-seguranca

Etiquetas sugeridas: privacidade, seguranca, lgpd, dados, papeis

## Evidências

- Isolamento por conta (RLS): `017_account_sharing.sql`; conversas por papel: `039_conversation_assignment.sql:250-258`; contatos planos por conta: idem 017.
- Exportações: `api/contacts/export/route.ts:111` (admin), `api/inbox/conversations/[id]/export/route.ts:137` (agent).
- Senha: `password-policy.ts`; sem MFA: nenhuma ocorrência em `src/`.
- Chave de API guardada em SHA-256: `src/lib/api-keys/keys.ts:38-67`; convite SHA-256 (`invitations.ts`); cifra AES-GCM: `src/lib/whatsapp/encryption.ts`, `api/ai/config/route.ts:271-284`.
- Buckets privados: `040_private_media.sql:118-121` (`chat-media`, `flow-media`), `097_forms_core.sql:315-340`, `078:302`; `avatars` público: `008_profile_avatars_storage.sql`.
- Retenções: `purge_ai_tool_calls` 90 dias (`110`), assistente 90/180 (`base/64`), mensagens e atividade configuráveis (`docs/context/atividade-painel-retencao.md`).
- Exclusão de contato em cascata: `base/20`; registro de atividade mantém rótulo: `docs/context/atividade-painel-retencao.md` item 5 e `ACTIVITY_CATALOG` (`contact.deleted` com nome).
- Opt-out: `src/lib/contacts/consent-rules.ts`, `base/20`.
- E-mail ao endereço antigo: `src/lib/mailer/send.ts:70-100`.

## Pendências do mantenedor

- Política de privacidade e termos para o cliente (o texto não existe no produto).
- Onde os dados são hospedados, cópias de segurança e restauração (a base não afirma nada).
- O que a equipe da plataforma pode ver das conversas do cliente.
- Prazos reais de retenção de mensagens e atividade em produção.
- Canal para pedidos de titular (LGPD) e encarregado (DPO).
- Se anexos de contato excluído são apagados do armazenamento (não verificado).

## Bugs e textos errados na tela

- Foto de perfil em bucket público (decisão de produto a confirmar).
