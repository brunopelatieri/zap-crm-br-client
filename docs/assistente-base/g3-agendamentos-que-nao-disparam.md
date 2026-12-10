# Agendamentos que não disparam: o que verificar

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

**Proprietário**, **Admin** e **Atendente** agendam disparos e criam ou editam automações. O **Visualizador** só consulta. A página **Atividades** é de Proprietário e Admin.

## O que é "Agendado"

Três coisas esperam um horário:

- **Disparo agendado:** em Disparos → **Novo disparo**, no último passo escolha **Agendar** e clique em **Agendar disparo**. O status na lista é **Agendado**.
- **Automação com etapa "Aguardar":** pausa e continua depois.
- **Automação com gatilho "Baseado em horário"** (programação recorrente) ou **"Janela de 24h fechando"**.

O envio roda no servidor: você pode fechar a aba. Atrasos de alguns minutos são normais.

## Verificação em 5 passos, na ordem

1. **Canal conectado:** em Configurações → WhatsApp, o número do disparo deve estar **Conectado** (use **Diagnosticar**).
2. **Template aprovado:** em Configurações → Templates, o status deve ser **Aprovado**.
3. **Conta em dia:** em **Plano e uso**, veja se não há aviso de conta suspensa.
4. **Horário permitido:** o envio só ocorre em dias úteis, das 09:00 às 20:00.
5. **Audiência válida:** contatos com telefone válido que não pediram para parar.

## Horário permitido de envio e fuso: disparo agendado

O envio automático só ocorre de segunda a sexta, das 09:00 até 19:59, no **fuso do navegador de quem agendou** (a tela mostra "Horário no seu fuso"). Se o fuso não for reconhecido, vale o de São Paulo.

Se um disparo vencer fora desse horário, ele **não falha**: é adiado para a próxima abertura (por exemplo, segunda às 09:00) e continua **Agendado**, com a data nova. Para enviar fora do horário, marque **Enviar mesmo assim — assumo o risco de reputação.** O override vale só para aquele disparo e fica registrado. Aceita horários de 1 minuto até 90 dias à frente.

## Horário permitido: automações "Baseado em horário"

Nessa automação o envio também só ocorre em dias úteis, das 09:00 às 20:00, no fuso mostrado em "Horário de …". Fora disso o envio **não é adiado**: espera a próxima ocorrência. A tela avisa "Este agendamento nunca vai rodar…" ou "Alguns destes disparos não vão acontecer…". O menor intervalo é 15 minutos e é preciso escolher uma etiqueta: a automação roda uma vez para cada contato com ela.

No gatilho **Janela de 24h fechando**, "Enviar a qualquer hora, ignorando o horário comercial" vem ligado por padrão.

## Limite do número (tier) e disparo que fica esperando

O "Tier" do número, mostrado em Configurações → WhatsApp, define quantos contatos um **único disparo** pode atingir; não é saldo diário. Sem informação da Meta, o ZAP CRM BR assume o limite mais restritivo: 250 contatos por disparo.

A audiência do disparo agendado é montada **na hora do envio**: quem entrou na etiqueta depois também recebe. Se passar do tier, o disparo continua **Agendado** e é tentado de novo a cada hora; em Atividades aparece "A campanha {nome} foi bloqueada". Reduza a audiência ou divida em disparos menores.

Disparo agendado não pode ser editado: a tela orienta a cancelá-lo e criar outro. [VERIFICAR: onde fica o botão de cancelar; a tela diz "Cancele-a na lista de disparos", mas só achei "Excluir" na página do disparo — src/app/(dashboard)/broadcasts/[id]/page.tsx]

## Cota do plano e conta suspensa

O limite depende do seu plano; veja em **Plano e uso**, onde "Disparos em massa" aparece como recurso. [VERIFICAR: se um plano sem "Disparos em massa" bloqueia o agendamento pela tela, não só pela API pública — src/lib/plans/types.ts e src/app/api/broadcasts/send/route.ts]

Se **Plano e uso** mostrar "Sua conta está suspensa…" ou aparecer a tela "Acesso suspenso", nada é enviado: o disparo continua **Agendado** até o acesso voltar. Fale com o suporte. [VERIFICAR: se plano "Suspenso" e "Acesso suspenso" são o mesmo estado, e se "Pagamento pendente" bloqueia envio sozinho — política do dono do produto; docs/guia-operacao-planos-e-quotas.md diz que não há bloqueio automático]

## Janela de 24 horas em automações e reengajamento

