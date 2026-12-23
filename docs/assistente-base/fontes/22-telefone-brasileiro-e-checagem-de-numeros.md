# Evidências de base/22-telefone-brasileiro-e-checagem-de-numeros.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: telefone, DDD, nono dígito, número inválido, verificar WhatsApp

## Evidências

- Formato canônico e máscara: `docs/context/contatos-audiencia.md` (Telefone), `src/lib/phone/br.ts:197-216` (exibição); lista mostra `contact.phone` cru (`contacts/page.tsx:818`), ficha usa `formatPhoneForDisplay`.
- Regras de DDD, nono dígito, fixo/legado, zero de tronco, estrangeiro: `src/lib/phone/br.ts:47-189`.
- Força da validação por caminho: formulário bloqueia (`contact-form.tsx:207-235`), importação pula (`src/lib/audience/normalize.ts:84-99`), inbound nunca valida (`src/lib/channels/ingest.ts:669-722`), API só normaliza.
- Casamento por últimos 8 dígitos no inbound: `src/lib/contacts/dedupe.ts:35-58`, `phonesMatch` em `src/lib/whatsapp/phone-utils.ts`; `find` devolve o primeiro que casar.
- Número morto: `src/lib/contacts/whatsapp-status.ts:1-27,128-131,135-240`; reativar na ficha (`contact-detail-view.tsx`).
- Verificação: `src/app/api/contacts/check-queue/route.ts` (admin+), instância `check_enabled` conectada (`src/lib/evolution/check-instance.ts`), limites (`check-limits.ts`, `src/lib/limits/registry.ts:256-320`), botão nas instâncias (`whatsapp-qrcode-config.tsx`, `RequireRole`/`canEditSettings`).
- Captação: toggle "Importar contatos deste telefone"; janela padrão 0h-6h (`limits/registry.ts:362-376`, `harvest-window.ts`); teto por instância (`evolution_harvest_max_per_instance`, padrão 500); promover/ignorar admin+ (`src/app/api/evolution/harvested/{promote,ignore}/route.ts`); lista viewer+.
- Estrangeiros 10-11 dígitos tratados como BR: verificado executando `normalizeContactPhone` em 2026-12-23 (EUA, Espanha e Uruguai recusados; Portugal, Argentina e Reino Unido aceitos).

## Pendências do mantenedor

1. Corrigir (ou assumir como limitação) números estrangeiros de 10-11 dígitos.
2. Decidir se publica os limites padrão de verificação (60 por hora, 300 por dia, 5 s de intervalo no código; ajustáveis por deploy e conta). A base não cita números.
3. O casamento por 8 dígitos no inbound pode juntar pessoas diferentes; a base manda falar com o suporte.

## Bugs e textos errados na tela

- Cadastro manual e importação recusam (ou prefixam 55 em) números estrangeiros com 10-11 dígitos, mesmo digitados com "+"; editar contato estrangeiro criado por mensagem também fica bloqueado.
- Inbound casa contato pelos últimos 8 dígitos sem preferir o casamento exato (`findExistingContact`), podendo anexar a mensagem ao contato de outro DDD.
- Na aba "Importados do telefone", quem não é Admin vê os botões habilitados e recebe erro em inglês ao usar (a confirmar no navegador).
