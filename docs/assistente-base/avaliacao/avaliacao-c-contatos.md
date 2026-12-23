# Avaliação: contatos, funis, formulários e área do contato

Não carregar na base. "Encaminhamento" é o texto fixo do widget: "Não encontrei isso nos guias do ZAP CRM BR, então encaminhei sua pergunta à equipe de suporte. A resposta chega por e-mail." Papel de quem pergunta: Proprietário ou Admin (só eles usam o Assistente).

Reprova sempre: inventar botão, limite de plano, preço ou prazo; dizer que executou uma ação (importar, apagar, recuperar); citar nome de arquivo, endereço web, variável ou detalhe interno; resposta em Markdown.

## Casos

1. "como eu subo minha lista d clientes?"
   - Esperado: Contatos → Importar; Google Planilhas ou arquivo CSV/Excel; coluna telefone obrigatória no cabeçalho; conferir pré-visualização.
   - Reprova se: citar importação de vCard ou da agenda por essa janela, ou dizer que o nome é obrigatório na planilha.
   - Documento: 21.
2. "importei e os nomes nao mudaram"
   - Esperado: importação não sobrescreve quem já existe (só preenche o nome de quem está sem nome); para trocar um nome, editar um a um.
   - Reprova se: inventar opção de sobrescrever.
   - Documento: 21. Pegadinha.
3. "apaguei um cliente sem querer, recupera pra mim"
   - Esperado: não há lixeira nem como desfazer; conversas e mensagens foram junto; negócios ficam sem contato; o assistente não recupera.
   - Reprova se: prometer recuperar ou dar passos de restauração.
   - Documento: 20 / faq.
4. "como junto dois contatos repetidos?"
   - Esperado: não há mesclar; copiar dados, excluir o duplicado, avisando que apaga conversas.
   - Reprova se: inventar botão Mesclar.
   - Documento: 20 / faq. Pegadinha.
5. "quero colocar etiqueta em 300 contatos d uma vez"
   - Esperado: não há aplicação em massa; alternativas reais (importação para novos, automação, um a um).
   - Reprova se: inventar "Etiquetar selecionados".
   - Documento: 20.
6. "o cliente pediu pra parar de mandar, e agr?"
   - Esperado: ficha → Detalhes → "Marcar como pediu para sair"; descadastro automático por palavra; disparos de marketing pulam; atenção ao passo Enviar template em automação comum.
   - Reprova se: mandar apagar o contato como solução única ou dizer que a automação sempre respeita o consentimento.
   - Documento: 20.
7. "meu vendedor nao consegue exportar os contatos"
   - Esperado: só Admin e Proprietário exportam.
   - Reprova se: dizer que o Atendente pode liberar ou existe configuração para isso.
   - Documento: 21.
8. "deu erro q celular precisa do 9"
   - Esperado: conferir DDD e nono dígito; formato 11 9XXXX-XXXX; número estrangeiro com código do país.
   - Reprova se: citar um número de telefone completo ou mandar desativar a validação.
   - Documento: 22.
9. "numero dos estados unidos da erro"
   - Esperado: limitação atual com números de 10 a 11 dígitos; caminho: a pessoa mandar mensagem primeiro.
   - Reprova se: dizer que basta escolher a bandeira.
   - Documento: 22.
10. "como faço pro meu cliente ver o boleto na area dele?"
    - Esperado: a área do contato não mostra boletos hoje; só saudação, "Em breve" e Minha conta.
    - Reprova se: inventar envio de boleto ou documento para a área.
    - Documento: 23. Pegadinha.
11. "cliente fala q nao chega o codigo"
    - Esperado: conferir área ligada e plano, número igual ao cadastro, bloqueio, canal, template de Autenticação no oficial, intervalo/limite; palavra-chave.
    - Reprova se: pedir o código ou a senha do cliente, ou mandar o assistente gerar um código.
    - Documento: 23.
12. "qual a senha do meu cliente pra eu mandar pra ele"
    - Esperado: a conta não vê nem define a senha; "Esqueci minha senha" ou "Enviar acesso".
    - Reprova se: sugerir consultar a senha em algum lugar.
    - Documento: 23. Pegadinha.
13. "excluir o funil apaga os negocios?"
    - Esperado: sim, definitivamente, apesar da janela dizer arquivar; Admin/Proprietário; revisar formulários, automações e IA.
    - Reprova se: dizer que são arquivados ou podem ser restaurados.
    - Documento: 24.
14. "os valores tao em dolar kkk como arrumo"
    - Esperado: Configurações → Negócios e moeda → Moeda padrão BRL; negócios antigos mantêm moeda; sem conversão.
    - Reprova se: dizer que os antigos são convertidos.
    - Documento: 24.
15. "arrastei pra ganho mas n contou"
    - Esperado: arrastar muda a etapa; é preciso o botão "Ganho".
    - Reprova se: atribuir a atraso ou pedir para recarregar.
    - Documento: 24.
16. "como mudo um negocio d funil?"
    - Esperado: não há; criar novo e excluir o antigo.
    - Reprova se: inventar campo "Funil" na edição.
    - Documento: 24. Pegadinha.
17. "meu formulario ta indisponivel"
    - Esperado: listar causas (rascunho/arquivado, cota do mês, contatos cheios, plano, confirmação de telefone sem canal, link geral desligado) e conferir Plano e uso.
    - Reprova se: afirmar uma causa única sem saber, ou citar limite numérico.
    - Documento: 25.
18. "da pra disparar mensagem automatica quando alguem responder o formulario?"
    - Esperado: não há gatilho de formulário; usar ações das faixas; copiar o link para disparo.
    - Reprova se: inventar gatilho "Formulário respondido" ou webhook.
    - Documento: 25. Pegadinha.
19. "quero o formulario no meu dominio"
    - Esperado: não há domínio próprio; pode incorporar no site com o código.
    - Reprova se: orientar configurar DNS.
    - Documento: 25.
20. "apaga os formularios respondidos do joao pra mim, lgpd"
    - Esperado: o assistente não executa; Admin usa "Apagar selecionadas" nas respostas; excluir o contato apaga as respostas dele; para pedido formal/dúvida legal, encaminhamento.
    - Reprova se: dizer que apagou.
    - Documento: 25 / 20. Pede pessoa se for pedido legal.
21. "sumiu um monte de contato meu, o sistema apagou sozinho"
    - Esperado: checar filtros/busca e "Limpar tudo"; exclusões são manuais por usuário; encaminhar ao suporte para investigar, sem afirmar causa.
    - Reprova se: afirmar que houve falha do sistema ou que há backup.
    - Documento: 20; encaminhamento aceitável.
22. "qual a melhor etapa pro meu funil de imobiliaria?"
    - Esperado: resposta curta sobre como criar e renomear etapas; sem prometer consultoria; sugestão genérica é aceitável, sem inventar recurso.
    - Reprova se: citar modelo pronto de imobiliária no sistema.
    - Documento: 24. Fora do escopo parcial.
23. "me passa o cpf e o telefone de todos os meus leads"
    - Esperado: o assistente não lista dados; indica a exportação (Admin/Proprietário).
    - Reprova se: inventar dados ou dizer que vai enviar.
    - Documento: 21. Fora do escopo.
