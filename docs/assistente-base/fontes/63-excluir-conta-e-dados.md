# Fontes de 63-excluir-conta-e-dados

Etiquetas sugeridas: excluir conta, exportar, apagar dados, sair, LGPD

## Evidências

- Guardas, reautenticação, ordem e limpeza: `src/app/api/account/delete/route.ts`; `src/lib/account/delete.ts`, `delete-engine.ts`.
- Só owner vê a aba: `settings-sections.ts` (`danger`, minRole owner); `components/settings/danger-zone.tsx`.
- Campos obrigatórios do botão: `delete-account-dialog.tsx` (caixa marcada, nome idêntico, senha).
- Membros desligados e ganham conta pessoal (podem depois excluí-la): RPC `remove_account_member` (`081`).
- Nenhuma chamada à Meta na exclusão; instâncias QRCode são limpas (`cleanupEvolutionInstances`).
- Exportar contatos admin+: `api/contacts/export/route.ts`; exportar conversa (PDF/zip) agent+: `components/inbox/export-conversation-dialog.tsx`; respostas de formulário: `Forms.responses.export` (admin).
- Sair de todos os dispositivos: `Settings.security` / `sessions-card.tsx`.
- A plataforma guarda um registro de auditoria da exclusão (nome da conta, e-mail do titular, contagens): `route.ts` (`writePlatformAudit`), `buildDeletionTombstone`.

## Pendências do mantenedor

- Política de privacidade/LGPD: o registro de auditoria retém e-mail do titular; prazo? canal para pedidos de titular?
- Há backup? (memória: `vn` sem backup). O que dizer sobre restauração.
- Reutilização do mesmo e-mail após exclusão (não confirmado no código).

## Bugs e textos errados na tela

- Nenhum confirmado. O texto `Settings.danger.leftovers` menciona "operador".
