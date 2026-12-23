# Fontes de 01-visao-geral-e-menu

Etiquetas sugeridas: visao-geral, menu, navegacao, o-que-nao-faz, canais

## Evidências

- Itens e ordem do menu, "Atividades" só admin+, "Plano e uso" condicionado, selo de papel, faixa da conta, bolinha e contador "9+": `src/components/layout/sidebar.tsx:94-167,258-310,349-378`.
- Barra do topo (Assistente, modo claro/escuro, menu da conta): `src/components/layout/header.tsx:84-172`.
- "Plano e uso" = `quotasEnforced`: `src/app/(dashboard)/dashboard-shell.tsx:29-30`.
- Botão do Assistente fechado por padrão: `src/components/assistant/assistant-button.tsx:21`.
- Só dois tipos de canal (`whatsapp_cloud`, `whatsapp_qr`): `src/lib/channels/types.ts:23-25`.
- Sem som nem aviso do navegador: nenhuma ocorrência de `new Audio`, `Notification.requestPermission`, `PushManager` em `src/`.
- Sem aplicativo instalável: `manifest` comentado em `src/app/layout.tsx:125`.
- Sem cobrança de cliente final, nota fiscal, tarefas/agenda, mensagem individual agendada, exportação do Painel: ausência de telas/rotas (`src/app/(dashboard)`, `src/app/api`, busca em `src/components/inbox`).
- Grupos: ver `fontes/31-whatsapp-qrcode.md` (mesma afirmação em `base/31`).
- "Sair" do menu encerra todas as sessões: `src/hooks/use-auth.tsx:304-312` chama `signOut()` sem `scope`; o padrão do `@supabase/auth-js` é `{ scope: 'global' }` (`GoTrueClient.js`, `async signOut`).

## Pendências do mantenedor

- Decidir se "Sair" deve encerrar só a sessão do navegador (hoje encerra todas).
- Roadmap de outros canais (Instagram, e-mail): a base só afirma que não existem hoje.

## Bugs e textos errados na tela

- O título da barra do topo mostra "Painel" nas telas Formulários, Fluxos e Agentes de IA (rotas ausentes de `pageTitles` em `header.tsx:24-43`).
- O item "Configurações" do menu da conta abre direto a seção WhatsApp (`?tab=whatsapp`), não a Visão geral.
- "Sair" derruba todos os aparelhos, ao lado de um botão separado "Sair de todos os dispositivos" que sugere o contrário.
