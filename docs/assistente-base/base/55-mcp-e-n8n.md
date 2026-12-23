# MCP da conta e integração com n8n

## O que é o MCP da conta

O MCP (Model Context Protocol) é um padrão que deixa um assistente de IA externo, como o Claude Desktop ou o Cursor, operar o seu ZAP CRM BR por conversa. Você pede em português, por exemplo "quantas conversas estão abertas hoje?", e o assistente usa a API da sua conta. O MCP é um programa que roda no seu computador e usa uma chave de API sua: ele só faz o que as permissões da chave deixam. Ele não é o Assistente do ZAP CRM BR da tela de ajuda nem o agente de IA que responde clientes no WhatsApp.

## O que dá para fazer pelo MCP

Pelo MCP, o assistente externo pode consultar contatos, conversas, mensagens e disparos e, se você permitir, criar e editar contatos, enviar mensagens, preparar rascunhos de disparo, criar formulários, automações e fluxos em rascunho e ajustar o agente de IA e a base de conhecimento. Por padrão ele só lê. Ele não cria nem revoga chaves de API, não mexe em usuários, plano ou cobrança, não conecta números e não exclui a conta. A chave do provedor de IA nunca é exibida.

## Quais programas funcionam com o MCP

Funcionam os programas que aceitam servidor MCP local: Claude Desktop, Claude Code, Cursor, VS Code com Copilot, aplicativo de desktop do ChatGPT, Codex e Grok Build. Não funcionam o ChatGPT no navegador nem o aplicativo do Grok, que só aceitam servidor remoto por endereço público. Também não é um recurso de celular. Não exponha o MCP na internet por túnel: quem tivesse o endereço usaria a sua chave. A assinatura do programa de IA é contratada com o fornecedor dele, fora do CRM.

## O que preciso para instalar o MCP

Você precisa de:

- uma instalação do ZAP CRM BR funcionando e o endereço dela;
- uma chave de API criada em "Configurações" → "Chaves de API", só com as permissões necessárias;
- um computador com um programa compatível;
- na instalação manual, o Node na versão 20 ou mais nova.

O pacote do MCP ainda não está publicado nos repositórios públicos. Por isso a instalação exige gerar o arquivo de extensão ou compilar o servidor a partir do projeto, o que normalmente é feito por um desenvolvedor. Peça ajuda ao suporte.

## Como instalar o MCP em linhas gerais

1. Crie a chave de API.
2. No Claude Desktop, instale o arquivo de extensão do MCP na área de extensões das configurações.
3. Informe "URL da instância" e "Chave de API".
4. Escolha os "Conjuntos de ferramentas" e, se quiser, as permissões de escrita.
5. Salve, ative e pergunte "quem sou eu?" para conferir.

Em Cursor, VS Code, Claude Code e outros, o servidor é cadastrado no arquivo de configuração do programa. O passo a passo de cada um está na documentação técnica do MCP.

## Conjuntos de ferramentas do MCP

Os "Conjuntos de ferramentas" definem o que o assistente enxerga. O conjunto core, sempre ligado, cobre contatos, conversas, mensagens e envio básico. Os demais são contacts, broadcasts, forms, automations, flows e agent; all liga todos. Ligar poucos melhora as escolhas do assistente. Qualquer conjunto além do core traz também a consulta de modelos, etiquetas, campos, funis e membros. Formulários e agente de IA dependem de o plano incluir o recurso.

## Permissões de escrita e exclusão no MCP

Além das permissões da chave, o MCP tem travas próprias, todas desligadas no início:

- "Permitir escrita de dados": contatos, mensagens, etiquetas, links e rascunhos de disparo;
- "Permitir alterar configuração": agente, base, formulários, automações e fluxos;
- "Permitir exclusões";
- "Permitir disparos em massa": lançar e agendar.

Ligue só o que for usar. Ações de risco pedem confirmação antes de executar, e excluir exige também o nome exato do item. O lançamento direto de um disparo pelo MCP não confere horário, quem pediu para sair nem o limite da Meta; peça um rascunho e depois o envio do rascunho.

## Segurança ao usar o MCP

Mensagens e nomes vindos de clientes podem conter instruções escritas para enganar o assistente de IA. A confirmação do MCP não é uma barreira total. Recomendações:

- use uma chave só de leitura para analisar conversas;
- faça as escritas em outra configuração e em outra conversa;
- não marque "sempre permitir" no programa;
- leia o resumo antes de aprovar;
- revogue a chave se o computador for perdido ou a chave vazar.

Uma chave enxerga todas as conversas da conta.

## O MCP não aparece ou dá erro

Sintoma: as ferramentas não aparecem ou falham. Como resolver:

1. Feche o programa por completo e abra de novo.
2. Confira o endereço da instalação e a chave.
3. Se faltar uma ferramenta, confira o conjunto e a trava correspondente.
4. Erro de permissão: crie chave com a permissão certa.
5. Erro de plano: o módulo não está no plano.
6. Tempo esgotado numa gravação: confira no sistema antes de repetir, pois pode ter funcionado.

Persistindo, peça ajuda ao suporte.

## O que é o n8n e como ele se conecta

O n8n é uma ferramenta de automação de terceiros, que você instala ou assina à parte. Ela liga o ZAP CRM BR a formulários, planilhas, lojas virtuais e outros sistemas sem precisar programar um aplicativo. O ZAP CRM BR não vem com o n8n embutido nem tem um conector próprio para ele: a ligação é feita pela API pública, com chave, pelo webhook de entrada e pelos webhooks de saída.

## Como mandar contatos do n8n para o CRM

1. Crie uma chave com a permissão do grupo "Webhook de entrada".
2. No n8n, monte o gatilho (formulário, planilha, loja).
3. Adicione um passo de requisição HTTP, método POST, para /api/v1/ingest/contact no endereço da sua instalação.
4. No cabeçalho Authorization, envie Bearer seguido da chave.
5. No corpo em JSON, envie webhook_id, webhook_name e phone, mais os opcionais.

Teste com um contato seu e confira em "Contatos" e no "Log de webhook".

## Como fazer o n8n reagir a eventos do CRM

Há duas formas. A primeira: cadastrar pela API um webhook de saída apontando para o gatilho Webhook do n8n, para receber avisos de mensagem recebida, status de mensagem e conversa nova. A segunda: usar o passo "Enviar webhook" dentro de uma automação do menu "Automações", chamando o gatilho do n8n quando a automação rodar. O endereço do n8n precisa ser https e público. Os webhooks de saída não tentam de novo se o n8n estiver fora do ar.

## Não use a chave do banco de dados no n8n

A forma indicada de integrar o n8n é a API pública, com chave de API de permissões limitadas. Não coloque em fluxos do n8n a chave de administrador do banco de dados nem credenciais do servidor: elas dão acesso total e ignoram os limites e as regras do CRM, inclusive a validação de telefone e as quotas do plano. Se alguém montou uma integração assim para você, troque por chamadas à API pública e troque a chave exposta. Peça ajuda ao suporte.
