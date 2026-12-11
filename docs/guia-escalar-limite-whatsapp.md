# Guia: subir o limite de disparo do número oficial (WhatsApp Cloud API)

Para o operador que conectou um número novo na Cloud API e quer disparar para mais contatos do que o limite inicial da Meta permite (por exemplo, `TIER_250`).

> **Aviso.** Os limites, os prazos e os nomes de menu da Meta mudam com frequência. Os itens marcados **[confirmar]** devem ser conferidos no painel da Meta antes de agir. Este guia descreve o que o ZAP CRM BR faz com o limite; o que a Meta faz é da Meta.

## O que limita o disparo no ZAP

| Limite                                               | Quem decide                           | Onde ver / mudar                                                                                        |
| ---------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Tier da Meta** (`TIER_250`, `TIER_1K`, `TIER_2K`…) | Meta, por número ou portfólio         | Tela de disparo ("Verificar limite") e Gerenciador do WhatsApp                                          |
| **Contatos por disparo**                             | O tier acima                          | O ZAP recusa montar um disparo maior que o tier menos o que já foi usado nas últimas 24 h               |
| **Pausa entre disparos ao mesmo contato**            | Configuração do número (7 dias)       | `broadcast_cooldown_days`                                                                               |
| **Templates**                                        | Aprovação da Meta, por WABA           | Só valem os `APPROVED` da WABA do número que envia                                                      |
| **Contatos da conta**                                | Plano (`limits.contacts`)             | Console `/admin`: plano ou exceção por conta; com cotas ligadas, o banco recusa importar além do limite |
| **Recurso "disparos"**                               | Plano (`features.broadcasts_enabled`) | Console `/admin`                                                                                        |

Upgrade de plano do ZAP **não** muda o tier da Meta. O tier sobe pela Meta, conforme verificação do negócio, qualidade do número e volume enviado.

## Passo 0. Diagnóstico (10 min)

1. No Gerenciador do WhatsApp, abra o número e anote: limite de mensagens, classificação de qualidade (verde, amarelo, vermelho) e se o nome de exibição está aprovado.
2. Em Configurações do negócio > Segurança, veja se a **Verificação do negócio** está concluída.
3. Descubra a qual **portfólio empresarial** pertence cada conta WhatsApp Business (WABA) que você usa. Se o número novo está num portfólio **não verificado** e um número antigo, com limite maior, estava num verificado, esse é o motivo do tier baixo. **[confirmar]** se a Meta aplica o limite por portfólio ou por número.

## Passo 1. Verificação do negócio (de dias a algumas semanas)

- Tenha à mão: documento de CNPJ, comprovante de endereço ou conta de telefone/energia no nome da empresa e um site com a mesma razão social.
- Razão social, endereço e telefone precisam ser **idênticos** aos do documento. Divergência é o motivo mais comum de recusa.
- Se puder, use um e-mail do mesmo domínio do site na verificação.

## Passo 2. Perfil do número

- Preencha o perfil comercial: site, categoria, descrição, endereço e foto.
- Mantenha o nome de exibição aprovado.

## Passo 3. Proteger a qualidade (é o que decide a subida)

- Dispare só com templates `APPROVED`, e só para quem aceitou receber mensagem.
- Comece pelos contatos mais engajados (quem já conversou) e evite lista fria.
- Se a qualidade cair para amarelo ou vermelho, **pare** e espere recuperar.

## Passo 4. Rampa de subida

A Meta sobe o tier sozinha. A regra geral **[confirmar o número exato]**: para subir do tier atual ao seguinte, é preciso enviar, num período de 7 dias, para uma quantidade de contatos únicos próxima da metade do limite atual, mantendo boa qualidade. A subida costuma ser liberada em até 24 horas.

Plano prático a partir de `TIER_250`:

1. Dias 1 a 3: 100 a 150 contatos por dia, dos mais engajados, em lotes.
2. Dia 4 em diante: aumente até o teto de 250 por dia, mantendo a qualidade verde.
3. Quando a Meta liberar o próximo tier, repita a regra para o seguinte.

## Passo 5. No ZAP CRM BR

1. **Templates por número.** Use só os templates aprovados na WABA do número que envia. Templates aprovados em outra WABA não valem para ele: crie os que faltam direto na WABA do número novo e aguarde a aprovação.
2. **Atualizar o limite.** Depois que a Meta subir o tier, use "Verificar limite" na tela de disparo: o ZAP guarda o tier em cache e só relê da Meta quando você força.
3. **Planeje as listas.** Há uma pausa (7 dias por padrão) antes de repetir um disparo para o mesmo contato; evite sobreposição durante a rampa.
4. **Disparo grande.** O disparo parcial ("checar antes de disparar") divide a campanha pelo limite disponível e continua no ciclo seguinte.
5. **Mais contatos que o plano permite.** Peça ao proprietário da plataforma para ajustar o limite de contatos da conta (exceção por conta no console `/admin`).

## Alternativa: reconectar o número antigo

Se um número antigo tinha tier maior e foi removido do ZAP (credenciais apagadas), reconectá-lo pode devolver o limite anterior, desde que você ainda seja dono do número e da WABA, e que a Meta mantenha o tier depois da remoção. **[confirmar]** antes de contar com isso.

## Como acompanhar

- O ZAP guarda o tier lido da Meta e o mostra na tela de disparo. Mudança de tier também chega pelo webhook da Meta.
- Se a tela mostrar "consumo indisponível", não monte uma audiência grande: o ZAP não consegue contar o volume já usado nas últimas 24 horas.
