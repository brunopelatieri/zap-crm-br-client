# Evidências de base/21-importar-e-exportar-contatos.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: importar contatos, exportar contatos, planilha, CSV, Google Planilhas

## Evidências

- Fontes da janela e padrão Google Planilhas: `src/components/contacts/import-modal.tsx:141,166-183`.
- Importar exige `send-messages` (agent+): `src/app/(dashboard)/contacts/page.tsx:435-444`.
- Colunas aceitas, casamento exato do cabeçalho em minúsculas: `src/lib/contacts/parse-contact-csv.ts:25-44`; separadores `,` `;` tab: `:100`; etiquetas com `,` ou `;`: `:69-85`.
- Limites: 10 MB e 10.000 linhas para contatos: `src/lib/spreadsheet/types.ts:18,31`; Google 10 MB e 15 s: `src/lib/spreadsheet/google-sheets.ts:24,27`; aba pelo gid do link: `:41-87`.
- CSV lido como UTF-8 (`File.text()`): `src/hooks/use-spreadsheet-parser.ts:256`; modelo baixado com BOM: `spreadsheet-template-hint.tsx`.
- Motivos de recusa: `messages/pt-BR.json` Import.reason; regra de telefone `src/lib/phone/br.ts`.
- Existentes são ignorados (comparação por `phone_normalized`), sem atualização: `import-modal.tsx:319-352`.
- Etiqueta nova só para `canEditSettings`: `import-modal.tsx:401-412`, `src/lib/contacts/resolve-import-tags.ts`; etiquetas só nos contatos criados: `:414-492`.
- Pré-checagem de cota com confirmação: `import-modal.tsx:354-398`; parada no meio: `:467-472,550`.
- Consentimento não é definido no insert (`:429-437`), logo fica `unknown`.
- Verificação de números na importação: `import-modal.tsx:513-536`; rota exige admin: `src/app/api/contacts/check-queue/route.ts:41`.
- Exportação: rota `requireRole('admin')` `src/app/api/contacts/export/route.ts:111`; teto 50.000 `src/lib/contacts/export-fetch.ts:32`; campos padrão `export-fields.ts:36-52`; CSV com vírgula `export-file.ts`; colunas de etiqueta `etiqueta_{n}` (`Contacts.exportColumns.tagColumn`).

## Pendências do mantenedor

1. Política de LGPD/consentimento para listas importadas: a base orienta a só enviar marketing com autorização, sem prometer conformidade.
2. Confirmar se vale publicar recomendação de codificação "CSV UTF-8" (lida no código; não reproduzida com arquivo real do Excel).

## Bugs e textos errados na tela

- Importação por Atendente com "Verificar estes números no WhatsApp" marcado: a rota devolve 403 e a tela não avisa nada (`import-modal.tsx:525` ignora resposta não-ok).
- Exportação promete "o mesmo formato que este sistema consegue reimportar", mas as etiquetas saem como `etiqueta_N` e o importador só lê `tags`/`etiquetas`.
- Sugestão de melhoria: aceitar cabeçalho "número" (com acento).
