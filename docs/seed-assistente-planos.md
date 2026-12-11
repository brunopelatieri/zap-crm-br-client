# Liberar o assistente da plataforma: piloto por conta, depois por plano

> SPEC 091 §10 (valores ratificados) e A-18 (o assistente não liga sozinho). Complementa a etapa 9 de [`roteiro-configuracao-assistente.md`](./roteiro-configuracao-assistente.md). Nada aqui é migração: os arquivos ficam em `supabase/setup/` e só o mantenedor os aplica, pelo SQL Editor do `vn`.

## Os três arquivos

| Arquivo                                    | Faz                                                                                                                                      | Escreve? |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `supabase/setup/assistente-piloto.sql`     | Liga o assistente em 1 ou 2 contas pela exceção (`limit_overrides`): recurso `true` e 100 mensagens/mês                                  | sim      |
| `supabase/setup/plans-seed-assistente.sql` | Liga por plano: Grátis 20, Essencial 100, Profissional 300, Empresarial 1.000, `vn_personal` 300. Sai **travado** (`v_confirmo_etapa_9`) | sim      |
| `scripts/verify-seed-assistente.sql`       | Ensaio dos dois acima no banco real, **sempre revertido** (termina em `RAISE EXCEPTION`)                                                 | não      |

Os dois de escrita mesclam jsonb com `||`: nenhuma outra chave, preço, nome ou ordem muda. Rodar de novo não muda nada. Qualquer problema vira erro (`*_ABORTADO`, `*_FALHOU`, `SEED_ASSISTENTE_BLOQUEADO`) e o Postgres desfaz tudo. Cada alteração grava uma linha em `platform_audit_log` com `actor = sql:setup/...`.

Fora do seed, de propósito: `unlimited` (inativo), `valen_ranch_personal` (cliente real: só por decisão explícita do mantenedor, descomentando a linha dele na lista) e `enterprise`, que não existe no `vn` e vira `SKIP` (o seed nunca cria plano).

## Ordem

1. **Ensaio:** rode `scripts/verify-seed-assistente.sql`. Esperado: `S_SEED_ASSISTENTE_TESTE_REVERTIDO … Falhas: 0`. Nada fica gravado.
2. **Piloto:** em `assistente-piloto.sql`, ache o id da conta pela consulta do cabeçalho, preencha `v_accounts` (no máximo 2, só contas do mantenedor, sem cliente real) e rode. Quem testa precisa ser `owner` ou `admin` da conta.
3. **Avaliação das 30 perguntas e roteiro T-01…T-22** (etapas 8 e 9 do roteiro), com o interruptor **Assistente ligado** no console. Sem o interruptor ligado, nem o piloto vê o widget.
4. **Plano, só com a etapa 9 cumprida:** rode o `verify` de novo, mude `v_confirmo_etapa_9` para `true` em `plans-seed-assistente.sql` e rode. Se quiser liberar um plano de cada vez (o roteiro recomenda deixar o Grátis por último), comente os outros da lista. O resultado lista cada plano, o `SKIP` e quantas contas têm exceção própria (a exceção do piloto continua vencendo o plano).
5. **Volta do piloto (opcional):** `v_acao := 'reverter'` no piloto, com os mesmos ids, para que essas contas sigam o plano.

## Como medir o custo

- **Console:** `/admin/assistant`, aba **Uso** (tokens e custo por dia e por conta, contra o orçamento diário).
- **OpenRouter:** o painel da chave exclusiva do assistente (limite de US$ 5/mês) é o teto real. Ele e a aba **Uso** precisam bater.
- **SQL, somente leitura**, por conta e por dia (América/São Paulo):

  ```sql
  select account_id,
         date_trunc('day', created_at at time zone 'America/Sao_Paulo') as dia,
         count(*) as turnos, sum(total_tokens) as tokens, sum(cost_usd) as custo_usd
    from platform_assistant_usage
   group by 1, 2
   order by 2 desc, 4 desc;
  ```

  Mensagens do mês contra a quota: `select account_id, value from account_usage_counters where metric = 'assistant_messages:' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM');`

## Como desligar

| Escopo                       | Como                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Tudo, na hora                | `/admin/assistant` → Configuração → **Assistente ligado** desligado. Não precisa de SQL (roteiro, etapa 10).                                 |
| Um plano                     | `/admin/plans` → desmarcar `platform_assistant_enabled`, ou `plans-seed-assistente.sql` com `v_acao := 'reverter'` e só esse plano na lista. |
| Todos os planos do seed      | `plans-seed-assistente.sql` com `v_acao := 'reverter'` (não exige a confirmação da etapa 9).                                                 |
| Uma conta do piloto          | `assistente-piloto.sql` com `v_acao := 'reverter'` e o id dela. A conta volta ao que o plano diz.                                            |
| Uma conta, mesmo com o plano | Exceção `platform_assistant_enabled: false` na conta (console, ou `limitOverrides` pela API): a exceção vence o plano.                       |

Chave ausente = desligado e quota 0 (falha fechada). Reverter nunca liga nada.
