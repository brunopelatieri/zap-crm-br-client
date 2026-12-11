# Planos, cotas e vencimento no ZAP CRM BR

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

Explica como ver seu plano e uso, o que acontece quando uma cota acaba, como trocar de plano e o que muda no vencimento.

- Qualquer membro consulta **Plano e uso**.
- Só Proprietário e Admin veem **Escolher este plano**, **Cancelar plano** e **Retomar plano**.
- Se **Plano e uso** não aparece no menu lateral, a plataforma não aplica limites de plano nesta conta. Confirme com o suporte.

## Onde ver o plano, o status e o uso

1. No menu lateral, clique em **Plano e uso**.
2. No topo estão o plano e o status: **Teste**, **Ativo**, **Pagamento pendente**, **Suspenso** ou **Cancelado**.
3. Se o plano vence, aparecem **Ciclo de cobrança**, **Adesão em** e **Renova em**.
4. Abaixo, uma barra de uso por cota.
5. Em **Planos disponíveis**, cada cartão mostra limites e recursos. O seu aparece como **Plano atual**.

**Pagamento pendente**: o vencimento passou sem renovação registrada. **Suspenso** e **Cancelado**: definidos pela plataforma; peça o motivo ao suporte.

## O que são as cotas e como o uso é contado

Cota é o máximo que o plano permite. As exibidas são: Contatos; Usuários (total), Admins, Agentes e Visualizadores; Instâncias WhatsApp QRCode; Números oficiais do WhatsApp; Formulários; Respostas de formulário por mês; Uploads de formulários (MB); Documentos da base de conhecimento da IA; Chamadas de ferramenta do agente de IA por mês; Mensagens ao assistente por mês.

- Contatos, usuários, canais, formulários e documentos contam o que existe agora. Convites ainda não aceitos ocupam vaga de usuário.
- As cotas "por mês" contam no mês-calendário (horário de São Paulo) e recomeçam do zero todo mês.
- A barra muda de cor aos 80% e fica vermelha quando enche.

O limite de cada cota depende do seu plano; veja em **Plano e uso**.

## O que acontece quando uma cota acaba

- A ação que passaria do limite é recusada, com mensagem na tela. Exemplo: "Limite de contatos atingido ({used}/{limit}). Faça upgrade do plano para adicionar mais contatos."
- Nada é apagado.
- Se o uso ficar acima do limite (por exemplo, ao trocar para um plano menor), a barra mostra: "{amount} acima do limite do plano — nada foi apagado, mas novos itens ficam bloqueados até você fazer upgrade ou liberar espaço."

Contatos que chegam porque um cliente escreveu no WhatsApp continuam sendo criados mesmo com a cota de contatos cheia.

## Trocar de plano pela tela Plano e uso

Para Proprietário e Admin, com autosserviço ligado.

1. Em **Plano e uso**, vá a **Planos disponíveis**.
2. No cartão do plano desejado, clique em **Escolher este plano**.
3. Na janela "Trocar para {plano}", escolha **Mensal** ou **Anual**.
4. Leia o aviso: "O novo período começa hoje — sem pró-rata dos dias que sobraram no atual." A janela também avisa se o seu uso já passa do limite do novo plano.
5. Clique em **Confirmar** (o botão mostra o preço). A troca vale na hora.

Plano gratuito troca direto, sem a janela de ciclo.

## Troca por solicitação

Com a troca por autosserviço desligada, **Escolher este plano** envia uma solicitação: "Solicitado em {data} — aguardando o operador". Para desistir, clique em **Cancelar solicitação**. [VERIFICAR: prazo de aprovação das solicitações — política do dono]

## Cancelar o plano e retomar

1. Em **Plano e uso**, clique em **Cancelar plano** (só existe em planos que vencem). A tela mostra "Cancelamento agendado para {data} — você mantém o acesso até lá."
2. Para desistir antes da data, clique em **Retomar plano**.

Na data, a conta passa para o plano padrão da plataforma, com os limites dele. Nada é apagado.

## O que acontece no vencimento

1. Sete dias e um dia antes, o sistema gera um aviso, mas ele não chega a você por e-mail nem na tela: vai para a equipe da plataforma e, se a sua conta tiver um webhook de saída que assine o evento, para ele. Confira **Renova em** em **Plano e uso**.
2. Passado o vencimento, o status vira **Pagamento pendente** e começa uma carência definida pela plataforma; pergunte a duração ao suporte.
3. Com cancelamento agendado, a conta desce para o plano padrão e fica **Ativo**.
4. O vencimento, sozinho, não bloqueia a conta. Bloqueio é outra coisa (veja o guia de conta bloqueada).

