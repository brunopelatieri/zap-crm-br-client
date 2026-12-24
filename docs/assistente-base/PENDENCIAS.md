# Pendências: o que só o mantenedor responde

Não carregar na base. Atualizado em 2026-12-23. Enquanto não houver resposta, a base **não afirma nada** sobre o assunto e o assistente encaminha ao suporte.

Ao responder: edite o documento citado (ou preencha o [modelo de suporte e política comercial](./modelos/suporte-e-politica-comercial.md)), rode o script de carga e ajuste o caso correspondente na avaliação.

## Primeiro: sem isto o assistente encaminha muita coisa

1. **Suporte:** a base já ensina o botão "Falar com o suporte" (documento 65). Falta: há outro canal oficial, qual o horário e há prazo de resposta a informar? O `support_email` da plataforma está preenchido? Vale também para quem não consegue entrar ou perdeu o e-mail de login. (02, 61, 62, 64)
2. **Preço e pagamento:** formas de pagamento, quem emite a cobrança, nota fiscal, desconto, reembolso e cancelamento. (61)
3. **Vencimento:** há carência? O cliente é avisado? Hoje não achei e-mail de aviso para ele. (61)
4. **Planos:** existe período de teste? Qual o prazo de aprovação de uma troca de plano e de revisão de um bloqueio? (61, 62)
5. **Recursos por plano:** área do contato, formulários, Fluxos e Disparos valem em quais planos? O painel não bloqueia Fluxos e Disparos (só a API), e "API pública" e "Webhooks de saída" aparecem nos planos sem bloqueio no código. É intencional? (43, 44, 54, 61)
6. **Titularidade:** como o cliente pede a troca de Proprietário? Não há tela. (60)

## Privacidade, dados e LGPD

7. Política de privacidade, onde os dados ficam, backup e restauração: o que o suporte pode prometer a quem apagou algo sem querer? (06, 20, 24)
8. Prazos reais de retenção em produção, o que a equipe da plataforma consegue ver e quem é o encarregado (LGPD). A auditoria de exclusão guarda o e-mail do titular. (06, 63)
9. Formulários criam contato antes do envio completo, e a área do contato tem texto de termos: há texto legal aprovado? (23, 25)
10. Texto sobre os dados enviados ao provedor de inteligência artificial. (50, 64)
11. O Atendente pode excluir contato, apagando conversas de outros atendentes, e vê a base inteira de contatos. É intencional? (20, 60)

## WhatsApp e Meta

12. Quando o cliente precisa de App ID e App Secret próprios? (30)
13. O assistente orienta a escolha entre Marketing e Utility? A base traz só a regra geral, **sem confirmação no código**. (32)
14. Template "Desativado": criar outro, recurso na Meta ou suporte? (32)
15. Regra de aumento de tier e verificação de empresa: falar ou não? (33)
16. Mesmo número nos dois canais: pode? (30, 31)
17. Grupos no QRCode são atendidos? Há a opção de ignorar grupos. (31)
18. O monitor de cobrança da Meta está ligado em produção? (05, 33)

## Comportamento do produto (confirmar antes de o assistente explicar)

19. Resposta de cliente em conversa encerrada não a reabre: é intencional? (10)
20. O sistema não envia "visto" (no QRCode há opção na instância): como explicar? (11)
21. Não há como iniciar pela tela uma conversa de texto livre em QRCode com contato novo. Confirmar. (12)
22. Disparo preso em "Enviando" e agendamentos parados: qual o procedimento de suporte? Quando o processamento volta, os atrasados devem sair (há risco de envio em dobro)? (41, 45)
23. Reengajamento e horários dependem do agendador e do fuso do servidor: confirmar o fuso. (43, 45)
24. Criar cancelar e duplicar disparo, ou corrigir as telas que citam essas ações? (41)
25. Fluxo "Somente manual": remover o gatilho ou criar botão de iniciar? (44)
26. "Rodízio": corrigir ou remover? (13, 43)
27. Conta nova nasce em dólar: trocar o padrão para real? (04, 24)
28. Link pessoal de formulário só existe via API: ganha botão? (25)
29. "Sair" encerra a sessão em todos os aparelhos: é o desejado? (02)
30. Modelos de e-mail de confirmação e de redefinição de senha (Supabase): revisados? (02)

