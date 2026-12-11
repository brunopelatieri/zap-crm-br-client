# Conta bloqueada: a tela "Acesso suspenso" no ZAP CRM BR

Revisão: pendente (rascunho de 2026-12-10, aguardando revisão do mantenedor)

## Para quem é este guia

Este guia é para quem, ao entrar no ZAP CRM BR, vê a tela **Acesso suspenso** em vez do painel. Qualquer pessoa da equipe, de qualquer papel, pode ser afetada e qualquer uma pode pedir a revisão. Não é preciso ser Proprietário ou Admin.

O assistente não sabe o motivo de nenhum bloqueio específico e não consegue liberar o acesso. Quem decide é a equipe que administra a plataforma.

## O que é a tela "Acesso suspenso"

É a tela que aparece quando o acesso à área de trabalho foi bloqueado. Ela mostra:

- o título **Acesso suspenso**;
- o texto: "O acesso a esta área de trabalho está suspenso. Seus dados NÃO foram apagados — nada foi removido, e tudo volta assim que o acesso for restabelecido.";
- se quem bloqueou informou um motivo, uma caixa "Motivo informado pelo operador:" com o texto dele;
- o contato para resolver: "Para resolver, escreva para {e-mail}." ou, quando não há e-mail cadastrado, "Para resolver, entre em contato com quem administra este servidor.";
- o botão **Sair**.

Enquanto o bloqueio durar, nenhuma outra página do painel abre.

## Bloqueio da conta inteira ou de uma pessoa

Existem dois tipos de bloqueio, e a tela é igual nos dois. Ela não diz qual deles está valendo.

- **Conta inteira**: todos os membros da equipe veem a tela.
- **Uma pessoa**: só aquele login é bloqueado. Os colegas continuam usando o painel normalmente.

Uma pista: se um colega consegue entrar normalmente, o bloqueio provavelmente é só no seu login. Quem confirma é o suporte.

## O que continua funcionando

- Os seus dados continuam guardados: contatos, conversas, funis, disparos, automações. Nada é apagado por causa do bloqueio.
- As mensagens que os seus clientes enviam pelo WhatsApp continuam chegando e sendo guardadas. Você as vê quando o acesso voltar.
- As regras de retenção de histórico da conta continuam valendo.

## O que para

Quando o bloqueio é da conta inteira, param:

- Os envios: disparos (inclusive agendados), automações, Fluxos, respostas automáticas da IA e envio manual de mensagens.
- Integrações externas, como a API pública, deixam de ser aceitas.
- Os seus clientes deixam de conseguir entrar na Área do contato.
- O **Assistente** não aparece.

Quando o bloqueio é só de uma pessoa, apenas aquele login perde o acesso ao painel e ao Assistente.

## Quando o bloqueio é revertido

O bloqueio é reversível. Quando o acesso é restabelecido, tudo volta como estava. Recarregue a página; se a tela **Acesso suspenso** continuar, clique em **Sair** e entre de novo.

## Como pedir a revisão do bloqueio

1. Anote o que a tela mostra: a data, o horário e o "Motivo informado pelo operador", se existir.
2. Escreva para o e-mail indicado na tela. Se a tela não mostrar e-mail, procure o contato de suporte que você recebeu ao contratar o serviço. [VERIFICAR: contato oficial de suporte do ZAP CRM BR para clientes — pergunta de produto, definido pelo dono da plataforma]
3. Informe o nome da conta, o e-mail de login e se os seus colegas também estão bloqueados.
4. Peça a revisão e aguarde a resposta da equipe. O prazo depende da política do suporte, que o assistente não conhece.

## Plano vencido ou suspenso não é bloqueio

- O vencimento do plano não bloqueia a conta sozinho. Passado o vencimento, o status em **Plano e uso** vira **Pagamento pendente** e você continua entrando no painel.
- O status **Suspenso** do plano aparece em **Plano e uso**, com um aviso próprio. Não é a tela **Acesso suspenso**. Os dois nomes parecem iguais, mas são coisas diferentes.
- Se você vê a tela **Acesso suspenso**, trate com o suporte como bloqueio, mesmo que o plano esteja em dia.

## Bloquear não é excluir

Bloquear é uma pausa no acesso e pode ser desfeito. Excluir a conta é outra ação, que só o Proprietário faz, em **Configurações** → **Zona de risco** → **Excluir conta**. Ela pede o nome da conta e a senha, é imediata e não tem como ser desfeita.

## Bloqueio no WhatsApp é outra coisa

Se você entra normalmente no ZAP CRM BR, mas os envios falham, o problema não é esta tela. Pode ser o canal, como em "Envio bloqueado pela Meta", ou um limite do plano. Nesse caso, veja os guias de canais e de planos.

## O assistente em conta bloqueada

O **Assistente** não aparece em conta ou usuário bloqueado. Por isso, para pedir a revisão, use o e-mail mostrado na própria tela **Acesso suspenso**.

## Limites do plano que afetam este recurso

O bloqueio de acesso não depende de cota de plano. Chegar ao limite de uma cota só recusa a ação que passaria do limite; não bloqueia o acesso. O plano só entra aqui porque o status **Pagamento pendente** ou **Suspenso** em **Plano e uso** pode ser confundido com um bloqueio. O limite de cada cota depende do seu plano; veja em **Plano e uso**, se o painel abrir.

## Erros comuns e como resolver

### "Acesso suspenso" mas o plano está em dia

Plano em dia e bloqueio são independentes. Peça a revisão ao suporte, como descrito acima.

### "Meus dados sumiram"

Não sumiram. A tela diz que nada foi apagado. A lista fica inacessível enquanto durar o bloqueio, e volta completa com o acesso.

### "Esta conta está temporariamente bloqueada. Fale com o suporte."

Pode aparecer na tela de login ou de cadastro. Ela vem do serviço de login, quando ele recusa a entrada daquele usuário, e não é a tela **Acesso suspenso**: o bloqueio feito pela plataforma deixa entrar e mostra a tela **Acesso suspenso**. O assistente não sabe o motivo; fale com o suporte.

### Clientes escrevem e eu não vejo nada

As mensagens continuam chegando e serão vistas quando o acesso voltar. Durante o bloqueio, as respostas não são enviadas.

### Continuo vendo a tela mesmo após me dizerem que liberaram

Recarregue a página. Se persistir, clique em **Sair** e entre de novo com o mesmo e-mail.

## Quando falar com o suporte

Fale com o suporte sempre que vir a tela **Acesso suspenso** e queira revisar o bloqueio, entender o motivo ou saber como regularizar.

Informe: o nome da conta, o e-mail de login, a data e o horário em que viu a tela, o texto do "Motivo informado pelo operador" (se aparecer), se os colegas também estão bloqueados e se o plano está em dia.

---

## Fontes (não carregar na base)

- docs/spec-091-f0-estimativa-e-base.md (§2.2, G-9)
- docs/context/planos-quotas-admin.md (regras 6, 7 e 14)
- docs/guia-console-do-proprietario.md (§6.1 e §6.5; usado só para confirmar o que o cliente vê e o que continua ou para)
- docs/spec-062-console-do-proprietario.md
- docs/prd-061-console-do-proprietario-e-ciclo-de-plano.md (§7)
- messages/pt-BR.json (Blocked, LoginPage, SignupPage, Plan, Settings.danger, Settings.contactPortal, Settings.whatsapp.billing)
- src/app/blocked/page.tsx
- src/app/(dashboard)/layout.tsx
- src/lib/auth/account.ts, src/lib/platform/blocked.ts
- src/lib/platform/assistant/session.ts
- src/lib/plans/lifecycle.ts
