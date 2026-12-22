# Agentes de IA: conjunto de referência para outros projetos

Este diretório reúne tudo o que é preciso para construir, em **outro projeto**, um sistema de gerenciamento de Agentes de IA a partir do que foi feito no **ZAP CRM BR**: a arquitetura sem o CRM, o comportamento de cada peça, o SQL e o código literais, a tela e os scripts que conferem o conjunto contra o código.

## Por onde começar

| Ordem | Arquivo                                                                          | O que traz                                                                                     |
| ----- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 1     | [`agentes-ia-referencia.md`](./agentes-ia-referencia.md)                         | Entrada: arquitetura neutra, portas, segurança, adaptação, extensão, roteiro e apêndices A a F |
| 2     | [`agentes-ia-guia-de-reproducao.md`](./agentes-ia-guia-de-reproducao.md)         | Como cada peça funciona, seção por seção (27 seções), com contratos exatos dos módulos puros   |
| 3     | [`agentes-ia-anexo-a-sql.md`](./agentes-ia-anexo-a-sql.md)                       | SQL literal das 16 migrações da feature                                                        |
| 4     | [`agentes-ia-anexo-b-codigo.md`](./agentes-ia-anexo-b-codigo.md)                 | Código literal de 45 arquivos TypeScript centrais                                              |
| 5     | [`agents-ai-components-architecture.md`](./agents-ai-components-architecture.md) | A tela: componentes, abas e como cada um conversa com as rotas                                 |
| -     | [`scripts/`](./scripts/)                                                         | Conferência do conjunto contra o código e apoio à reprodução às cegas (abaixo)                 |

**Para entregar o trabalho a um agente de código**, use o prompt pronto da seção 3 da referência ("Como usar este conjunto com um agente de código"): ele assume esta pasta em `docs/references/agentes-ia/` e já traz a ordem de leitura, o plano exigido antes do código e as regras sobre o apêndice F e os scripts.

**Antes de copiar código para produção**, leia o apêndice F da referência: ele diz quais defeitos o original tinha, como cada um foi corrigido (com o teste que o prova e o que muda para o usuário final) e quais **resíduos aceitos** restam. O código literal do Anexo B já é o corrigido.

## Situação

- Código verificado no commit `09624b1`, em 2026-12-22. A primeira versão do texto era de 2026-11-30 (commit `2043a73`).
- **O código de origem foi corrigido** depois dessa primeira versão (commits `b1e63cc`, `ba06a96`, `692797a` e `05139cf`: 19 dos 20 defeitos do apêndice F; um foi refutado por medição). O guia, o Anexo B e o apêndice F descrevem o código **corrigido**, os blocos dos anexos foram regenerados dele (`regenerar-anexos.mjs`) e os resíduos aceitos estão no F.4.
- Os anexos são cópias literais conferidas por script; o banco de produção nunca foi consultado.
- A prova por reconstrução às cegas cobre 16 subseções do guia (registro no apêndice E da referência; em 2026-12-22 foram repetidas a 10.1, a 15.8 e a 17.6, contra o código corrigido).

## Conferir o conjunto contra o código

Os scripts usam só Node (18 ou mais), sem dependências, e acham a raiz pela própria localização (três níveis acima da pasta do conjunto), então funcionam a partir de qualquer diretório.

- Os três `verificar-*` só fazem sentido **dentro do repositório de origem**, porque comparam o texto com `src/`, `supabase/` e `scripts/` dele. Num projeto que copiou esta pasta, eles passam a comparar com o código desse projeto e vão acusar diferenças, inclusive os links para `../../context/` e `../../spec-089-...` do arquivo da tela, que apontam para documentos do original que não vão junto.
- Os dois `testar-*` funcionam **em qualquer lugar**: terminam com código 0 quando a correção recomendada vale, e conferem que as expressões deles são as mesmas escritas na referência. A parte que mostra o comportamento atual do código de origem só aparece dentro do repositório e é informativa. `testar-guarda-links.mjs` executa o TypeScript do original apagando os tipos: sem opção no Node 22.18 ou mais e no 23.6 ou mais; nas versões 22.6 a 22.17 e 23.0 a 23.5, com `--experimental-strip-types`.