Texto livre só vale dentro de 24 horas da última mensagem do contato. Na etapa de mensagem, **Quando a janela de sessão de 24h já tiver fechado** define o que acontece: **Pular esta etapa**, **Falhar esta etapa**, **Enviar um template — cobrado pela Meta** ou **Enviar por outro canal — grátis, sem template**. Sem escolha, a etapa falha e o registro mostra o motivo.

O gatilho **Janela de 24h fechando** avisa "Este gatilho nunca dispara" se nenhum canal da conta tem janela de 24 horas (o QRCode não tem). Disparos usam sempre template e não dependem da janela.

## Disparo em "Em espera — disparo parcial"

Aparece com **Checar antes de disparar**: o disparo sai em lotes, conforme os números são verificados. Não é erro. A tela mostra "Próximo lote quando a cota de checagem renovar" ou "Esperando a janela de envio permitida".

## "Está agendado e nunca saiu, sem erro nenhum"

Se você conferiu os 5 passos e o disparo (ou a automação) continua sem sair bem depois do horário previsto, em dia útil entre 09:00 e 20:00, o problema está do lado da plataforma e **só o suporte resolve**. Não crie um segundo agendamento igual: o primeiro pode sair depois e duplicar o envio.

## Como ver o resultado e o histórico

- **Disparos:** a lista mostra Nome, Template, Envios, Entrega, Lida, Status e Data. Abra o disparo para ver Enviadas, Entregues, Lidas, Respondidas, Falharam e a coluna **Erro** por destinatário.
- **Automações:** **Ver registros** abre os "Registros de execução" (sucesso, parcial ou falhou).
- **Atividades:** mostra quem criou, agendou, disparou, cancelou ou teve a campanha bloqueada.

## Limites do plano que afetam este recurso

O limite depende do seu plano; veja em **Plano e uso**. Afetam agendamentos: o recurso "Disparos em massa", o limite de contatos ("Criar esta audiência excederia o limite de contatos do seu plano"), os "Números oficiais do WhatsApp" e o tier do número na Meta.

## Erros comuns e como resolver

### "Este horário está fora da janela de envio permitida. Escolha outro horário ou confirme o override."

Clique em **Mover para…** (próximo horário permitido) ou marque o override.

### "Esta audiência é maior do que o seu tier de mensageria na Meta permite em um único disparo."

Remova contatos ou divida a campanha. **Checar limite** consulta o tier atual.

### "O número do WhatsApp usado por este disparo não está disponível agora (desconectado ou removido)."

Reconecte o número (guia de conexão). Em disparo já agendado, essa falha deixa o status **Falhou**.

### Status "Falhou" ou erro por destinatário

Abra o disparo e leia a coluna **Erro**: cada código traz título e "Ação recomendada" (por exemplo, "Janela de 24 horas fechada"). Template pausado depois do agendamento causa falhas.

### "Disparo em massa não disponível"

Só o WhatsApp oficial envia campanhas; instâncias QRCode não.

## Quando falar com o suporte

Fale com o suporte se o disparo ou a automação continua parado dentro do horário permitido (sem erro) ou se a conta aparece suspensa. Informe:

- o **nome do disparo** ou da automação;
- o **horário previsto**, com o fuso, e o status mostrado;
- o **canal** (nome ou telefone do número);
- o que você já conferiu.

---

## Fontes (não carregar na base)

- docs/spec-091-f0-estimativa-e-base.md (§2.2, G-3)
- docs/context/automacoes-cron.md
- docs/context/whatsapp-cloud.md (seção Disparos)
- docs/spec-045-reengajamento-janela-24h.md
- docs/spec-046-agendamento-visual.md (§3.3, §3.5, §3.6, §6.4)
- docs/spec-069-checagem-captacao-e-cascata-de-limites.md (estados de disparo parcial)
- docs/guia-operacao-planos-e-quotas.md
- messages/pt-BR.json (Broadcasts, Automations, Plan, Blocked, Activity, Settings.whatsapp)
- messages/en.json (conferência das chaves)
- src/lib/broadcasts/send-window.ts
- src/lib/broadcasts/audit.ts
- src/lib/whatsapp/messaging-limit.ts
- src/lib/whatsapp/broadcast-dispatch.ts
- src/lib/whatsapp/session-window.ts
- src/lib/automations/engine.ts
- src/lib/automations/validate.ts
- src/lib/automations/schedule-scan.ts
- src/lib/automations/window-trigger.ts
- src/lib/channels/capabilities.ts
- src/lib/platform/blocked.ts
- src/app/api/broadcasts/cron/route.ts
- src/app/(dashboard)/broadcasts/[id]/page.tsx
- src/components/broadcasts/step4-schedule-send.tsx
- supabase/migrations/017_account_sharing.sql (políticas de acesso por papel)
