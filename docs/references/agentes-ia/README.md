# Agentes de IA: conjunto de referência para outros projetos

Este diretório reúne tudo o que é preciso para construir, em **outro projeto**, um sistema de gerenciamento de Agentes de IA a partir do que foi feito no **ZAP CRM BR**: a arquitetura sem o CRM, o comportamento de cada peça, o SQL e o código literais, a tela e os scripts que conferem o conjunto contra o código.

## Por onde começar

| Ordem | Arquivo                                                                          | O que traz                                                                                     |
| ----- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1     | [`agentes-ia-referencia.md`](./agentes-ia-referencia.md)                         | Entrada: arquitetura neutra, portas, segurança, adaptação, extensão, roteiro e apêndices A a F |
| 2     | [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md)         | Como cada peça funciona, seção por seção (27 seções), com contratos exatos dos módulos puros   |
| 3     | [`agentes-ia-anexo-a-sql.md`](./agentes-ia-anexo-a-sql.md)                       | SQL literal das 16 migrações da feature                                                        |
| 4     | [`agentes-ia-anexo-b-codigo.md`](./agentes-ia-anexo-b-codigo.md)                 | Código literal de 41 arquivos TypeScript centrais                                              |
| 5     | [`agents-ai-components-architecture.md`](./agents-ai-components-architecture.md) | A tela: componentes, abas e como cada um conversa com as rotas                                 |
| -     | [`scripts/`](./scripts/)                                                         | Conferência do conjunto contra o código e apoio à reprodução às cegas (abaixo)                 |

**Antes de copiar código para produção**, leia o apêndice F da referência: o código literal do Anexo B inclui os defeitos conhecidos do original, e a tabela F.1 diz em que ordem corrigi-los.

## Situação

- Código verificado no commit `2043a73`; texto revisado em 2026-11-30, com `src/`, `supabase/` e `scripts/` inalterados desde esse commit (o único ajuste posterior foi um comentário da migração 030, copiado igual no Anexo A).
- Os anexos são cópias literais conferidas por script; o banco de produção nunca foi consultado.
- A prova por reconstrução às cegas cobre 15 subseções do guia (registro no apêndice E da referência).

## Conferir o conjunto contra o código

Os scripts usam só Node (18 ou mais), sem dependências, e devem ser rodados a partir da raiz do repositório de origem, porque comparam o texto com `src/`, `supabase/` e `scripts/`:

```bash
node docs/references/agentes-ia/scripts/verificar-tudo.mjs
```

| Script                   | O que confere                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| `verificar-anexos.mjs`   | Cada bloco dos anexos A e B é idêntico ao arquivo de origem (fim de linha normalizado)                    |
| `verificar-links.mjs`    | Âncoras internas, links entre os documentos e para fora da pasta, referências "guia, seção N" e "seção N" |
| `verificar-citacoes.mjs` | Cada citação `arquivo:linha` aponta para um arquivo existente e a faixa cabe nele                         |
| `verificar-tudo.mjs`     | Os três acima, em sequência; sai com código 1 se algum falhar                                             |
| `testar-sentinela.mjs`   | Reproduz o item 3 do apêndice F (sentinela de handoff) e testa a correção proposta em F.1                 |
| `extrair-secao.mjs`      | Extrai subseções do guia para um arquivo, que é o único texto entregue ao agente na reprodução às cegas   |

**Quando rodar:** sempre que mudar código em `src/lib/ai/`, `src/app/api/ai/`, `src/components/agents/` ou uma migração de IA. Um bloco que deixa de ser idêntico, ou uma citação que sai da faixa, é o sinal de que o texto precisa ser revisto.

## Repetir a reprodução às cegas

A reprodução às cegas mede se o texto do guia basta para reescrever um módulo. O protocolo usado no apêndice E:

1. Extraia as subseções do guia que descrevem o módulo: `node docs/references/agentes-ia/scripts/extrair-secao.mjs <dir>/spec.md 8.7 8.8`.
2. Um agente **novo** recebe só esse arquivo, o diretório onde escrever e os nomes que o teste importa. Ele não pode ler o repositório, a documentação, o Anexo B nem os testes, e **nunca vê o teste**.
3. Depois que ele entrega, copie o teste original do repositório, sem alteração, para junto do módulo e execute-o num diretório fora do repositório, com um `vitest.config.ts` mínimo (`environment: 'node'`, `include: ['**/*.test.ts']`) e o `node_modules` do projeto ligado por junção ou link simbólico.
4. Registre o resultado da **primeira** execução, classifique cada falha (texto ausente, ambíguo ou escorregão do modelo) e, se corrigir o texto, meça de novo com outro agente novo.

**Cuidado com a junção do `node_modules`:** ao terminar, remova só o vínculo (no PowerShell, `(Get-Item <caminho>).Delete()`; no Unix, `rm <link>` sem `-r`). Uma remoção recursiva seguiria o vínculo e apagaria o `node_modules` do projeto.
