# Estado da entrega (2026-12-23) — interrompida por limite de uso

Nota de continuidade. **Não carregar na base.**

## Pronto

- `prompt/prompt-sistema.txt`: pronto para colar na aba Prompt (o campo aceita até 20.000 caracteres). Não testado contra o modelo.
- `fontes/como-escrever.md`: regras de formato derivadas do código.

## Falta

- Base nova em `base/` (os guias `g1` a `g9` de 2026-12-10 continuam sendo o único conteúdo, sem reconferência).
- `README.md` (carga e configuração), matriz de cobertura, avaliação ampliada, `PENDENCIAS.md` atualizado, ajuste das referências em `docs/roteiro-configuracao-assistente.md`.
- Merge na `main` e remoção do branch e do worktree.

Plano dos arquivos: 01–07 início e telas gerais; 10–13 caixa de entrada; 20–25 contatos, funis, formulários; 30–33 canais e templates; 40–45 disparos, automações, fluxos; 50–55 IA da conta e integrações; 60–64 equipe, planos, bloqueio, exclusão, o próprio assistente; um `faq-*.md` por área.

## Achados no código (valem para quem continuar)

- O prefixo do trecho é `título › cabeçalho imediato`, não o caminho inteiro de títulos (o `README.md` atual diz o contrário).
- 5 trechos entram no prompt por turno; a busca como ferramenta devolve 3 e o resultado é cortado em 4 KB. Turno: até 3 chamadas ao modelo, 3 ferramentas, 1.024 tokens de saída, 8 mensagens de histórico.
- Resposta com algo que pareça link (inclui nome de arquivo com extensão) e não esteja no prompt vira escalada ao suporte (`src/lib/ai/output-guard.ts`).
- Telefone, e-mail, CPF e qualquer sequência de 8 ou mais dígitos saem mascarados na resposta. O guia `g1` atual produziria "(ex.: [cartão])".
- O widget mostra texto puro (sem Markdown). Os guias atuais usam negrito, que apareceria como asteriscos.
- "Enviar arquivo" com Markdown preserva os cabeçalhos e usa o primeiro `#` como título: é o jeito mais prático de carregar. Perguntas e respostas também podem subir assim, uma por `##`.
- A API de plataforma (`docs/platform-api.md`) cria e atualiza documentos e prompt: dá para carregar em lote, sem o console.

## Modelo (catálogo público da OpenRouter em 2026-12-23)

- `deepseek/deepseek-v4.1-flash` existe: aceita ferramentas, contexto de 1M, raciocínio desligável (o assistente já o desliga), listado a US$ 0,13 / 0,59 por milhão de tokens. Há snapshot mais novo (`deepseek/deepseek-v4.1-flash-1214`).
- `anthropic/claude-haiku-5.5` está listado a US$ 0,10 / 0,50 e foi, na medição da SPEC 089 F0, o único barato que não inventou fato. Recomendação: comparar os dois nas mesmas perguntas antes de trocar.
- O assistente não envia `temperature`: vale o padrão do provedor.

## Bug a corrigir (não corrigido; só leitura do código, não reproduzido)

No console `/admin/assistant`, `useAssistantError()` (`src/components/platform/assistant/assistant-api.ts:57`) devolve uma função nova a cada render, e ela é dependência de `useCallback` + `useEffect` em `assistant-console.tsx:51`, `knowledge-tab.tsx:100`, `tools-tab.tsx:49`, `usage-tab.tsx:63`, `threads-tab.tsx:97` e `escalations-card.tsx:80`. Efeito esperado: recarga em laço e o indicador de carregamento na aba Conhecimento. Correção provável: memorizar a função com `useCallback`.
