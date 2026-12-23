# Formulários de captação de leads

## O que são os formulários de captação

Os formulários, no menu "Formulários", são páginas de uma pergunta por tela, feitas para celular, para captar leads. Você compartilha o link, o QR code ou coloca o formulário no seu site. Toda resposta fica ligada a um contato: o contato é criado ou atualizado pelo telefone informado. A pontuação das respostas pode etiquetar o contato, criar um negócio, atribuir e avisar membros da equipe.

## Quem pode usar e o que o plano libera

Formulários dependem do plano. Quando não estão incluídos, aparece "Formulários não estão incluídos no seu plano"; só o proprietário da plataforma libera. O plano pode limitar a quantidade de formulários, as respostas por mês e o espaço de arquivos enviados; confira em "Plano e uso". Criar, editar, publicar, arquivar, excluir, exportar e apagar respostas exige Admin ou Proprietário. Os demais membros podem ver as respostas.

## Como criar e publicar um formulário

1. Abra "Formulários" e clique em "Novo formulário".
2. Escolha um modelo: "Em branco", "Captação de lead", "Pesquisa de satisfação" ou "Inscrição em evento".
3. Se quiser, dê um nome e escolha o "Idioma do formulário".
4. Ajuste os blocos e salve em "Salvar".
5. Clique em "Publicar".

Enquanto estiver como "Rascunho", quem abrir o link vê a página de indisponível. Depois de publicar, use "Compartilhar".

## Tipos de blocos do formulário

Cada bloco é uma tela. Os tipos são: "Texto curto" (com máscara opcional de CPF ou CEP), "Texto longo", "E-mail", "Telefone", "Número", "Data", "Escolha única", "Múltipla escolha", "Lista suspensa", "Sim / Não", "Nota" (escala até 10), "Envio de arquivo", "Declaração" (só texto e mídia) e "Consentimento" (precisa ser aceito e pode registrar o opt-in). As máscaras só formatam, não validam o documento. Cada formulário aceita até 100 blocos.

## O bloco de telefone e a identidade do contato

Se o formulário aceita o link geral, precisa de um bloco "Telefone" marcado como "Usar como identidade do contato", e ele deve ser a primeira pergunta. Não pode depender de outra resposta nem ser duplicado. É pelo telefone que o sistema encontra ou cria o contato. Atenção: o contato é registrado logo que o telefone é informado, mesmo que a pessoa abandone o formulário antes de enviar.

## Como salvar respostas no cadastro do contato

No bloco, em "Salvar no contato", escolha onde gravar a resposta:

- nome, e-mail ou empresa do contato;
- "Opt-in do contato (consentimento)";
- um "Campo personalizado", criado antes em "Configurações";
- "Etiqueta por opção", uma etiqueta para cada resposta.

Sem mapear, a resposta fica só no formulário. Por padrão, o campo só é preenchido se estiver vazio; ligue "Sobrescrever o valor existente" para substituir. Etiquetas são só adicionadas, nunca removidas.

## Lógica condicional do formulário

Na aba "Lógica", você pode mostrar um bloco só se uma resposta anterior atender a uma condição ("for", "não for", "contiver" ou "foi respondido"), ou fazer uma opção pular para um bloco mais à frente. As condições só olham para blocos anteriores e os pulos só vão para frente. Blocos de "Múltipla escolha" não podem pular.

## Classificação por pontuação e ações automáticas

Na aba "Classificação", dê pontos às opções, números ou notas e crie faixas (até 20). A primeira faixa começa em 0, a última fica sem máximo e não pode haver buracos nem sobreposição. Cada faixa pode:

1. Adicionar etiquetas ao contato.
2. Criar um negócio, escolhendo funil, "Etapa" e título.
3. Atribuir o negócio a um membro ou em "Rodízio entre os membros".
4. "Notificar membros" dentro do painel.

## Aparência, telas de início e agradecimento

Na aba "Tema" você escolhe o logo, as cores, a fonte, os cantos, a tela de boas-vindas e a tela de agradecimento. Nesta última, pode ligar o "Botão para falar no WhatsApp", que abre uma conversa com o número padrão da conta e uma mensagem já preenchida, e "Redirecionar depois do envio", para um endereço que comece com https, após 3 segundos. Imagens podem ter até 5 MB; vídeos, só do YouTube ou do Vimeo.

## Compartilhar o link e o QR code

No formulário publicado, clique em "Compartilhar". Você pode copiar o "Link", usar o QR code com "Baixar o QR code" ou copiar o código para incorporar no site. O endereço do link é definido em "Endereço do link", na aba "Configurações" do construtor, com 3 a 60 letras minúsculas, números e hífens. Mudar o endereço de um formulário publicado quebra os links já compartilhados. Não há domínio próprio para formulários hoje.

