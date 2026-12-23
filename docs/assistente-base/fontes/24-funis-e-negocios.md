# Evidências de base/24-funis-e-negocios.md

Nota interna. Não carregar na base.

Etiquetas sugeridas: funil de vendas, negócios, kanban, moeda, ganho e perdido

## Evidências

- Seletor, ordem por criação, seed "Funil de Vendas" quando não há funil: `src/app/(dashboard)/pipelines/page.tsx` (loadPipelines `order('created_at')`, seedDefaultPipeline).
- Etapas padrão: `src/lib/pipelines/default-stages.ts`.
- RLS: ler membro; negócios insert/update/delete agent+; funis e etapas admin+: `supabase/migrations/017_account_sharing.sql:466-475,554-560`.
- Excluir funil apaga negócios em cascata: `supabase/migrations/001_initial_schema.sql:270`; `pipeline-settings.tsx` handleDeletePipeline.
- Etapa só exclui vazia; adicionar/excluir etapa grava na hora: `pipeline-settings.tsx` (handleAddStage, handleRemoveStage).
- Indicadores e peso por etapa: `src/components/pipelines/pipeline-analytics.tsx`; total da coluna soma tudo: `pipeline-board.tsx`.
- Campos do negócio, lista de contato sem busca, status: `src/components/pipelines/deal-form.tsx`.
- Novo negócio na conversa: `src/components/inbox/contact-sidebar.tsx` e `deal-picker/deal-picker-dialog.tsx`.
- Automação `create_deal`: `src/lib/automations/engine.ts:872-896`; formulário: `src/lib/forms/apply-band.ts:141-156` (moeda BRL fixa); IA: `src/lib/ai/tools/deal-writes.ts`.
- Moeda padrão inicial USD: `supabase/migrations/021_account_default_currency.sql:24`.
- Contato excluído mantém negócio (ON DELETE SET NULL, migração 004).

## Pendências do mantenedor

1. Conta nova nasce com moeda USD; decidir se o padrão no Brasil deve ser BRL.
2. Recuperação de funil excluído por engano: hoje não há; decidir o que o suporte responde (backup).

## Bugs e textos errados na tela

- `Pipelines.settings.deletePipelineDesc` diz "arquivar" mas apaga os negócios.
- Visualizador/Atendente veem "Gerenciar funis": salvar/excluir sem permissão mostra "Funil salvo"/"Funil excluído" sem gravar (update/delete de 0 linhas não dá erro). Visualizador pode arrastar cartão e salvar negócio com falso sucesso.
- Botão de adicionar da coluna e menu "Gerenciar funis" não passam por GatedButton.
- Conta nova em pt-BR tem moeda padrão USD.
- Negócio criado por formulário ignora a moeda padrão da conta (sempre BRL).
- Lista de contatos do formulário de negócio sem busca e sujeita ao limite padrão de linhas da API (contas grandes podem não ver todos).
- "Ganhos/Perdidos este mês" usam a última alteração do negócio: editar um ganho antigo o conta de novo no mês atual.
