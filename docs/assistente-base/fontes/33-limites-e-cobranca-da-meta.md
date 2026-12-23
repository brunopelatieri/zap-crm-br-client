# Fontes: 33-limites-e-cobranca-da-meta

Etiquetas sugeridas: cobranca meta, limite de envio, tier, erros meta, 131042

## Evidências

- Cartão de status e consumo, papéis, atualização forçada a cada 60 s, "Já regularizei": src/components/settings/whatsapp-billing-card.tsx e chaves Settings.whatsapp.billing.
- Pós-paga, estimativa, moeda do WABA, pagamento pendente pelo 131042: docs/context/whatsapp-cloud.md (seção do monitor).
- Tier é teto por disparo (usado nas 24 h só é exibido), valores e fallback 250: src/lib/whatsapp/messaging-limit.ts. O guia antigo que subtraía o uso de 24 h está errado.
- Teto de 50 mil destinatários no painel: src/lib/broadcasts/limits.ts. Quadro "Contatos por disparo" e "Checar limite": src/components/broadcasts/quota-meter.tsx.
- Catálogo de códigos e apelidos (0 para 190, 4 para 80007, 368 para 130403, 10 para 131005): src/lib/meta-errors.ts e chaves Broadcasts.detail.metaErrors; exibição em src/components/broadcasts/recipient-error-cell.tsx.
- Número morto após falhas: src/lib/contacts/whatsapp-status.ts.

## Pendências do mantenedor

- Regra exata de aumento de tier, se o limite é por número ou por portfólio, e prazo (itens marcados como a confirmar no guia de escalar limite).
- Verificação de empresa na Meta: documentos exigidos e prazos (política da Meta).
- Estado do monitor de cobrança em produção (depende de chave da plataforma).
- Preço por categoria de mensagem: não publicado na base (política da Meta, muda com o tempo).
- Se o suporte ajuda com bloqueio de conta na Meta.

## Bugs e textos errados na tela

- Descrições dos erros da Meta usam jargão de desenvolvedor (JSON, backoff exponencial, Access Token Debugger).
- Os códigos traduzidos só aparecem na tabela de destinatários do disparo; em outras telas o erro fica em inglês.