## Integrações

31. Publicar o servidor MCP, ou como o cliente recebe a extensão? (55)
32. Como o cliente recebe o endereço da documentação da API? O assistente não pode escrever links. (54)
33. Preço e serviço de instalação de integrações. (55)
34. O fluxo de n8n versionado grava direto no banco com chave de serviço: atualizar ou retirar? (55)
35. Disparo imediato pela API não confere janela, descadastro nem limite da Meta: intencional? (54)
36. Testar as ferramentas do agente com chave real antes de incentivar ações. (52)

O passo "Enviar template" de automação, a mensagem pela API e o webhook de entrada também não conferem quem pediu para sair: o produto deve passar a bloquear? (20, 43, 53, 54)

## Sobre o assistente

37. Atendente e Visualizador devem poder usá-lo no futuro? (64)
38. Ligar as ferramentas de diagnóstico no console (estão desligadas por padrão).
39. Modelo: manter o Haiku 5.5 ou trocar pelo DeepSeek V4.1 Flash depois de comparar (ver o [README](./README.md)).
40. Rodar a avaliação no widget com o prompt novo e o modelo de produção: as 41 perguntas de ajuste e os 39 casos reservados. Olhar em especial se algum caso de diagnóstico vira encaminhamento por limite de passos (o prompt novo consulta o diagnóstico e depois busca nos guias, o que usa duas das três chamadas).
41. ~~Trocar por casos novos os 14 casos do reservado que já foram usados para ajuste.~~ Feito em 2026-12-24 (SPEC 093, F0): entraram R40 a R53, os 14 antigos ficaram em `avaliacao/reservado.json`, no bloco `aposentados`, e valem como casos de ajuste. Os novos ainda não foram rodados: a primeira nota deles sai na próxima medição ([`../spec-093-f0-medicoes.md`](../spec-093-f0-medicoes.md), §7).
42. Decidir sobre os achados de código da medição ([`fontes/bugs-encontrados.md`](./fontes/bugs-encontrados.md)): datas e trava de links corrigidas em 2026-12-24; faltam o widget que não diz o motivo do encaminhamento e "Sou o Assistente" que vira "Sou o [nome]". O prompt contorna parte deles; a correção é no código.

## Limites desta entrega

- Tudo foi conferido **só no código** e nos `docs/`: nada foi exercitado na tela, o banco `vn` não foi consultado e nada foi carregado no console. **Atualização de 2026-12-24:** os 46 documentos foram carregados em produção (950 fatias, todos indexados) e a recuperação foi medida na busca real ([`../spec-093-f0-medicoes.md`](../spec-093-f0-medicoes.md), §2.5 e §3.4). O prompt ainda não foi colado no console.
- Teste por aproximação (2026-12-23): substituído pela medição de 2026-12-24 ([`avaliacao/medicao-2026-12-24.md`](./avaliacao/medicao-2026-12-24.md)), fora do produto: turno montado pelo código do produto, busca **só por palavras**, ferramentas simuladas, um Claude Haiku respondendo e um juiz às cegas. Prompt antigo contra o novo: 35 → 36 de 41 no conjunto de ajuste e 27 → 32 de 39 no conjunto reservado (escrito antes de mexer no prompt), com 3 → 0 encaminhamentos à toa e 100 → 27 chamadas de ferramenta. **Não vale como nota do produto**: não é o modelo de produção, a busca real é outra e a amostra é pequena. A versão publicada do prompt tem correções feitas depois desse placar, conferidas só em 24 casos.
- As perguntas da avaliação **não são de clientes reais**.
- A recuperação real (embeddings) só se mede no cartão **Testar recuperação**.
- Bugs e textos errados achados no caminho: [`fontes/bugs-encontrados.md`](./fontes/bugs-encontrados.md). O mais sério ainda aberto: envios que não conferem quem pediu para sair (as rotas da Meta sem checagem de papel foram corrigidas em 2026-12-23).
