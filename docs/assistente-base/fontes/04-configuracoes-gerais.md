# Fontes de 04-configuracoes-gerais

Etiquetas sugeridas: configuracoes, perfil, senha, aparencia, idioma, moeda, respostas-rapidas

## Evidências

- Seções, blocos e papéis mínimos (`contact-portal` e `forms` admin, `danger` owner): `src/components/settings/settings-sections.ts`; rótulos em `messages/pt-BR.json` (`Settings.sections`, `Settings.groups`).
- Visão geral: `settings-overview.tsx`.
- Perfil (2 MB, PNG/JPG/WebP/GIF, nome obrigatório, troca de e-mail com confirmação dos dois): `profile-form.tsx:22-30,99-205`.
- Campo "Papel" mostra `profiles.role` legado (padrão `'user'`): `profile-form.tsx` (`profile?.role`), `001_initial_schema.sql:19`, `017_account_sharing.sql:31`.
- Senha: `password-form.tsx`; sessões: `sessions-card.tsx:38` (`scope: 'global'`).
- Modo/tema só em `localStorage`, padrão claro e Emerald: `src/lib/themes.ts`, `appearance-panel.tsx`, `use-theme.tsx`.
- Idioma por cookie, sem prefixo na URL, `pt-BR` e `en`: `src/lib/i18n/locales.ts`, `language-switcher.tsx`.
- Moeda: `deals-settings.tsx`; padrão USD em `021_account_default_currency.sql`.
- Respostas rápidas (agent+): `quick-replies-manager.tsx`, `035_interactive_messages_and_quick_replies.sql:44-57`, `api/quick-replies/route.ts`.
- Retenção só no console da plataforma: `docs/context/atividade-painel-retencao.md` item 7; favorita protegida: `messages/pt-BR.json` (`favorited`).
- Zona de risco: `danger-zone.tsx`. Log de webhook: `webhook-log-settings.tsx`, `api/account/webhook-logs/route.ts`, `065_inbound_contact_webhook.sql:164-169`.

## Pendências do mantenedor

- Qual a regra de retenção de mensagens em produção e se o cliente pode pedir outra.
- Como o cliente sem acesso ao e-mail antigo troca o e-mail (processo de suporte).
- Personalização de marca (logotipo/cor própria): hoje não existe.

## Bugs e textos errados na tela

- "Seu perfil" → "Detalhes da conta" → "Papel" mostra o campo legado (`user`), não o papel na equipe.
- Cartões de modo mostram "light"/"dark" em inglês; temas e descrições em inglês fixo (`themes.ts`).
- Grupo "Workspace" sem tradução.
- O botão "Sair de todos os dispositivos" e o "Sair" do menu têm o mesmo efeito (ambos globais).