## Como o pagamento é registrado

O pagamento acontece fora do ZAP CRM BR. Depois de confirmado, a equipe da plataforma registra a renovação: a nova data soma um ciclo ao vencimento anterior (pagar atrasado não encurta o período) e o status volta para **Ativo**.

Formas de pagamento, valores, descontos e reembolso são tratados com o suporte. O assistente não informa preços nem condições comerciais.

## Plano com Pagamento pendente ou Suspenso

- Nesses status você não troca de plano sozinho: "Esta conta tem um pagamento pendente. Fale com o suporte antes de trocar de plano."
- Em **Suspenso**, a tela mostra: "Sua conta está suspensa. Envio e criação de novos registros estão bloqueados até isso ser resolvido — entre em contato com o suporte." Na prática, o status **Suspenso** é só uma sinalização: sozinho, ele não bloqueia envio nem criação de registros, e o mesmo vale para **Pagamento pendente**. Mesmo assim, fale com o suporte.
- Não confunda com a tela **Acesso suspenso**, que é bloqueio de acesso e esse sim impede o uso do painel.

## Recursos que dependem do plano

Dependem do plano: IA (rascunho / auto-resposta), API pública, Flows, Disparos em massa, Webhooks de saída, Área do contato, Formulários e Assistente do ZAP CRM BR.

Veja o cartão **Plano atual** em **Planos disponíveis**: os recursos incluídos têm um visto. Sem o recurso, a tela avisa, por exemplo: "Formulários não estão incluídos no seu plano." Se o seu plano é sob medida e não está em **Planos disponíveis**, a tela não lista os recursos dele: pergunte ao suporte o que ele inclui.

## A cota "Mensagens ao assistente por mês" e o recurso "Assistente do ZAP CRM BR"

- O **Assistente** aparece só para Proprietário e Admin, e só se o plano inclui o recurso **Assistente do ZAP CRM BR**.
- Cada pergunta consome uma mensagem da cota **Mensagens ao assistente por mês**. Plano sem essa cota definida não libera respostas.
- O assistente mostra "Restam {remaining} de {limit} mensagens neste mês". Ao acabar: "As mensagens do Assistente do seu plano acabaram neste mês. Fale com o suporte ou troque de plano."
- Há limite por pessoa: hoje 10 mensagens por minuto e 40 por dia.

## Limites do plano que afetam este recurso

Tudo aqui depende do plano: limites e recursos variam; veja o seu em **Plano e uso**. Este guia não cita números nem preços de planos.

## Erros comuns e como resolver

### "Member limit reached (x/y)"

Aparece em inglês ao convidar alguém: a cota de usuários encheu. Convites pendentes ocupam vaga. Revogue um convite, remova um membro ou troque de plano.

### "Esta conta tem um pagamento pendente. Fale com o suporte antes de trocar de plano."

Regularize com o suporte; a troca é liberada depois.

## Quando falar com o suporte

Para preços, descontos, pagamento, reembolso, prazo de solicitação de plano, status Pagamento pendente, Suspenso ou Cancelado e carência.

Informe: nome da conta, e-mail de login, plano e status, a data de **Renova em**, a mensagem exata e o que tentava fazer. No assistente, **Falar com o suporte** envia um resumo; a resposta chega por e-mail.

---

## Fontes (não carregar na base)

- docs/spec-091-f0-estimativa-e-base.md (§2.2, G-7)
- docs/context/planos-quotas-admin.md
- docs/guia-operacao-planos-e-quotas.md (§6.4, §12)
- docs/guia-console-do-proprietario.md (§10, §11)
- docs/prd-058-planos-e-quotas.md
- docs/spec-078-vencimento-pagamento-manual-e-identidade-de-usuarios.md
- docs/prd-061-console-do-proprietario-e-ciclo-de-plano.md
- messages/pt-BR.json (Plan, Sidebar, Assistant, Contacts, Forms, Activity)
- src/components/plan/plan-panel.tsx, plan-catalog.tsx, plan-usage-bars.tsx, plan-cycle-dialog.tsx
- src/lib/plans/lifecycle.ts, self-service.ts, usage.ts, types.ts, billing.ts, format.ts
- src/lib/platform/assistant/plan.ts, quota.ts, limits.ts, session.ts
- src/app/(dashboard)/dashboard-shell.tsx
- supabase/migrations/067_plans_and_quotas.sql (contato criado por mensagem recebida)
