# Como escrever documentos para a base do Assistente Virtual

Guia de manutenção. **Não carregar na base.** Toda regra aqui vem do código que consome a base; se o código mudar, mude a regra.

## Como o assistente lê um documento

| Passo      | O que o código faz                                                                                                                                                                                                                                                              | Onde                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Fatiar     | Corta o texto em cada cabeçalho Markdown (`#` a `######`). O prefixo do trecho é `Título do documento › cabeçalho imediato` (o cabeçalho pai de um `###` **se perde**). Trecho de até 1.200 caracteres; seção maior é partida, com 150 de sobreposição.                          | `src/lib/ai/chunk.ts`                          |
| Buscar     | Antes do modelo, entram até **10 trechos** (eram 5 até a SPEC 093 F4) (busca híbrida: semântica com distância máxima 0,55, mais palavras em português). A consulta são as últimas 3 mensagens do cliente (600 caracteres).                                                                                    | `compose.ts`, `query.ts`, migração 115         |
| Ferramenta | `search_knowledge` devolve até **3 trechos**, e o resultado inteiro é cortado em 4 KB.                                                                                                                                                                                            | `platform/assistant/tools.ts`, `ai/tools/wrap.ts` |
| Responder  | A resposta é texto puro na tela (**sem Markdown**), até 1.024 tokens.                                                                                                                                                                                                             | `components/assistant/message-list.tsx`        |
| Travas     | Resposta com **qualquer coisa que pareça link** e não exista no prompt do turno nem na mensagem da pessoa é descartada e vira escalada ao suporte. Telefone, e-mail, CPF, CNPJ, CEP, endereço e qualquer sequência de 8 ou mais dígitos são **mascarados na resposta** (`[telefone]`, `[e-mail]`).          | `ai/output-guard.ts`, `platform/assistant/link-guard.ts`, `platform/assistant/mask.ts` |

O título do documento aparece para o cliente, embaixo da resposta, em "Fontes".

## Regras de redação

1. Primeira linha: `# Título`, com até 60 caracteres, compreensível para o cliente.
2. Use `##` para as seções. Evite `###`. O cabeçalho é a pergunta do cliente ou o nome do assunto ("Como conectar o número oficial da Meta"), com até 80 caracteres, e não se repete no documento.
3. Cada seção se explica sozinha: nomeie o assunto na primeira frase. Nada de "isso", "como acima", "veja abaixo", "este recurso".
4. Corpo de cada seção com **350 a 750 caracteres**; nunca mais que 850. Seção grande vira duas, cada uma com cabeçalho próprio.
5. Só cabeçalhos, parágrafos curtos, listas numeradas (`1.`) e listas com hífen. **Sem** negrito, itálico, tabela, bloco de código, crase, link ou imagem (o cliente veria os sinais crus).
6. Rótulos da tela exatamente como aparecem, entre aspas retas: o botão "Salvar configuração". Caminhos assim: menu "Configurações" → "WhatsApp" → botão "Testar conexão com a API".
7. **Nunca** escreva domínio, endereço da web, nome de arquivo com extensão, nem nomes com ponto no meio (a trava de links descartaria a resposta; nome de arquivo comum já passa no Assistente, mas o verificador da base ainda o aponta). Escreva "arquivo CSV", "planilha do Excel". Caminho de API sem domínio pode: /api/v1/contacts.
8. **Nunca** escreva telefone, e-mail, CPF, CNPJ, CEP ou número de 8 dígitos ou mais, nem como exemplo (sairia mascarado). Formato de telefone: "55 + DDD + número" ou "55 11 9XXXX-XXXX".
9. Só o que o código ou a documentação confirmam. O que não der para confirmar fica **fora** da base e vai para as pendências. Nunca deixe `[VERIFICAR]` num arquivo de `base/`.
10. Nada interno: caminho de arquivo, variável de ambiente, nome de tabela, número de SPEC ou migração, console do dono da plataforma, nomes de chave interna de plano.
11. Problema se escreve como "Sintoma", "Causa" e "Como resolver" (passos numerados).
12. Diga o que **não** existe quando o cliente costuma procurar ("Não existe botão Cancelar na lista").
13. Traga as palavras que o cliente usa: "disparo", "campanha", "envio em massa"; "template", "modelo de mensagem"; "Kanban", "funil".
14. Recurso que depende de plano: diga que depende do plano e mande ver em "Plano e uso".
15. Português do Brasil, tratando o leitor por "você". O leitor é o Proprietário ou o Admin da conta; diga o que os outros papéis podem fazer quando importar.

## Perguntas e respostas

Os arquivos `base/faq-*.md` seguem o mesmo formato: cada `##` é uma pergunta na voz do cliente (curta) e o corpo é a resposta, em uma seção só. Termine com a linha "Outras formas de perguntar: …" quando houver jeitos bem diferentes de dizer a mesma coisa. Assim cada pergunta vira um trecho, e o documento sobe pelo botão "Enviar arquivo" (o tipo "Perguntas e respostas" do console exigiria digitar par por par).

## Quando o produto mudar

Mude o documento em `base/`, a evidência em `fontes/` e, se a resposta esperada mudar, a avaliação. Depois recarregue o documento (veja o `README.md`).
