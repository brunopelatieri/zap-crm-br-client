# Revisão adversarial 2

Escopo: arquivos 3x, 4x, 5x, faq-canais-e-templates, faq-disparos-e-automacoes e faq-ia-e-integracoes, em `docs/assistente-base/base/`. Conferência só no código, nas migrações e em `docs/public-api.md`, sem banco nem navegador. O 51 não precisou de mudança.

## Corrigido: envio de mensagem e consentimento

| Arquivo | Antes | Depois | Evidência |
| --- | --- | --- | --- |
| 54, faq-ia | envio imediato pela API sem ressalva | não confere opt-out, janela nem limite da Meta; usar rascunho | `docs/public-api.md:852`; `src/app/api/v1/broadcasts/route.ts:172,188` |
| 55 | disparo pelo MCP sem ressalva | o lançamento direto também não confere | `mcp-server/src/client.ts:889` |
| 54 (mensagens) | sem ressalva | `POST /api/v1/messages` não confere opt-out | `src/lib/whatsapp/send-message.ts:250` (nenhuma leitura de consentimento) |
| 53 (webhook de entrada) | sem ressalva | o template sai sem conferir opt-out nem horário | `src/lib/ingest/send.ts:130` |
| 43, faq-disparos | "não manda mais marketing" | o passo "Enviar template" da automação envia mesmo assim | `src/lib/automations/engine.ts:702`; `meta-send.ts:65,127` |
| 42 | quem pediu para sair sai sempre do A/B | só em template de Marketing | `src/lib/whatsapp/broadcast-dispatch.ts:468` |
| 33, faq-canais | dividir a campanha | dividir em dias diferentes, sem garantia | contradizia o 41; a regra de 24 h da Meta não é confirmável no código |

## Corrigido: o que se apaga, se desativa ou se perde

| Arquivo | Antes | Depois | Evidência |
| --- | --- | --- | --- |
| 30 | remover o número o libera | com histórico, só é desativado e segue preso à conta | `src/lib/whatsapp/cloud-channel-crud.ts:669,778`; `src/app/api/whatsapp/config/route.ts:480` |
| 30, faq-canais | remoção e reativação incompletas | apaga token, verify token e App Secret; reativar exige os três e vaga no plano | `cloud-channel-crud.ts:669`; `config/route.ts:887` |
| 30 | status "Desativado" na lista | desativado não aparece | `src/lib/whatsapp/cloud-channels.ts:143` |
| 32 | sem aviso | recriar template com mesmo nome e idioma pode virar o aprovado em "Rascunho" | `src/app/api/whatsapp/templates/submit/route.ts:337-339` |
| 32, faq-canais | lista mostra quem criou ou sincronizou | quem criou ou sincronizou por último | `templates/sync/route.ts:269`; `template-manager.tsx:345` |
| 32 | sem aviso | template sem variáveis é enviado no clique, sem confirmação | `src/components/inbox/template-picker.tsx:247-251` |
| 44 | número desconectado ou removido põe o fluxo em rascunho | só quando o número é apagado de vez | `supabase/migrations/075_resource_channel_selection.sql:151` |
| 43 | encerrar conversa afeta a do contato | sem número definido, atribuir e encerrar agem em todos | `src/lib/automations/engine.ts:810,940` |

## Corrigido: papéis, telas e diagnóstico

| Arquivo | Antes | Depois | Evidência |
| --- | --- | --- | --- |
| 32 | tentativa de Atendente "dá erro" | só Proprietário e Admin têm permissão | rotas de template não checam papel |
| 40 | sem aviso ao Atendente sobre checagem | deixar desmarcada | bug já registrado |
| 41 | sem dizer quem exclui | Proprietário, Admin e Atendente; "Em fluxo" não se exclui | `supabase/migrations/017_account_sharing.sql:484`; `broadcasts/[id]/page.tsx:197` |
| 41 | CSV sai com todos; botão "Voltar aos disparos" | conferir o total de linhas; seta no alto | `broadcasts/[id]/page.tsx:154` (consulta sem paginação) |
| 45 | agendado fora da janela sempre é empurrado; lista sempre congelada | exceção do envio confirmado; disparo da API monta a lista na hora | `broadcasts/cron/route.ts:206`; `docs/public-api.md:1041` |
| 45 | editar passos cancela a espera | pode cancelar | `engine.ts` (`checkResumePoint`) |
| 31, faq-canais | "Reconectar" em qualquer falha | só em "Desconectado" | `whatsapp-qrcode-config.tsx:635` |
| 31, faq-canais | envio frio liberado para o Atendente | qualquer pessoa na caixa de entrada | `src/lib/channels/cold-send-wiring.ts:19` |
| 50 | sem aviso | a faixa da IA pode persistir após o limite | bug já registrado |
| 52 | frase interna sobre auditoria | removida | sem utilidade ao cliente |
| 53 | conferir modelo em "Disparos" | "Configurações" → "Templates" | menu |
| faq-ia | "Assumir" e "Retomar IA" para qualquer parada | só após o limite; com atendente, remover a atribuição | contradizia o 50 |
| faq-disparos | frase confusa sobre desativar automação | reescrita | redação |

## Sem confirmação (mantido como está)

- Regra real do limite da Meta (por disparo ou por 24 h): o código trata como teto por disparo; o 41 cita as 24 horas.
- Relatório e "Exportar CSV" acima de 1.000 destinatários: a consulta não pagina; não testado.
- Gatilho "Baseado em horário" acima de 100 contatos: o efeito depende da frequência do agendador; o texto diz "pode".
- Textos de erro dos provedores de IA, teste de chave no OpenRouter, filtro de retenção de dados e passo a passo dos programas de MCP: não conferidos em execução.
- Preços e prazos da Meta: fora do código.

## Contradições em arquivos do outro revisor (não editados)

- 13 ("Transferir para um humano em um fluxo"): diz que o nó pode indicar um atendente; o editor só tem a nota interna (`node-config-form.tsx:198`), o campo existe apenas no motor (`src/lib/flows/engine.ts:617`).
- 20 ("Quem pediu para sair ainda recebe alguma coisa"): sugere separar por etiqueta com passo de condição, mas a condição de etiqueta pede o identificador interno, que o editor não lista (ver 43).

## Observações sobre o código (não corrigidas, não estavam em bugs-encontrados)

1. O passo "Enviar template" de automação, o webhook de entrada e `POST /api/v1/messages` não conferem opt-out.
2. A tela do WhatsApp oficial ignora `channel_error` e mostra sucesso quando a reativação é recusada pela quota (`whatsapp-config.tsx:683`, `config/route.ts:887`).
3. Criar template com nome e idioma já existentes, recusado pela Meta, sobrescreve a linha aprovada com rascunho (`templates/submit/route.ts:337-339`).
