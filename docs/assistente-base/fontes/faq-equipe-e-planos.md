# Fontes de faq-equipe-e-planos

Etiquetas sugeridas: equipe, plano, acesso, perguntas frequentes

## Evidências

As respostas resumem os documentos 60 a 64; a evidência (arquivo:linha) está em `fontes/60-*.md` a `fontes/64-*.md`.
- Senha e redefinição: `src/app/(auth)/forgot-password`, `reset-password`, `messages/pt-BR.json` (ForgotPasswordPage, ResetPasswordPage, AuthConfirmPage).
- Contatos compartilhados com toda a equipe: RLS `contacts_select` e `deals_select` = qualquer membro (`017_account_sharing.sql`).
- Escalada não gasta quota: `app/api/assistant/escalate/route.ts` (`resolveAssistantInPlan`, sem claim).

## Pendências do mantenedor

As mesmas dos documentos 60 a 64 (preço, pagamento, suporte, titularidade, prazos).

## Bugs e textos errados na tela

Ver `fontes/60-*.md` a `fontes/64-*.md`.
