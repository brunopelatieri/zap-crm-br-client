# Matriz de cobertura: tela ou recurso → documento

Não carregar na base. Documentos em `base/`; o código do caso de avaliação (A a G) indica o arquivo em `avaliacao/`.

## Telas do painel e páginas do cliente

| Tela (rota) | Documentos | FAQ | Avaliação |
| --- | --- | --- | --- |
| Cadastro, login, redefinição de senha (`/signup`, `/login`, `/forgot-password`, `/reset-password`, `auth/confirm`) | 02 | faq-primeiros-passos | A |
| Convite (`/join/…`) | 02, 60 | faq-equipe-e-planos | A, G |
| Acesso suspenso (`/blocked`) | 62 | faq-equipe-e-planos | G |
| Painel (`/dashboard`) | 01, 03 | faq-primeiros-passos | A |
| Atividades (`/activity`) | 03 | faq-primeiros-passos | A |
| Notificações (`/notifications`) | 05 | faq-primeiros-passos | A |
| Caixa de entrada (`/inbox`) | 10, 11, 12, 13 | faq-caixa-de-entrada | B |
| Contatos (`/contacts`), importação e exportação | 20, 21, 22 | faq-contatos-e-funis | C |
| Funis (`/pipelines`) | 24 | faq-contatos-e-funis | C |
| Disparos (`/broadcasts`, novo, triagem, detalhe, edição) | 40, 41, 42, 45 | faq-disparos-e-automacoes | E |
| Formulários (`/forms`, construtor, respostas) e página pública (`/f/…`) | 25 | faq-contatos-e-funis | C |
| Automações (`/automations`, editor, registros) | 43, 45 | faq-disparos-e-automacoes | E |
| Fluxos (`/flows`, editor, execuções) | 44 | faq-disparos-e-automacoes | E |
| Agentes de IA (`/agents`, cinco abas) | 50, 51, 52 | faq-ia-e-integracoes | F |
| Plano e uso (`/plan`) | 61 | faq-equipe-e-planos | G |
| Área do contato (`/area/…`) | 23 | faq-contatos-e-funis | C |
| Widget do Assistente | 64, 65 | faq-equipe-e-planos | G |

## Configurações (`/settings`)

| Seção | Documentos |
| --- | --- |
| Visão geral | 04, 01 |
| Perfil, Segurança (senha e sessões) | 04, 02, 06 |
| Aparência, idioma, Negócios e moeda | 04 |
| WhatsApp (oficial) | 30, 33 |
| WhatsApp QRCode | 31, 22 |
| Templates | 32 |
| Respostas rápidas | 04, 11 |
| Campos e etiquetas | 20 |
| Membros da equipe | 60 |
| Chaves de API | 54, 55 |
| Log de webhook e Repetidor do webhook da Meta | 53 |
| Retenção de dados e zona de risco | 06, 63 |
| Área do contato | 23 |
| Formulários | 25 |

## Recursos transversais

| Recurso | Documentos |
| --- | --- |
| Papéis (Proprietário, Admin, Atendente, Visualizador) | 60, 06; citado em cada documento |
| Planos, cotas, vencimento e pagamento | 61 |
| Bloqueio de conta × plano suspenso | 62, 61 |
| Janela de 24 horas | 12, 33 |
| Limites e cobrança da Meta, erro 131042 | 33, 05 |
| Agendamentos que não disparam | 45 |
| Teste A/B | 42 |
| Telefone brasileiro e verificação de números | 22 |
| Webhooks de entrada e de saída, API pública | 53, 54 |
| MCP da conta e n8n | 55 |
| Privacidade, LGPD e exclusão | 06, 63 |
| Termos e jeito de falar do cliente | 07 |
| Visão geral e o que o produto não faz | 01 |

## Fora da base, de propósito

- Console da plataforma (`/admin/…`), API e MCP de plataforma: são do operador, não do cliente.
- Instalação, servidor, variáveis de ambiente, banco e agendador: o assistente encaminha.
- Preço, desconto, reembolso, canal e prazo de suporte, política de privacidade: dependem do mantenedor ([`PENDENCIAS.md`](./PENDENCIAS.md)).
