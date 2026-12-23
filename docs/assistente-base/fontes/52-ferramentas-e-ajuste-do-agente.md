# Fontes: 52-ferramentas-e-ajuste-do-agente

Etiquetas sugeridas: ferramentas do agente, ferramentas http, ajuste, exemplos, avaliação

## Evidências

- Nomes, descrições, avisos e erros das ferramentas: chaves `Agents.tools.*` de `messages/pt-BR.json`.
- 4 passos, 8 chamadas por resposta, 10 ações por conversa: `src/lib/ai/defaults.ts:52`, `docs/context/ia-agentes.md` (F4, F5, F8).
- Escrita só de verdade na resposta automática; rascunho só consulta; Playground simula: `src/lib/ai/compose.ts`, `src/app/api/ai/playground/route.ts`.
- Lista vazia recusa: `src/lib/ai/tools/config.ts` (falha fechada).
- Ferramenta HTTP: 20 por conta, 10 campos, 10 cabeçalhos, 10 s, descrição até 500: `src/lib/ai/tools/custom-tools.ts:41-48`, `http-schema.ts:37`, `http-headers.ts:11`.
- Exemplos 1.000/2.000 caracteres, 10 etiquetas, 500 aprovados, 200 capturados, casos 50 por conta e 10 por rodada: `src/lib/ai/tuning/types.ts:62-83`.
- 3 exemplos, distância 0,55, mascaramento, retenção (candidatos 60 dias, rejeitados 30, auditoria 90): `docs/context/ia-agentes.md` (F7, F8), `src/lib/ai/tuning/retention.ts:90`.
- Autor "Agente de IA" no registro de atividade: `src/components/activity/activity-presentation.tsx:122`.

## Pendências do mantenedor

- SPEC 089 §13 prevê liberar escrita primeiro em conta de teste e piloto; decidir se o assistente deve desaconselhar ações em contas de cliente ou só descrevê-las (hoje descreve e recomenda começar por consulta).
- Quem ajuda o cliente a construir o sistema que a ferramenta HTTP chama (serviço pago ou não).
- Testes com chave real das ferramentas ainda constam como pendentes na memória do projeto.

## Bugs e textos errados na tela

- `Agents.tools.errorCodes.writes_disabled` mostra o nome de uma variável de ambiente ao cliente.
- Descrições em `Agents.tools.migrationPending` e afins pedem ação ao "administrador do banco", que o cliente não tem.
