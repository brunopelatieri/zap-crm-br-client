# Revisão adversarial 1

Escopo: arquivos 0x, 1x, 2x, 6x, faq-primeiros-passos, faq-caixa-de-entrada, faq-contatos-e-funis e faq-equipe-e-planos, em `docs/assistente-base/base/`. Conferência só no código e nas migrações, sem banco nem navegador.

## Corrigido

| Arquivo | Antes | Depois | Evidência |
| --- | --- | --- | --- |
| 60 (lista da equipe) | qualquer papel vê o e-mail dos membros | e-mail só para Proprietário e Admin | `src/app/api/account/members/route.ts:50,61` |
| 60 (sair da equipe) | "Sair" encerra a sessão no aparelho | encerra em todos os aparelhos | `src/hooks/use-auth.tsx:304-306` (`signOut()` sem escopo, padrão global) |
| 63 (sair x remover x excluir) | idem | idem | idem |
| 64 (privacidade) | só 90 dias | conversa encaminhada, aberta e em uso, até 180 dias | `src/lib/platform/assistant/limits.ts:116,126` |
| faq-equipe (Assistente e conversas) | só 90 dias | idem | idem |
| faq-equipe (acesso suspenso) | supõe e-mail na tela | prevê tela sem e-mail | `src/app/blocked/page.tsx:105-107` |
| faq-caixa (grupos) | "fale com o suporte para confirmar" (contradizia 01, 31 e faq-canais) | mensagens de grupo não entram | `src/app/api/channels/evolution/webhook/[secret]/route.ts:313-323` |
| 23 (template de autenticação) | "cada envio é uma conversa cobrada" | "pode ser cobrado" | modelo de cobrança da Meta não confirmável no código |
| 02 (checklist) | importação só por CSV | CSV, Excel ou Google Planilhas | `src/components/import/spreadsheet-dropzone.tsx:89` |
| 04 (zona de risco) | remete a um "guia" que o cliente não tem | diz o que a confirmação pede | `src/app/api/account/delete/route.ts` |

## Sem confirmação (mantido como está)

- Troca de e-mail pedir confirmação nos dois endereços (04, faq-primeiros-passos): depende de ajuste do Supabase.
- Link de redefinição exigir o mesmo navegador (02, faq-primeiros-passos): depende do modelo de e-mail; o conselho é inofensivo.
- Sessão do contato, códigos e limites foram conferidos nas constantes (`src/lib/contact-portal/limits.ts`), não em execução.
- Aviso de conta suspensa no plano (61): texto citado da tela; o bloqueio efetivo já consta em `bugs-encontrados.md`.

## Observação sobre o código (não corrigida)

- A exclusão de conta não lista o bucket `form-media` (imagens dos formulários) entre os prefixos apagados (`src/lib/account/delete.ts`, `storagePrefixesFor`); os arquivos enviados por visitantes (`form-uploads`) são limpos depois pela rotina de varredura. Não afeta o texto da base.
