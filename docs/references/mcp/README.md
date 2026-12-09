# Servidor MCP de gestão: conjunto de referência para outros projetos

Este diretório reúne o que é preciso para construir, em **outro projeto**, um servidor MCP (Model Context Protocol) que deixa assistentes de IA operarem o produto (ler, criar, editar, ligar e excluir recursos) com segurança, a partir do que foi feito no **ZAP CRM BR** (SPEC 090): a arquitetura sem o CRM, o processo de PRD e SPEC que a levou à produção, e o código literal das peças centrais.

É o par do conjunto de [Agentes de IA](../agentes-ia/README.md): aquele trata do agente que conversa com o cliente final; este, do servidor que deixa um assistente externo (Claude, Cursor, Codex…) operar o produto.

## Por onde começar

| Ordem | Arquivo                                                  | O que traz                                                                                                                                                   |
| ----- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | [`mcp-referencia.md`](./mcp-referencia.md)               | Entrada: arquitetura neutra, princípios, portas, catálogo de ferramentas, segurança (22 controles), operação, adaptação, extensão, roteiro e apêndices A a F |
| 2     | [`mcp-processo-prd-spec.md`](./mcp-processo-prd-spec.md) | O processo: modelos de PRD, SPEC, inventário F0 e roteiro manual, fases, modelo de IA por etapa, prompts prontos, economia de tokens e lições                |
| 3     | [`mcp-anexo-codigo.md`](./mcp-anexo-codigo.md)           | Código literal de 36 arquivos: servidor MCP, empacotamento, testes de aceite, guardas da API, camada de serviço e SQL da idempotência (gerado por script)    |
| -     | [`scripts/`](./scripts/)                                 | Geração e conferência do anexo; conferência de links                                                                                                         |

**Para escrever a SPEC do seu projeto**, use o prompt da seção 13.1 do processo, com o modelo mais forte disponível. **Para implementar cada fase**, o prompt da seção 3 da referência, com um modelo intermediário. Os dois supõem esta pasta em `docs/references/mcp/` e dizem o que ler, para não gastar contexto com o anexo inteiro.

**Antes de copiar código**, leia o apêndice F da referência (defeitos e riscos aceitos do original) e a seção 7 (o que é do CRM e não deve ir junto).

## Situação

- Código lido no commit `4d4a7fb` (2026-12-04), com `mcp-server/src/`, `src/` e `supabase/` sem alteração local.
- O anexo é gerado do código e conferido por script; o banco de produção não foi consultado nesta revisão.
- No original, na data desta revisão: SPEC 090 em produção (migrações 109, 113 e 114 aplicadas); roteiro manual com chave real, chaves de escopo mínimo e publicação do pacote no npm ainda pendentes (referência, apêndice D).
- Nenhum segredo, chave ou valor de ambiente aparece no conjunto.

## Conferir o conjunto contra o código

Os scripts usam só Node (18 ou mais), sem dependências, e acham a raiz pela própria localização (três níveis acima desta pasta).

```bash
node docs/references/mcp/scripts/anexo.mjs conferir
node docs/references/mcp/scripts/verificar-links.mjs
```

| Script                | O que faz                                                                                         | Onde roda                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `anexo.mjs gerar`     | Reescreve `mcp-anexo-codigo.md` a partir da lista de arquivos do próprio script                   | Só no repositório de origem                                 |
| `anexo.mjs conferir`  | Sai com código 1 se algum bloco do anexo divergir do arquivo de origem (fim de linha normalizado) | Só no repositório de origem                                 |
| `verificar-links.mjs` | Links relativos entre os documentos e para fora da pasta, e âncoras internas (`#…`)               | Em qualquer lugar (links para fora podem falhar numa cópia) |

**Quando rodar:** sempre que mudar `mcp-server/src/`, `mcp-server/*.json`, `src/lib/api/v1/`, `src/lib/service/`, `src/lib/auth/api-context.ts`, `src/lib/api-keys/scopes.ts` ou a migração 109. Se o `conferir` acusar diferença, regenere e formate (cada bloco leva `<!-- prettier-ignore -->`, então o Prettier só realinha o texto em volta e o código continua literal):

```bash
node docs/references/mcp/scripts/anexo.mjs gerar
npx prettier --write docs/references/mcp/
node docs/references/mcp/scripts/anexo.mjs conferir
```

Depois revise as fichas da seção 9 da referência e as constantes do apêndice B que tocam a peça alterada.

Num projeto que copiou esta pasta, o `anexo.mjs` não tem os arquivos de origem e falha por isso, como esperado: não o use como checagem do seu código.
