# Fontes de 02-primeiros-passos

Etiquetas sugeridas: cadastro, login, senha, primeiros-passos, convite

## Evidências

- Campos, botão desabilitado e tela "Verifique seu e-mail": `src/app/(auth)/signup/page.tsx:86-122,147-160`.
- Cadastro desativado por flag, convite sempre passa: `src/lib/auth/signup-flag.ts`, `signup/page.tsx:80,123-145`.
- Conta nova nasce com o nome da pessoa e papel Proprietário: `supabase/migrations/067_plans_and_quotas.sql:474-505` (`handle_new_user`).
- Erros do login e chaves: `src/lib/auth/error-messages.ts`, `src/app/(auth)/login/page.tsx:57-103`.
- Regra de senha (8, maiúscula, minúscula, número, especial, 72 bytes, trim): `src/lib/auth/password-policy.ts`.
- Recuperação: `forgot-password/page.tsx` (link para `/auth/callback?next=/reset-password`), `src/app/auth/confirm/page.tsx` (botão no clique), `reset-password/page.tsx` (`signOut()` global depois de salvar).
- Aviso de spam: `src/components/email-spam-notice.tsx`.
- Moeda nasce em USD: `supabase/migrations/021_account_default_currency.sql:24`.
- Convite é link copiado, sem e-mail: `src/app/api/account/invitations/route.ts` não usa o mailer; detalhes em `base/60`.

## Pendências do mantenedor

- Canal de suporte para quem não consegue entrar (a base só diz "fale com o suporte").
- Se a confirmação de e-mail está ligada no Supabase do ambiente de produção (a base assume que sim, como a tela).
- Se o template de redefinição publicado no Supabase usa o passo `/auth/confirm` (a base diz "se aparecer").
- Validade do link de e-mail (definida no painel do Supabase, fora do código).
- Decidir se conta nova deve nascer em BRL.

## Bugs e textos errados na tela

- "Esqueceu a senha?" mostra a mensagem crua do serviço, em inglês (`forgot-password/page.tsx`, `setError(error.message)`).
- A tela de cadastro desativado usa a palavra "deployment" ("Este deployment não aceita novas contas…").
- A tela inicial de carregamento do painel mostra "Loading..." fixo em inglês (`dashboard-shell.tsx:48`).
- Conta brasileira nasce com moeda USD.
