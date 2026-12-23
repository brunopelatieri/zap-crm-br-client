# Fontes de 62-conta-bloqueada-ou-suspensa

Etiquetas sugeridas: bloqueio, acesso suspenso, suspenso, login, suporte

## Evidências

- Tela: `src/app/blocked/page.tsx` (título/corpo/motivo/e-mail; nunca diz qual bloqueio); `(dashboard)/layout.tsx` redireciona.
- Camadas: `src/lib/platform/blocked.ts`; `supabase/migrations/069_platform_console.sql:124-125` (RLS por conta e usuário).
- Paradas: `api/broadcasts/cron/route.ts:189-200` (pula, fica agendado); `flows/cron`; `lib/ai/auto-reply.ts:98`; `lib/automations/engine.ts:111,250-253` (espera vencida é marcada como concluída); `lib/channels/send.ts:206`; `lib/auth/api-context.ts:163`; `097_forms_core.sql:540` (formulário indisponível); `093_contact_portal.sql:317-330` (Área do contato); `lib/webhooks/meta-relay.ts:247-258`; `lib/platform/assistant/session.ts` (assistente 404).
- Entrada de mensagens e retenção continuam: cabeçalho de `lib/platform/blocked.ts`.
- `user_banned` no login: `src/lib/auth/error-messages.ts:22`; nenhum `ban_duration`/`banned_until` no código (vem do serviço de login).
- Suspenso/Pagamento pendente só sinalização (não lidos por `gate.ts`/`limits.ts`): `self-service.ts` só recusa troca.

## Pendências do mantenedor

- E-mail de suporte está preenchido em `platform_settings.support_email` no ambiente?
- Prazo e critério de revisão de bloqueio.
- Origem possível de `user_banned` (operação manual no Auth?).

## Bugs e textos errados na tela

- `Plan.suspendedNotice` promete bloqueio que o código não faz (ver 61).
- Os dois nomes "Acesso suspenso" e status "Suspenso" confundem o cliente.
