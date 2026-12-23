# Fontes de 60-equipe-e-papeis

Etiquetas sugeridas: equipe, membros, papeis, convite, permissoes

## Evidências

- Ordem e predicados dos papéis: `src/lib/auth/roles.ts:22-27,70-193`.
- Lista visível a todos; ações só admin+: `src/components/settings/members-tab.tsx:209-214,492-498,619-674,683`.
- Convite (papéis, 1/7/30 dias, padrão Atendente/7, rótulo 80): `src/components/settings/invite-member-dialog.tsx:65-75,97-99`; `src/app/api/account/invitations/route.ts:131,197-235`.
- Convite pendente ocupa vaga e erros "Member limit reached": `invitations/route.ts:236-356`.
- Aceite, conflitos 409 e exclusão da conta pessoal vazia: `supabase/migrations/067_plans_and_quotas.sql:522-642`; `src/app/join/[token]/page.tsx`; `signup/page.tsx:87-102` (e-mail de confirmação volta para o convite).
- Mudar papel, promoção bloqueada por quota (`QUOTA_EXCEEDED:members_*`): `067_plans_and_quotas.sql:652-720`.
- Remover membro devolve conversas à fila e cria conta pessoal: `supabase/migrations/081_extract_shared_member_detach_core.sql`.
- Visibilidade das conversas: `supabase/migrations/039_conversation_assignment.sql:250-258`.
- RLS por tabela (agent: contatos, negócios, disparos, automações, fluxos; admin: funis, etiquetas, campos, templates, canal): `017_account_sharing.sql`; respostas rápidas agent: `035:52-58`; formulários admin: `097:247-260`.
- Exportar contatos admin+: `src/app/api/contacts/export/route.ts`; exportar conversa agent+: `api/inbox/conversations/[id]/export`.
- Transferência sem tela: só `src/app/api/account/transfer-ownership/route.ts` (nenhum chamador na UI).
- Não há rota nem botão de "sair da equipe" (busca em `src/app/api/account`).

## Pendências do mantenedor

- Como o cliente pede a troca de Proprietário (processo do suporte) e prazo.
- Se deve existir "sair da equipe" sozinho.

## Bugs e textos errados na tela

- `Settings.invite.whatsappMessage` diz "no wacrm" (mensagem enviada ao convidado).
- `Inbox.page.viewerChatEmpty` chama o papel de "Leitor" (o nome é Visualizador).
- "Member limit reached (x/y)" e "… for role 'agent'" chegam em inglês ao convidar.
- Aceitar ou promover com a quota cheia mostra o código cru `QUOTA_EXCEEDED:members_…` (RPC devolve 22023 e a rota repassa a mensagem).
- Mensagens de conflito do convite (409) aparecem em inglês no modal de `/join`.
- `src/app/api/account/invitations/route.ts`: fallback de URL do convite para `https://wacrm.tech` quando não há Host nem `NEXT_PUBLIC_SITE_URL`.