## Como incorporar o formulário no seu site

1. Na aba "Configurações" do construtor, em "Incorporar em um site", cadastre o endereço do site, começando com https e sem caminho, e clique em "Adicionar".
2. Salve o formulário.
3. Em "Compartilhar", use "Copiar o código" e cole na página do site.

Podem ser cadastrados até 10 sites. Sem cadastro, o navegador bloqueia o formulário dentro do site.

## Link pessoal por contato

O painel gera só o link geral. O link pessoal, que reconhece o contato e não pede o telefone, é gerado pela API da conta (recurso de formulários) e tem validade de 1 a 365 dias. Em "Configurações" do construtor, "Aceitar o link genérico" desligado faz o formulário funcionar só com links pessoais; quem abrir o link geral verá a página de indisponível. "Confirmar o telefone mesmo com link pessoal" pede o número mesmo assim.

## Proteção contra robôs e telefone falso

Todo formulário já tem um campo escondido, um tempo mínimo de preenchimento e um limite de envios por conexão de internet. Se disponível na instalação, ligue o "Cloudflare Turnstile". Ligando "Confirmar o telefone pelo WhatsApp", no link geral a pessoa precisa mandar um código do próprio WhatsApp para o número da conta antes de o contato ser gravado; o código vale 10 minutos. Isso exige um canal conectado, senão o formulário aparece indisponível.

## Página "Este formulário não está disponível"

Quando o visitante vê "Este formulário não está disponível", a causa pode ser:

1. Formulário em "Rascunho", despublicado ou "Arquivado".
2. Limite de respostas do mês atingido.
3. Limite de contatos da conta atingido.
4. Recurso fora do plano.
5. Confirmação de telefone ligada sem canal conectado.
6. "Aceitar o link genérico" desligado.

A página é igual em todos os casos, para não revelar o motivo a estranhos. Confira "Plano e uso" e o status do formulário.

## Onde ver as respostas do formulário

Em "Formulários", clique em "Ver respostas" (ou "Respostas" no construtor). A tabela tem filtros por status, faixa, origem, data e resposta. O status pode ser "Em andamento", "Concluída" ou "Abandonada" (parada há mais de 24 horas). Na ficha do contato, a aba "Formulários" mostra o que ele respondeu, com "Incluir respostas incompletas"; na Caixa de entrada há um cartão com o mesmo nome.

## Exportar e apagar respostas do formulário

Para exportar, clique em "Exportar", escolha "CSV" ou a opção de planilha do Excel, marque as perguntas, e clique em "Baixar". Para apagar, use "Apagar selecionadas" ou "Apagar todas as respostas" e digite o nome do formulário para confirmar; os arquivos enviados também são apagados, sem volta. Apagar respostas não exclui os contatos. Só Admin e Proprietário fazem isso.

## Arquivos enviados pelo visitante

No bloco "Envio de arquivo" você define o máximo de arquivos (1 a 5) e os tipos aceitos: imagens (JPG, PNG, WebP), PDF, Word e Excel, texto e CSV, áudio (MP3, OGG) e vídeo (MP4). Imagens têm limite de 5 MB e os demais, de 16 MB por arquivo. O visitante pode ver "O arquivo é grande demais" ou "Este tipo de arquivo não é permitido". O total de espaço pode ser limitado pelo plano.

## Arquivar, duplicar e excluir formulários

No construtor, em "Mais ações": "Duplicar", "Arquivar" (sai do ar, deixa de contar no limite de formulários e mantém as respostas), "Restaurar" (volta como rascunho) e "Excluir". Só é possível excluir um formulário despublicado e sem respostas; se tiver respostas, arquive. "Despublicar" tira do ar sem arquivar. Se o limite de formulários foi atingido, arquive um ou mude de plano.

## Uma resposta por contato

Por padrão, cada contato responde uma vez: quem já respondeu vê "Você já respondeu a este formulário. Obrigado!". Para permitir várias, ligue "Permitir mais de uma resposta por contato" em "Configurações" do construtor. O telefone é o que identifica a pessoa, então usar o mesmo número conta como o mesmo contato.

## O que os formulários ainda não fazem

Hoje não há:

- automação disparada quando o formulário é respondido (use as ações das faixas);
- envio do formulário por disparo ou fluxo (copie o link e cole na mensagem);
- a IA oferecendo o formulário, mesmo com a opção "A IA pode oferecer este formulário" ligada;
- formulário aparecendo na área do contato, mesmo com a opção de visibilidade marcada;
- webhook de resposta nova;
- domínio próprio.