```bash
node docs/references/agentes-ia/scripts/verificar-tudo.mjs
node docs/references/agentes-ia/scripts/testar-sentinela.mjs
node docs/references/agentes-ia/scripts/testar-guarda-links.mjs
```

| Script                    | O que confere                                                                                                                                                                                                                                                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verificar-anexos.mjs`    | Cada bloco dos anexos A e B é idêntico ao arquivo de origem (fim de linha normalizado)                                                                                                                                                                                                                     |
| `verificar-links.mjs`     | Âncoras internas, links entre os documentos e para fora da pasta, referências "guia, seção N" e "seção N"                                                                                                                                                                                                  |
| `verificar-citacoes.mjs`  | Cada citação `arquivo:linha` aponta para um arquivo existente e a faixa cabe nele                                                                                                                                                                                                                          |
| `verificar-tudo.mjs`      | Os três acima, em sequência; sai com código 1 se algum falhar                                                                                                                                                                                                                                              |
| `testar-sentinela.mjs`    | Mostra a troca de passada única de antes (item 3 do apêndice F) e testa a varredura linear de F.2.1: nunca devolve o sentinela, é idempotente, não deixa tag de embrulho, devolve texto legítimo idêntico, tempo linear em entrada hostil; dentro do repositório, compara com o módulo real `untrusted.ts` |
| `testar-guarda-links.mjs` | Importa o módulo real da guarda de links (`src/lib/ai/output-guard.ts`) e reproduz a tabela de formatos do item 1 (hoje corrigida); testa a regra recomendada em F.2.2 contra a tabela e contra 28 frases comuns de atendimento                                                                            |
| `regenerar-anexos.mjs`    | Regrava os blocos literais dos anexos A e B a partir dos arquivos de origem e atualiza o "(N linhas)"; com `--check`, só lista as diferenças (depois de rodar, formate os anexos com `npx prettier --write`)                                                                                               |
| `extrair-secao.mjs`       | Extrai subseções do guia para um arquivo, que é o único texto entregue ao agente na reprodução às cegas                                                                                                                                                                                                    |

**Quando rodar:** sempre que mudar código em `src/lib/ai/`, `src/app/api/ai/`, `src/components/agents/` ou uma migração de IA. Um bloco que deixa de ser idêntico, ou uma citação que sai da faixa, é o sinal de que o texto precisa ser revisto.

## Repetir a reprodução às cegas

A reprodução às cegas mede se o texto do guia basta para reescrever um módulo. O protocolo usado no apêndice E:

1. Extraia as subseções do guia que descrevem o módulo: `node docs/references/agentes-ia/scripts/extrair-secao.mjs <dir>/spec.md 8.7 8.8`.
2. Um agente **novo** recebe só esse arquivo, o diretório onde escrever e os nomes que o teste importa. Ele não pode ler o repositório, a documentação, o Anexo B nem os testes, e **nunca vê o teste**.
3. Depois que ele entrega, copie o teste original do repositório, sem alteração, para junto do módulo e execute-o num diretório fora do repositório, com um `vitest.config.ts` mínimo (`environment: 'node'`, `include: ['**/*.test.ts']`) e o `node_modules` do projeto ligado por junção ou link simbólico.
4. Registre o resultado da **primeira** execução, classifique cada falha (texto ausente, ambíguo ou escorregão do modelo) e, se corrigir o texto, meça de novo com outro agente novo.

**Cuidado com a junção do `node_modules`:** ao terminar, remova só o vínculo (no PowerShell, `(Get-Item <caminho>).Delete()`; no Unix, `rm <link>` sem `-r`). Uma remoção recursiva seguiria o vínculo e apagaria o `node_modules` do projeto.
