// ============================================================
// Planejamento do disparo do PAINEL — SPEC 044 §6.1 e §6.6.
//
// O que mudou e por quê
//
//   Até aqui o disparo do wizard rodava no navegador: `use-broadcast-
//   sending.ts` percorria os lotes com `await fetch(...)` + `sleep(1000)`.
//   Fechar a aba matava a campanha no meio e deixava destinatários em
//   `pending` para sempre. Com audiências de milhares vindas de planilha
//   (fases 1–3 desta SPEC), isso deixou de ser risco teórico.
//
//   Este módulo é a metade "planejar" do mesmo par que a API pública já
//   usa: monta um `BroadcastPlan` e entrega para o `deliverBroadcast` de
//   `broadcast-core.ts` — o MESMO fan-out, com retry por variante de
//   telefone, reassinatura de header de mídia e contadores mantidos pelo
//   trigger do banco. Nada de motor de envio novo.
//
// Por que não reusar também o `createBroadcast`
//
//   `createBroadcast` resolve cada destinatário com `findOrCreateContact`,
//   uma ida ao banco POR TELEFONE — desenhado para uma requisição de API
//   com até 1000 números soltos. O painel chega aqui com contatos já
//   resolvidos em lote por `resolveAudienceContacts` (uma consulta
//   paginada), e converter contatos → telefones → contatos de novo seria
//   trocar uma consulta por N. O teto de 1000 daquela função é, pelo
//   mesmo motivo, um contrato da API pública e não um limite do motor.
//
// Ordem das etapas — e o que cada uma protege
//
//   1. config + template     → falha cedo, antes de criar qualquer linha
//   2. resolver audiência    → materializa contatos importados
//   3. opt-out (LGPD, §6.8)  → quem pediu para sair cai FORA da lista,
//                              antes de virar destinatário ou cota
//   4. validar telefones     → linhas inválidas viram `failed` visíveis
//   5. cota (autoritativa)   → §4.5, item 4: cliente adulterado não passa
//   6. persistir             → broadcast + destinatários
//   7. plano                 → pareia linha ↔ telefone/variáveis
//
// Por que o opt-out é REMOÇÃO e não uma linha `failed`
//
//   Telefone inválido vira destinatário `failed`: o usuário precisa ver
//   que aquele número da planilha dele não presta. Opt-out não — a
//   pessoa exerceu um direito, e materializá-la como "falha de entrega"
//   guardaria no banco o registro de uma tentativa de envio para quem
//   pediu para não receber. Ela sai da audiência antes de existir linha;
//   quantos saíram vai para a trilha (`broadcast_audit_log`).
//
// Sobre a forma deste arquivo (§6.6)
//
//   As etapas acima viraram funções nomeadas quando o teste A/B chegou.
//   Um teste A/B é a MESMA audiência resolvida uma vez e depois dividida
//   entre dois templates: reimplementar as etapas 1–5 numa segunda
//   função seria criar duas fontes de verdade para "quem pode receber" —
//   e a primeira divergência apareceria como o braço A excluindo um
//   opt-out que o braço B alcançou. `planDashboardBroadcast` e
//   `planAbTestBroadcast` são duas composições das mesmas peças.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  clampSplitPercent,
  splitInTwo,
  AB_DEFAULT_SPLIT_PERCENT,
} from '@/lib/broadcasts/ab-test';
import { resolveAudienceContacts } from '@/lib/audience/resolve';
import type { AudienceConfig } from '@/lib/audience/estimate';
import { excludesOptedOut, isOptedOut } from '@/lib/contacts/consent';
import { isWhatsappInvalid } from '@/lib/contacts/whatsapp-status';
import { decrypt } from '@/lib/whatsapp/encryption';
import { isMediaHeaderTemplate } from '@/lib/whatsapp/header-media';
import { isMessageTemplate } from '@/lib/whatsapp/template-row-guard';
import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';
import { resolveCloudConfig } from '@/lib/whatsapp/cloud-channels';
import { findTemplateRowForWaba } from '@/lib/whatsapp/template-waba';
import { ChannelNotConfiguredError } from '@/lib/channels/errors';
import {
  channelSourceFromId,
  type NonConversationChannelSource,
} from '@/lib/channels/send-log';
import {
  assertBroadcastTemplateChannel,
  assertHeaderMediaInAccount,
  BroadcastError,
  assertAccountCanBroadcast,
  toBroadcastChannelError,
  type BroadcastPlan,
} from '@/lib/whatsapp/broadcast-core';
import {
  fetchCustomValueIndex,
  resolveVariables,
  usesCustomFields,
  type CustomValueIndex,
  type VariableMapping,
} from '@/lib/whatsapp/broadcast-variables';
import type { Contact, MessageTemplate } from '@/types';
import { MAX_DASHBOARD_RECIPIENTS } from '@/lib/broadcasts/limits';

/**
 * Teto absoluto de destinatários por disparo do painel. Definido em
 * `src/lib/broadcasts/limits.ts` — reexportado daqui para não quebrar
 * quem já importa deste módulo — porque a validação client-safe de
 * `AudienceConfig` (`parse-audience.ts`, usada em `loadBroadcastDraft`/
 * `saveBroadcastDraft`, SPEC 070 §3.1) precisa do mesmo número sem
 * herdar as dependências server-only deste arquivo.
 */
export { MAX_DASHBOARD_RECIPIENTS };

/**
 * Ritmo do fan-out. 10 envios por segundo é o mesmo par que o laço do
 * navegador usava e mantém a campanha confortavelmente abaixo do limite
 * de taxa por número da Meta.
 */
export const SEND_BATCH_SIZE = 10;
export const SEND_BATCH_DELAY_MS = 1000;

/** Linhas por INSERT de destinatários. */
const INSERT_CHUNK = 200;

const INVALID_PHONE_MESSAGE = 'Invalid phone number format';

export interface DashboardBroadcastInput {
  name: string;
  templateName: string;
  templateLanguage: string;
  audience: AudienceConfig;
  variables: Record<string, VariableMapping>;
  /**
   * URL de mídia para header IMAGE/VIDEO/DOCUMENT, escolhida no passo 3.
   * Sobrepõe a URL guardada no template.
   */
  headerMediaUrl?: string;
  /**
   * Número oficial que envia esta campanha (SPEC 064 D-3/§6.3, passo
   * "Enviar por"). Ausente = canal Cloud padrão. Resolvido e GRAVADO na
   * criação (disparo imediato) ou no agendamento — nunca recalculado no
   * disparo em si, para que trocar o padrão da conta não desvie uma
   * campanha já criada.
   */
  channelId?: string | null;
  /**
   * SPEC 065 §11 (achado de code review) — `broadcasts.channel_source`
   * gravado NO AGENDAMENTO (migração 076). Só o cron, ao re-despachar
   * uma campanha `scheduled`, tem este valor para passar; o disparo
   * imediato deixa ausente e `loadWhatsappConfig` calcula na hora, a
   * partir de `channelId`.
   */
  channelSource?: NonConversationChannelSource | null;
}

/**
 * A metade do teste A/B que difere entre os braços (§6.6): template,
 * variáveis e mídia de header. Nome, audiência e agendamento pertencem
 * ao teste inteiro, não a um braço — por isso não estão aqui.
 */
export interface AbVariantInput {
  templateName: string;
  templateLanguage: string;
  variables: Record<string, VariableMapping>;
  headerMediaUrl?: string;
}

/** O plano de UM braço: o que `deliverBroadcast` consome. */
export interface ArmPlan extends BroadcastPlan {
  /** Linhas criadas em `broadcast_recipients` — inclui as inválidas. */
  totalRecipients: number;
}

export interface DashboardBroadcastPlan extends ArmPlan {
  /**
   * Contatos retirados da audiência por estarem em `opted_out` (§6.8).
   * Não viraram destinatário nem consumiram cota. Vai para a trilha.
   */
  excludedOptedOut: number;
  /**
   * Contatos retirados da audiência por `whatsapp_status = 'invalid'`
   * (§6.4) — número morto. Mesmo tratamento do opt-out: não vira
   * destinatário, não consome cota, vai para a trilha.
   */
  excludedInvalidWhatsapp: number;
}

export interface PlanDashboardBroadcastParams {
  accountId: string;
  userId: string;
  input: DashboardBroadcastInput;
  /**
   * Máximo de contatos que o tier da conta permite em UM disparo,
   * vindo de `loadAccountQuota`. `Infinity` para TIER_UNLIMITED.
   */
  batchLimit: number;
  /**
   * Id de um `broadcasts` que já existe e deve ser ADOTADO em vez de um
   * INSERT novo — é assim que o cron da §6.3 retoma uma campanha
   * `scheduled` que ele acabou de travar em `sending`, e é também como
   * a rota de disparo direto (SPEC 070 §6.1) reusa o rascunho aberto na
   * edição, sem criar uma segunda linha ao lado dele.
   *
   * O UPDATE de adoção casa por id — mas a pré-condição `status =
   * 'draft'` só é dispensada quando `rowAlreadyClaimed` diz que sim.
   */
  adoptBroadcastId?: string;
  /**
   * Achado de code review (SPEC 070) — `true` SÓ quando o CHAMADOR já
   * garantiu, com seu próprio UPDATE atômico, que esta linha está
   * exclusivamente sua antes de chamar aqui. Hoje, só o cron faz isso
   * (`UPDATE … WHERE status = 'scheduled'/'awaiting_check'`, que já
   * move o status para `sending`): nesse caso o status já não é mais
   * `draft` quando `materializeArm` roda, então repetir a pré-condição
   * faria o UPDATE de adoção não casar nada.
   *
   * A rota de disparo direto do usuário (`POST /api/broadcasts/send`)
   * NUNCA passa isto — ela só LÊ o rascunho antes (`resolveAdoptedDraft`,
   * uma SELECT comum, não um claim), então `materializeArm` continua
   * exigindo `status = 'draft'` no UPDATE de adoção. É a única defesa
   * contra duas abas disparando o mesmo rascunho ao mesmo tempo — sem
   * isto, ambas adotam e enviam a mesma campanha duas vezes.
   */
  rowAlreadyClaimed?: boolean;
  /**
   * SPEC 090 Q-14 — o `updated_at` da linha como o CHAMADOR a leu, quando
   * o conteúdo do disparo (template, variáveis, mídia, audiência) veio
   * dessa leitura e não de quem chama. Só a API pública passa isto: ela
   * lê o rascunho, confere e só então adota; um `PATCH` que caia nesse
   * intervalo seria sobrescrito pelos valores lidos antes e o envio
   * sairia com a versão velha, embora o `PATCH` tenha respondido 200.
   * Com este valor o UPDATE de adoção também exige `updated_at` igual
   * (o gatilho `set_updated_at` da 001 sobe a coluna em todo UPDATE), e
   * a linha que mudou vira `draft_changed` (409). Passe a string como
   * veio do PostgREST: ela tem microssegundos, e um `Date` os perderia.
   *
   * O painel não passa: o wizard envia o próprio conteúdo, que é o que o
   * usuário está vendo. O cron também não: o claim dele já trava a linha.
   */
  expectedUpdatedAt?: string;
  /**
   * SPEC 057 D-1 — `canEditSettings(role)` de quem disparou (ou, no cron,
   * de quem agendou). Admin+ cria etiquetas ausentes da planilha; demais
   * papéis só vinculam as que já existem.
   */
  canCreateTags?: boolean;
  /**
   * Disparo PARCIAL (SPEC 069 R6): esta chamada é uma FATIA de uma
   * campanha que já existe e que vai receber outras fatias depois.
   *
   * Só faz sentido junto de `adoptBroadcastId`, e muda uma coisa: o
   * UPDATE de adoção não reescreve os três campos que pertencem à
   * campanha INTEIRA, não a esta fatia —
   *
   *   `audience_filter`  a audiência de verdade é a original; gravar a
   *                      lista de ids deste ciclo apagaria o que o
   *                      usuário escolheu e a tela mostraria a última
   *                      fatia como se fosse a audiência;
   *   `total_recipients` cada fatia acrescenta destinatários, não
   *                      substitui — quem soma é o chamador, depois do
   *                      INSERT;
   *   `status`           quem manda no status é a máquina do §7.3
   *                      (`partial-send.ts`), que sabe se ainda falta
   *                      checar. Deixar `sending` aqui faria a campanha
   *                      parecer viva entre ciclos e, se o processo
   *                      morresse, presa em `sending` para sempre.
   *
   * Os destinatários continuam sendo INSERIDOS normalmente: é a
   * existência da linha em `broadcast_recipients` que impede a mesma
   * pessoa de entrar em duas fatias.
   */
  partialAppend?: boolean;
}

// ============================================================
// ETAPAS COMPARTILHADAS
// ============================================================

interface SendContext {
  /** Canal que efetivamente envia (SPEC 064 D-3) — vai para `broadcasts.channel_id`. */
  channelId: string;
  /** De onde veio `channelId` (SPEC 065 §11) — ver `ArmPlan.channelSource`. */
  channelSource: NonConversationChannelSource;
  /** WABA do canal — decide quais templates este número pode usar (D-2). */
  wabaId: string | null;
  phoneNumberId: string;
  accessToken: string;
  /** A linha local do template, ou `null` se ela não existe por aqui. */
  templateRow: MessageTemplate | null;
  /** A mesma linha com a mídia do passo 3 injetada, quando cabe. */
  templateForSend: MessageTemplate | null;
  /** URL já normalizada — é ela que vai para `broadcasts`. */
  headerMediaUrl: string;
}

/**
 * WhatsApp configurado + token decifrado. Falha cedo, antes de tudo.
 *
 * `channelId` ausente = canal Cloud padrão (D-11); explícito = o número
 * escolhido no passo "Enviar por" (imediato) ou o que ficou gravado no
 * agendamento (cron re-resolvendo). Nos dois casos `resolveCloudConfig`
 * recusa canal `disabled`/removido — é o que dá ao cron o
 * `channel_unavailable` do D-3 em vez de cair de volta no padrão sozinho.
 *
 * `channelSourceOverride` (SPEC 065 §11, achado de code review) — o
 * cron passa aqui o `broadcasts.channel_source` que foi gravado NO
 * AGENDAMENTO (migração 076), porque `channelId` sozinho não distingue
 * "alguém escolheu" de "herdou o padrão da conta que era vigente
 * naquele momento" — os dois chegam aqui como o MESMO `channelId`
 * preenchido. Sem o override, a ausência/presença de `channelId` NESTA
 * chamada seria o único sinal, e para uma campanha agendada isso é
 * sempre "presente" — sempre `'resource'`, mesmo quando o agendamento
 * usou o padrão. `undefined`/`null` = "não sei, calcule como sempre" —
 * o caminho do disparo imediato e do PRÓPRIO agendamento (que ainda
 * não tem nada gravado) continuam intactos.
 */
async function loadWhatsappConfig(
  db: SupabaseClient,
  accountId: string,
  channelId?: string | null,
  channelSourceOverride?: NonConversationChannelSource | null
): Promise<{
  channelId: string;
  channelSource: NonConversationChannelSource;
  wabaId: string | null;
  phoneNumberId: string;
  accessToken: string;
}> {
  // SPEC 049 §5.3 — before the generic "not configured", tell a QR-only
  // account the real reason: broadcast just isn't available to them.
  await assertAccountCanBroadcast(db, accountId);

  let channel: Awaited<ReturnType<typeof resolveCloudConfig>>['channel'];
  let config: Awaited<ReturnType<typeof resolveCloudConfig>>['config'];
  try {
    ({ channel, config } = await resolveCloudConfig(
      db,
      accountId,
      channelId ?? null
    ));
  } catch (e) {
    if (e instanceof ChannelNotConfiguredError)
      throw toBroadcastChannelError(e);
    throw e;
  }

  return {
    channelId: channel.id,
    // SPEC 065 §11 — o override (channel_source gravado no
    // agendamento) manda quando presente; na ausência dele, o
    // parâmetro `channelId` RECEBIDO NESTA CHAMADA é o único sinal
    // disponível (correto para disparo imediato e para o próprio
    // agendamento, que ainda não gravou nada).
    channelSource: channelSourceOverride ?? channelSourceFromId(channelId),
    wabaId: config.waba_id ?? null,
    phoneNumberId: config.phone_number_id,
    accessToken: decrypt(config.access_token),
  };
}

/**
 * Lê a linha local do template e injeta a mídia escolhida no passo 3.
 *
 * A URL entra como se fosse a URL guardada do template. Assim o
 * `createHeaderMediaResolver` do fan-out continua podendo CACHEAR a
 * assinatura e reassinar a cada poucos minutos — passá-la como override
 * por destinatário faria uma assinatura nova para cada pessoa da
 * audiência.
 */
async function loadTemplateForSend(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  templateLanguage: string,
  rawHeaderMediaUrl: string | undefined,
  /** WABA do canal resolvido em {@link loadWhatsappConfig} (D-2). */
  wabaId: string | null
): Promise<
  Pick<SendContext, 'templateRow' | 'templateForSend' | 'headerMediaUrl'>
> {
  const rawTemplateRow = await findTemplateRowForWaba(db, {
    accountId,
    name: templateName,
    language: templateLanguage,
    wabaId,
  });

  if (rawTemplateRow && !isMessageTemplate(rawTemplateRow)) {
    throw new BroadcastError(
      'template_malformed',
      'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before broadcasting.',
      500
    );
  }
  const templateRow = (rawTemplateRow as MessageTemplate | null) ?? null;

  const headerMediaUrl = rawHeaderMediaUrl?.trim() ?? '';
  const templateForSend =
    templateRow && headerMediaUrl && isMediaHeaderTemplate(templateRow)
      ? { ...templateRow, header_media_url: headerMediaUrl }
      : templateRow;

  // SPEC 090 Q-20 — a mídia que de fato sai no header (a do passo 3 ou,
  // sem ela, a padrão do template). O fan-out assina com `service_role`:
  // arquivo de outra conta é 400, antes de existir linha. Vale para o
  // painel, a API, o A/B e o cron. Template sem header de mídia não
  // assina nada: uma URL esquecida na linha não bloqueia o envio.
  await assertEffectiveHeaderMedia(db, accountId, templateRow, headerMediaUrl);

  return { templateRow, templateForSend, headerMediaUrl };
}

/**
 * Q-20: a mídia efetiva do header de `templateRow` (a escolhida no envio
 * ou, sem ela, a padrão do template) é desta conta? Só templates de
 * header de mídia; os demais nunca assinam mídia.
 */
async function assertEffectiveHeaderMedia(
  db: SupabaseClient,
  accountId: string,
  templateRow: MessageTemplate | null,
  rawHeaderMediaUrl: string | null | undefined
): Promise<void> {
  if (!isMediaHeaderTemplate(templateRow)) return;
  const url = rawHeaderMediaUrl?.trim() || templateRow?.header_media_url;
  await assertHeaderMediaInAccount(db, accountId, url);
}

interface ResolvedAudience {
  contacts: Contact[];
  excludedOptedOut: number;
  excludedInvalidWhatsapp: number;
}

/**
 * Etapas 2–3b: resolve a audiência e aplica as duas exclusões que
 * acontecem ANTES de existir destinatário.
 *
 * Este é o ponto de imposição de verdade. Os contadores da triagem e a
 * estimativa do wizard são a mesma regra mostrada ao usuário; um cliente
 * adulterado passa por cima deles, e não por cima daqui.
 */
async function resolveSendableAudience(
  db: SupabaseClient,
  {
    accountId,
    userId,
    audience,
    templateCategory,
    canCreateTags,
  }: {
    accountId: string;
    userId: string;
    audience: AudienceConfig;
    /** Categoria do template — decide se o opt-out se aplica (§6.8). */
    templateCategory: string | null;
    /** SPEC 057 D-1 — admin+ pode criar etiquetas ausentes da planilha. */
    canCreateTags?: boolean;
  }
): Promise<ResolvedAudience> {
  const resolved = await resolveAudienceContacts(db, {
    accountId,
    userId,
    audience,
    canCreateTags,
  });

  // ── Opt-out (LGPD, §6.8) ───────────────────────────────────────
  // A categoria do template decide: marketing exclui quem pediu para
  // sair; Utility/Authentication alcança (ver `excludesOptedOut`). Sem
  // linha de template local a categoria é desconhecida e a regra é a
  // conservadora — não mandar.
  const applyOptOut = excludesOptedOut(templateCategory);
  const afterOptOut = applyOptOut
    ? resolved.filter((c) => !isOptedOut(c))
    : resolved;
  const excludedOptedOut = resolved.length - afterOptOut.length;

  // ── Número morto (§6.4) ─────────────────────────────────────────
  // Ao contrário do opt-out, não depende da categoria do template: um
  // número que a Meta já rejeitou ou que falhou duas vezes seguidas não
  // vale a pena tentar de novo por nenhum motivo. Mesmo tratamento —
  // sai da audiência ANTES de virar destinatário ou consumir cota, em
  // vez de nascer `failed` e inflar `total_recipients` (a distorção que
  // a §6.4 existe para evitar).
  const contacts = afterOptOut.filter((c) => !isWhatsappInvalid(c));
  const excludedInvalidWhatsapp = afterOptOut.length - contacts.length;

  if (contacts.length === 0) {
    // Uma audiência que sumiu INTEIRA por opt-out ou número morto não é
    // "audiência vazia": o usuário selecionou pessoas e nenhuma pode
    // receber. O código próprio é o que deixa a UI dizer isso em vez de
    // mandar ele conferir um filtro que está certo.
    const code =
      excludedOptedOut > 0
        ? 'all_opted_out'
        : excludedInvalidWhatsapp > 0
          ? 'all_whatsapp_invalid'
          : 'empty_audience';
    const message =
      excludedOptedOut > 0
        ? `Every contact in this audience has opted out of marketing (${excludedOptedOut}).`
        : excludedInvalidWhatsapp > 0
          ? `Every contact in this audience has a dead WhatsApp number (${excludedInvalidWhatsapp}).`
          : 'No contacts found for this audience.';
    throw new BroadcastError(code, message, 400);
  }
  if (contacts.length > MAX_DASHBOARD_RECIPIENTS) {
    throw new BroadcastError(
      'too_many_recipients',
      `A broadcast is capped at ${MAX_DASHBOARD_RECIPIENTS} recipients; split this audience.`,
      400
    );
  }

  return { contacts, excludedOptedOut, excludedInvalidWhatsapp };
}

/** Um contato já avaliado: com telefone utilizável, ou sem. */
interface EvaluatedContact {
  contact: Contact;
  /** `null` = não passou no E.164; a linha nasce `failed` com o motivo. */
  phone: string | null;
}

/**
 * Etapa 4. Sanitiza antes da cota: um número inválido nunca vira
 * conversa na Meta, então não deve consumir cota nem bloquear um disparo
 * que caberia. As linhas continuam sendo criadas — aparecem na tela de
 * detalhe como `failed` com o motivo, em vez de sumirem sem explicação.
 */
function evaluatePhones(contacts: Contact[]): EvaluatedContact[] {
  return contacts.map((contact) => {
    const phone = sanitizePhoneForMeta(contact.phone ?? '');
    return { contact, phone: isValidE164(phone) ? phone : null };
  });
}

function countSendable(evaluated: EvaluatedContact[]): number {
  return evaluated.reduce((n, e) => (e.phone ? n + 1 : n), 0);
}

/**
 * Etapa 5 — o controle, não a dica.
 *
 * Os avisos do wizard são UX; um cliente adulterado passa por cima deles
 * sem esforço. Este teste é o que efetivamente protege o número da conta
 * (§4.5, item 4).
 */
export function assertFitsQuota(sendable: number, batchLimit: number): void {
  if (Number.isFinite(batchLimit) && sendable > batchLimit) {
    throw new BroadcastError(
      'quota_exceeded',
      `This broadcast targets ${sendable} contacts but the account's messaging tier allows at most ${batchLimit} per broadcast.`,
      409
    );
  }
}

function audienceFilterOf(audience: AudienceConfig) {
  return {
    type: audience.type,
    tagIds: audience.tagIds,
    customField: audience.customField,
    excludeTagIds: audience.excludeTagIds,
    draftId: audience.draftId,
  };
}

interface MaterializeArmParams {
  accountId: string;
  userId: string;
  name: string;
  templateName: string;
  templateLanguage: string;
  variables: Record<string, VariableMapping>;
  context: SendContext;
  audience: AudienceConfig;
  /** Os contatos DESTE braço, já avaliados. */
  members: EvaluatedContact[];
  /** Ver `PlanDashboardBroadcastParams.adoptBroadcastId`. */
  adoptBroadcastId?: string;
  /** Ver `PlanDashboardBroadcastParams.rowAlreadyClaimed`. */
  rowAlreadyClaimed?: boolean;
  /** Ver `PlanDashboardBroadcastParams.expectedUpdatedAt`. */
  expectedUpdatedAt?: string;
  /** Ver `PlanDashboardBroadcastParams.partialAppend`. */
  partialAppend?: boolean;
  /** Rótulo do braço no teste A/B (§6.6). Ausente = campanha comum. */
  variantLabel?: 'A' | 'B';
  /** Só na variante B: aponta para a linha da variante A. */
  parentBroadcastId?: string;
  /** Só na variante A: a fatia da audiência que coube a ela. */
  abSplitPercent?: number;
}

/**
 * O UPDATE de adoção não casou nenhuma linha. Sem `expectedUpdatedAt` a
 * causa é a de sempre (sumiu, é de outra conta ou já saiu de `draft`) e o
 * erro é o de sempre, sem ir ao banco de novo. Com ele (só a API, Q-14),
 * uma releitura separa "alguém editou o rascunho depois da leitura"
 * (`draft_changed`, 409: reler e tentar de novo) dos outros casos.
 */
async function adoptionMissError(
  db: SupabaseClient,
  accountId: string,
  adoptId: string,
  expectedUpdatedAt: string | undefined,
  updateError: { code?: string } | null
): Promise<BroadcastError> {
  const missing = new BroadcastError(
    'draft_not_found',
    'This draft no longer exists or was already sent.',
    404
  );
  if (expectedUpdatedAt === undefined) return missing;
  // Só "zero linhas" (PGRST116 do `.single()`, ou nenhum erro) pode ser
  // uma edição concorrente. Outra falha do banco não é "releia e repita":
  // fica o erro de sempre.
  if (updateError && updateError.code !== 'PGRST116') return missing;
  const { data } = await db
    .from('broadcasts')
    .select('status')
    .eq('id', adoptId)
    .eq('account_id', accountId)
    .maybeSingle();
  if ((data as { status?: string } | null)?.status !== 'draft') return missing;
  return new BroadcastError(
    'draft_changed',
    'This draft was changed after it was read; read it again and retry.',
    409
  );
}

/**
 * Etapas 6–8: persiste o braço (broadcast + destinatários) e devolve o
 * plano pareando cada linha com telefone e variáveis.
 *
 * Duas exceções ao INSERT, que caem no mesmo UPDATE:
 *
 *   • `staged` — o `broadcasts` já existe (criado pelo stage, §3.3) com
 *     `status = 'draft'`. Enviá-lo é um UPDATE desse mesmo rascunho, o
 *     que faz o draftId da triagem virar o id de verdade do disparo em
 *     vez de deixar um rascunho órfão ao lado de um broadcast novo.
 *   • `adoptBroadcastId` — o chamador quer adotar uma linha específica
 *     em vez de inserir. Dois motivos bem diferentes levam a isto, e é
 *     por isso que `rowAlreadyClaimed` existe:
 *
 *       - o cron (§6.3) já travou a linha antes de chamar aqui — um
 *         `UPDATE … WHERE status = 'scheduled'/'awaiting_check'` que já
 *         moveu o status para `sending` e garantiu exclusividade. Repetir
 *         `status = 'draft'` neste UPDATE não casaria nada (o status já
 *         não é mais `draft`) — por isso o chamador passa
 *         `rowAlreadyClaimed: true`, e este UPDATE dispensa a
 *         pré-condição.
 *       - a rota de disparo direto do usuário (SPEC 070 §6.1) adota o
 *         rascunho aberto na edição, mas NUNCA travou a linha antes —
 *         só leu (`resolveAdoptedDraft`, uma SELECT comum). Sem
 *         `rowAlreadyClaimed`, este UPDATE precisa continuar exigindo
 *         `status = 'draft'` — é a ÚNICA defesa contra duas abas
 *         disparando o mesmo rascunho ao mesmo tempo. Achado de code
 *         review: antes desta correção, a mera presença de
 *         `adoptBroadcastId` (não quem o mandou) desligava a
 *         pré-condição, e a rota de disparo do usuário passou a mandá-lo
 *         sem nunca ter reivindicado a linha — duas abas conseguiam
 *         adotar e enviar a MESMA campanha duas vezes.
 */
async function materializeArm(
  db: SupabaseClient,
  {
    accountId,
    userId,
    name,
    templateName,
    templateLanguage,
    variables,
    context,
    audience,
    members,
    adoptBroadcastId,
    rowAlreadyClaimed,
    expectedUpdatedAt,
    partialAppend,
    variantLabel,
    parentBroadcastId,
    abSplitPercent,
  }: MaterializeArmParams
): Promise<ArmPlan> {
  const contacts = members.map((m) => m.contact);
  const sendable = members.filter(
    (m): m is EvaluatedContact & { phone: string } => m.phone !== null
  );
  const invalidContactIds = members
    .filter((m) => m.phone === null)
    .map((m) => m.contact.id);

  // ── Variáveis ──────────────────────────────────────────────────
  // A leitura em lote de campos personalizados só acontece se o
  // mapeamento realmente usar algum — o caso comum (só estáticos e
  // campos nativos) não paga nada por ela.
  const customValueIndex: CustomValueIndex = usesCustomFields(variables)
    ? await fetchCustomValueIndex(
        db,
        sendable.map((s) => s.contact.id)
      )
    : new Map();

  // ── Persistir ──────────────────────────────────────────────────
  // Os contadores por status são do trigger agregador (migrações
  // 003/005), derivados das linhas de `broadcast_recipients`. Semear um
  // valor aqui seria sobrescrito na primeira mudança de destinatário.
  // SPEC 069 R6: numa fatia parcial, três campos pertencem à campanha
  // inteira e não a esta chamada — ver `PlanDashboardBroadcastParams.
  // partialAppend` para o porquê de cada um.
  const wholeCampaignFields = partialAppend
    ? {}
    : {
        audience_filter: audienceFilterOf(audience),
        status: 'sending' as const,
        total_recipients: contacts.length,
      };

  const row = {
    name,
    template_name: templateName,
    template_language: templateLanguage,
    template_variables: variables,
    // Persistido também no disparo imediato: é o que permite a um
    // futuro cron de drenagem (§12, item 8) retomar uma campanha
    // cortada no meio sem perder a mídia do header.
    header_media_url: context.headerMediaUrl || null,
    // SPEC 064 D-3: gravado AGORA, inclusive no ramo `staged` — a
    // triagem cria o rascunho antes do passo "Enviar por" decidir o
    // canal, então esta é a primeira vez que ele existe para a linha.
    channel_id: context.channelId,
    // SPEC 065 §11 (migração 076) — mesmo valor que alimentou
    // `context` (calculado fresco no disparo imediato, ou lido de volta
    // de `broadcasts.channel_source` quando o cron está adotando um
    // agendamento via `adoptBroadcastId`).
    channel_source: context.channelSource,
    ...wholeCampaignFields,
  };

  // As colunas do §6.6 só entram quando há teste — uma campanha comum
  // não deve carregar `variant_label: null` explícito no UPDATE de
  // adoção (o CHECK da 051 aceita, mas o diff da linha mentiria sobre o
  // que o disparo decidiu).
  const abColumns = variantLabel
    ? {
        variant_label: variantLabel,
        parent_broadcast_id: parentBroadcastId ?? null,
        ab_split_percent: abSplitPercent ?? null,
      }
    : {};

  let broadcastId: string;

  const adoptId =
    adoptBroadcastId ??
    (audience.type === 'staged' ? audience.draftId : undefined);

  // Uma fatia parcial sem campanha para adotar criaria uma linha nova
  // sem status nem total — erro de programação, não estado do sistema.
  if (partialAppend && !adoptId) {
    throw new BroadcastError(
      'bad_request',
      'partialAppend requires adoptBroadcastId.',
      400
    );
  }

  if (audience.type === 'staged' && !adoptId) {
    throw new BroadcastError(
      'bad_request',
      "Staged audience is missing 'draftId'.",
      400
    );
  }

  if (adoptId) {
    // SPEC 090 P-1: conta explícita. A rota do painel passa o cliente de
    // sessão (RLS escopa), mas a API pública passa `service_role`, sem
    // RLS — sem este filtro, um `draftId` de outra conta seria adotado.
    let update = db
      .from('broadcasts')
      .update({ ...row, ...abColumns })
      .eq('id', adoptId)
      .eq('account_id', accountId);

    // A precondição de estado é a defesa contra duas requisições
    // adotando a mesma linha ao mesmo tempo — um rascunho já enviado (ou
    // já sendo enviado por OUTRA requisição concorrente) não pode ser
    // reenviado por uma segunda aba. Só dispensa quando o CHAMADOR já
    // garantiu a exclusividade sozinho, com o próprio claim atômico
    // (`rowAlreadyClaimed: true` — hoje, só o cron faz isso, e é por
    // isso que o status já não é mais `draft` quando ele chega aqui:
    // repetir a pré-condição faria o UPDATE não casar nada e o disparo
    // agendado "desaparecer"). A mera presença de `adoptBroadcastId` NÃO
    // basta — achado de code review: a rota de disparo direto do
    // usuário (§6.1) também adota uma linha por id, mas nunca a
    // reivindicou antes (só leu), então PRECISA da mesma pré-condição.
    if (!rowAlreadyClaimed) update = update.eq('status', 'draft');
    // Q-14: o conteúdo veio de uma leitura do chamador; a linha tem de
    // estar como ele a leu.
    if (expectedUpdatedAt !== undefined) {
      update = update.eq('updated_at', expectedUpdatedAt);
    }

    const { data: updated, error: updateError } = await update
      .select('id')
      .single();

    // O filtro de conta (P-1) e a RLS da sessão escopam por conta; um id
    // de outra conta ou um rascunho já enviado simplesmente não casa
    // nenhuma linha, e cai aqui — nunca num "sucesso" silencioso sobre o
    // registro errado.
    if (updateError || !updated) {
      throw await adoptionMissError(
        db,
        accountId,
        adoptId,
        expectedUpdatedAt,
        updateError
      );
    }
    broadcastId = updated.id as string;

    // As linhas staged já cumpriram o papel: viraram `contacts` e o
    // `audience_filter` acima. Deixá-las para trás só confundiria quem
    // reabrisse a triagem de um disparo já enviado. Falha aqui é
    // cosmética — os destinatários de verdade já existem — então só loga.
    // Rodar isto também no caminho do cron é inofensivo: um agendamento
    // sem staging simplesmente não tem linha para apagar.
    const { error: purgeError } = await db
      .from('broadcast_audience_staging')
      .delete()
      .eq('broadcast_id', broadcastId);
    if (purgeError) {
      console.error(
        '[broadcast-dispatch] purge staging rows error:',
        purgeError
      );
    }
  } else {
    const { data: broadcast, error: broadcastError } = await db
      .from('broadcasts')
      .insert({
        user_id: userId,
        account_id: accountId,
        ...row,
        ...abColumns,
      })
      .select('id')
      .single();

    if (broadcastError || !broadcast) {
      console.error(
        '[broadcast-dispatch] create broadcast error:',
        broadcastError
      );
      throw new BroadcastError('internal', 'Failed to create broadcast', 500);
    }
    broadcastId = broadcast.id as string;
  }

  const rowIdByContact = new Map<string, string>();
  for (let i = 0; i < contacts.length; i += INSERT_CHUNK) {
    const chunk = contacts.slice(i, i + INSERT_CHUNK).map((c) => ({
      broadcast_id: broadcastId,
      contact_id: c.id,
      status: 'pending' as const,
    }));

    const { data: inserted, error: recipientError } = await db
      .from('broadcast_recipients')
      .insert(chunk)
      .select('id, contact_id');

    if (recipientError || !inserted) {
      // Rodar com um conjunto incompleto de destinatários é pior do que
      // não rodar: os webhooks de status não achariam as linhas
      // faltantes e os contadores agregados ficariam à deriva. Marca o
      // disparo como falho para o usuário ver o problema, e aborta.
      await db
        .from('broadcasts')
        .update({ status: 'failed' })
        .eq('id', broadcastId);
      console.error(
        '[broadcast-dispatch] create recipients error:',
        recipientError
      );
      throw new BroadcastError('internal', 'Failed to create broadcast', 500);
    }

    for (const r of inserted) {
      rowIdByContact.set(r.contact_id as string, r.id as string);
    }
  }

  // Telefone inválido não vai à Meta: a linha já nasce terminal, com o
  // motivo legível na tela de detalhe.
  if (invalidContactIds.length > 0) {
    const invalidRowIds = invalidContactIds
      .map((id) => rowIdByContact.get(id))
      .filter((id): id is string => Boolean(id));

    for (let i = 0; i < invalidRowIds.length; i += INSERT_CHUNK) {
      const { error } = await db
        .from('broadcast_recipients')
        .update({ status: 'failed', error_message: INVALID_PHONE_MESSAGE })
        .in('id', invalidRowIds.slice(i, i + INSERT_CHUNK));
      if (error) {
        console.error('[broadcast-dispatch] mark invalid error:', error);
      }
    }
  }

  const planned = sendable
    .map(({ contact, phone }) => {
      const recipientRowId = rowIdByContact.get(contact.id);
      if (!recipientRowId) return null;
      return {
        recipientRowId,
        contactId: contact.id,
        phone,
        params: resolveVariables(
          variables,
          contact,
          customValueIndex.get(contact.id)
        ),
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);

  return {
    broadcastId,
    accountId,
    channelId: context.channelId,
    channelSource: context.channelSource,
    templateName,
    templateLanguage,
    phoneNumberId: context.phoneNumberId,
    accessToken: context.accessToken,
    templateRow: context.templateForSend,
    planned,
    rejected: invalidContactIds.length,
    totalRecipients: contacts.length,
  };
}

// ============================================================
// DISPARO DE UM TEMPLATE SÓ (§6.1)
// ============================================================

/**
 * Valida, resolve a audiência e persiste o disparo. Nada é enviado
 * aqui — o retorno vai para `deliverBroadcast`, tipicamente dentro de
 * um `after()`.
 *
 * Lança {@link BroadcastError}, que a rota mapeia para status + código.
 */
export async function planDashboardBroadcast(
  db: SupabaseClient,
  {
    accountId,
    userId,
    input,
    batchLimit,
    adoptBroadcastId,
    rowAlreadyClaimed,
    expectedUpdatedAt,
    canCreateTags,
    partialAppend,
  }: PlanDashboardBroadcastParams
): Promise<DashboardBroadcastPlan> {
  const templateLanguage = input.templateLanguage || 'en_US';

  const { channelId, channelSource, wabaId, phoneNumberId, accessToken } =
    await loadWhatsappConfig(
      db,
      accountId,
      input.channelId,
      input.channelSource
    );
  // SPEC 065 D-3 — inclusive na campanha AGENDADA que o cron acorda:
  // aqui o template foi escolhido há dias e pode ter sido recriado em
  // outro WABA desde então.
  await assertBroadcastTemplateChannel(db, {
    accountId,
    channelId,
    templateName: input.templateName,
    templateLanguage,
    // `loadWhatsappConfig` já devolveu o WABA acima (achado de code
    // review) — evita reconsultar `whatsapp_config`.
    channelWabaId: wabaId,
  });
  const template = await loadTemplateForSend(
    db,
    accountId,
    input.templateName,
    templateLanguage,
    input.headerMediaUrl,
    wabaId
  );
  const context: SendContext = {
    channelId,
    channelSource,
    wabaId,
    phoneNumberId,
    accessToken,
    ...template,
  };

  const { contacts, excludedOptedOut, excludedInvalidWhatsapp } =
    await resolveSendableAudience(db, {
      accountId,
      userId,
      audience: input.audience,
      templateCategory: context.templateRow?.category ?? null,
      canCreateTags,
    });

  const evaluated = evaluatePhones(contacts);
  const sendable = countSendable(evaluated);

  if (sendable === 0) {
    throw new BroadcastError(
      'empty_audience',
      'No contacts in this audience have a valid phone number.',
      400
    );
  }

  assertFitsQuota(sendable, batchLimit);

  const arm = await materializeArm(db, {
    accountId,
    userId,
    name: input.name,
    templateName: input.templateName,
    templateLanguage,
    variables: input.variables,
    context,
    audience: input.audience,
    members: evaluated,
    adoptBroadcastId,
    rowAlreadyClaimed,
    expectedUpdatedAt,
    partialAppend,
  });

  return { ...arm, excludedOptedOut, excludedInvalidWhatsapp };
}

// ============================================================
// TESTE A/B (SPEC 044 §6.6)
// ============================================================

export interface PlanAbTestParams {
  accountId: string;
  userId: string;
  /** A variante A: nome da campanha, audiência e o primeiro template. */
  input: DashboardBroadcastInput;
  /** O segundo template — e o mapeamento de variáveis DELE. */
  variant: AbVariantInput;
  /** Fatia da audiência sorteada para A (1–99). Padrão 50. */
  splitPercent?: number;
  /** Máximo de contatos por disparo — ver `PlanDashboardBroadcastParams`. */
  batchLimit: number;
  /** Linha a adotar para a variante A (rascunho staged ou agendamento). */
  adoptBroadcastId?: string;
  /** Ver `PlanDashboardBroadcastParams.rowAlreadyClaimed` — vale só para
   *  `adoptBroadcastId` (a variante A). A variante B nunca precisa: ela
   *  só adota quando `adoptVariantBroadcastId` vem do cron, que já a
   *  reivindicou pelo mesmo claim da variante A. */
  rowAlreadyClaimed?: boolean;
  /** Linha a adotar para a variante B — só o cron usa (§6.3 + §6.6). */
  adoptVariantBroadcastId?: string;
  /** Injetável para o teste fixar o sorteio; produção usa `Math.random`. */
  rng?: () => number;
  /** SPEC 057 D-1 — ver `PlanDashboardBroadcastParams.canCreateTags`. */
  canCreateTags?: boolean;
}

export interface AbTestPlan {
  variantA: ArmPlan;
  variantB: ArmPlan;
  /** Soma dos dois braços — é ela que vai para a trilha. */
  totalRecipients: number;
  excludedOptedOut: number;
  excludedInvalidWhatsapp: number;
  /** O percentual efetivamente usado, já normalizado. */
  splitPercent: number;
}

/**
 * Planeja um teste A/B: uma audiência, dois templates, dois braços
 * sorteados.
 *
 * Quatro decisões que o desenho impõe
 *
 *   1. **A audiência é resolvida UMA vez.** Resolver duas vezes (uma por
 *      braço) deixaria os dois conjuntos divergirem entre uma consulta e
 *      a outra — um contato criado no meio entra num braço só, e o
 *      "teste" passa a comparar audiências diferentes.
 *   2. **As duas categorias precisam bater.** Marketing exclui quem
 *      pediu opt-out; Utility não. Um teste entre categorias diferentes
 *      compararia dois públicos, não dois textos — e o resultado
 *      pareceria estatística.
 *   3. **A cota é conferida sobre o TOTAL.** Os dois braços saem na
 *      mesma janela de 24 h; conferir por braço deixaria passar um teste
 *      que estoura a cota da conta na soma.
 *   4. **O braço B é sempre uma linha NOVA**, exceto quando o cron passa
 *      `adoptVariantBroadcastId` — porque aí a linha já existe desde o
 *      agendamento e adotá-la é o que evita uma terceira campanha
 *      pendurada.
 */
export async function planAbTestBroadcast(
  db: SupabaseClient,
  {
    accountId,
    userId,
    input,
    variant,
    splitPercent = AB_DEFAULT_SPLIT_PERCENT,
    batchLimit,
    adoptBroadcastId,
    rowAlreadyClaimed,
    adoptVariantBroadcastId,
    rng,
    canCreateTags,
  }: PlanAbTestParams
): Promise<AbTestPlan> {
  const languageA = input.templateLanguage || 'en_US';
  const languageB = variant.templateLanguage || 'en_US';

  if (input.templateName === variant.templateName && languageA === languageB) {
    throw new BroadcastError(
      'ab_same_template',
      'An A/B test needs two different templates.',
      400
    );
  }

  const { channelId, channelSource, wabaId, phoneNumberId, accessToken } =
    await loadWhatsappConfig(
      db,
      accountId,
      input.channelId,
      input.channelSource
    );

  // SPEC 065 D-3 — os DOIS braços do teste A/B. Sem isto, um teste pode
  // nascer com a variante B de outro WABA (§2.A A3) e só a metade das
  // mensagens falha, o que estraga a comparação em vez de recusá-la.
  for (const [name, language] of [
    [input.templateName, languageA],
    [variant.templateName, languageB],
  ] as const) {
    await assertBroadcastTemplateChannel(db, {
      accountId,
      channelId,
      templateName: name,
      templateLanguage: language,
      // Mesmo canal para os dois braços — `wabaId` já resolvido acima
      // (achado de code review) evita reconsultar duas vezes.
      channelWabaId: wabaId,
    });
  }

  const templateA = await loadTemplateForSend(
    db,
    accountId,
    input.templateName,
    languageA,
    input.headerMediaUrl,
    wabaId
  );
  const templateB = await loadTemplateForSend(
    db,
    accountId,
    variant.templateName,
    languageB,
    variant.headerMediaUrl,
    wabaId
  );

  // Decisão 2. Só compara categorias quando as duas linhas existem
  // localmente: uma categoria desconhecida já cai na regra conservadora
  // do opt-out, e recusar por "não sei" bloquearia um teste legítimo de
  // uma conta que ainda não sincronizou os templates.
  const categoryA = templateA.templateRow?.category ?? null;
  const categoryB = templateB.templateRow?.category ?? null;
  if (categoryA && categoryB && categoryA !== categoryB) {
    throw new BroadcastError(
      'ab_category_mismatch',
      `Both variants must share a template category (got ${categoryA} and ${categoryB}).`,
      400
    );
  }

  const contextA: SendContext = {
    channelId,
    channelSource,
    wabaId,
    phoneNumberId,
    accessToken,
    ...templateA,
  };
  const contextB: SendContext = {
    channelId,
    channelSource,
    wabaId,
    phoneNumberId,
    accessToken,
    ...templateB,
  };

  const { contacts, excludedOptedOut, excludedInvalidWhatsapp } =
    await resolveSendableAudience(db, {
      accountId,
      userId,
      audience: input.audience,
      templateCategory: categoryA ?? categoryB,
      canCreateTags,
    });

  const evaluated = evaluatePhones(contacts);
  const sendable = evaluated.filter((e) => e.phone !== null);
  const unsendable = evaluated.filter((e) => e.phone === null);

  if (sendable.length < 2) {
    // Um braço vazio não é um teste, e o usuário precisa saber disso
    // ANTES de gastar a audiência — não descobrir na tela de comparação.
    throw new BroadcastError(
      'ab_audience_too_small',
      'An A/B test needs at least two contacts with a valid phone number.',
      400
    );
  }

  assertFitsQuota(sendable.length, batchLimit);

  // O sorteio vale sobre quem PODE receber; os números inválidos são
  // repartidos na mesma proporção só para que cada braço leve as próprias
  // linhas `failed`. Sortear os dois grupos juntos deixaria os tamanhos
  // dos braços à mercê de quantos números ruins caíram de cada lado.
  const percent = clampSplitPercent(splitPercent);
  const sendableSplit = splitInTwo(sendable, percent, rng);
  const unsendableSplit = splitInTwo(unsendable, percent, rng);

  const armAMembers = [...sendableSplit.a, ...unsendableSplit.a];
  const armBMembers = [...sendableSplit.b, ...unsendableSplit.b];

  const variantA = await materializeArm(db, {
    accountId,
    userId,
    name: input.name,
    templateName: input.templateName,
    templateLanguage: languageA,
    variables: input.variables,
    context: contextA,
    audience: input.audience,
    members: armAMembers,
    adoptBroadcastId,
    rowAlreadyClaimed,
    variantLabel: 'A',
    abSplitPercent: percent,
  });

  const variantB = await materializeArm(db, {
    accountId,
    userId,
    name: input.name,
    templateName: variant.templateName,
    templateLanguage: languageB,
    variables: variant.variables,
    context: contextB,
    audience: audienceForVariantB(input.audience),
    members: armBMembers,
    adoptBroadcastId: adoptVariantBroadcastId,
    // Só o cron manda `adoptVariantBroadcastId` (§6.3 + §6.6), e sempre
    // depois de reivindicar a linha pelo mesmo claim da variante A —
    // nunca fica ambíguo como o de cima, então não precisa vir de fora.
    rowAlreadyClaimed: Boolean(adoptVariantBroadcastId),
    variantLabel: 'B',
    parentBroadcastId: variantA.broadcastId,
  });

  return {
    variantA,
    variantB,
    totalRecipients: variantA.totalRecipients + variantB.totalRecipients,
    excludedOptedOut,
    excludedInvalidWhatsapp,
    splitPercent: percent,
  };
}

/**
 * A audiência como a variante B a registra.
 *
 * `staged` significa "esta linha É o rascunho da triagem" — e o rascunho
 * é a variante A. Guardar `staged` + `draftId` em B faria
 * `materializeArm` tentar adotar o mesmo rascunho duas vezes; o segundo
 * UPDATE não casaria nada (a linha já saiu de `draft`) e o teste
 * morreria com `draft_not_found`. Sem o `draftId`, o filtro registra o
 * que aquela linha de fato é: um recorte já materializado.
 */
function audienceForVariantB(audience: AudienceConfig): AudienceConfig {
  if (audience.type !== 'staged') return audience;
  return { type: 'all', excludeTagIds: audience.excludeTagIds };
}

// ============================================================
// AGENDAMENTO (SPEC 044 §6.3)
// ============================================================

export interface ScheduleDashboardBroadcastParams {
  accountId: string;
  userId: string;
  input: DashboardBroadcastInput;
  /** Instante do disparo, já validado como futuro pela rota. */
  scheduledAt: Date;
  /** Fuso IANA em que o horário foi escolhido. */
  timeZone: string;
  /** O usuário aceitou disparar fora da janela permitida. */
  windowOverride: boolean;
  /**
   * Teste A/B agendado (§6.6): a segunda variante nasce junto, também em
   * `scheduled`, já apontando para a primeira. Quem divide a audiência é
   * o cron, na hora do envio — pelo mesmo motivo que ele resolve a
   * audiência lá e não aqui.
   */
  variant?: AbVariantInput;
  splitPercent?: number;
  /**
   * SPEC 070 §6.2 — linha de `broadcasts` a ADOTAR em vez de inserir.
   *
   * Antes desta SPEC, o agendamento só adotava quando a audiência era
   * `staged` (o rascunho da triagem). Um rascunho cuja audiência foi
   * TROCADA para etiquetas e depois agendado caía no `else`, fazia
   * `INSERT` e deixava o rascunho órfão ao lado do agendamento —
   * exatamente o que a §1.3 proíbe.
   *
   * A pré-condição `status = 'draft'` PERMANECE: este parâmetro vem do
   * cliente (a rota já conferiu conta e estado), e é ela que impede uma
   * segunda aba de agendar uma campanha que já saiu.
   */
  adoptBroadcastId?: string;
  /** Ver `PlanDashboardBroadcastParams.expectedUpdatedAt` (Q-14). */
  expectedUpdatedAt?: string;
}

export interface ScheduledBroadcast {
  broadcastId: string;
  scheduledAt: string;
  /** Id da variante B, quando o agendamento é um teste A/B. */
  variantBroadcastId?: string;
}

/**
 * Persiste um disparo AGENDADO. Não resolve audiência, não cria
 * destinatário, não toca na cota.
 *
 * Por que quase nada acontece aqui
 *
 *   Um agendamento é uma INTENÇÃO, não um disparo adiado. Resolver a
 *   audiência agora congelaria a lista: quem entrar na etiqueta amanhã
 *   ficaria de fora, quem pedir opt-out hoje à noite receberia de manhã,
 *   e a cota conferida agora não diz nada sobre a janela de 24 h que vai
 *   valer na hora do envio. Tudo isso é decidido pelo cron, no momento
 *   em que a campanha realmente sai — pelo MESMO
 *   `planDashboardBroadcast` do disparo imediato.
 *
 *   O que é validado agora é só o que já estaria errado agora: WhatsApp
 *   configurado e template existente. Falhar hoje é infinitamente melhor
 *   do que falhar às 9h de sábado sem ninguém olhando.
 */
export async function scheduleDashboardBroadcast(
  db: SupabaseClient,
  {
    accountId,
    userId,
    input,
    scheduledAt,
    timeZone,
    windowOverride,
    variant,
    splitPercent,
    adoptBroadcastId,
    expectedUpdatedAt,
  }: ScheduleDashboardBroadcastParams
): Promise<ScheduledBroadcast> {
  const templateLanguage = input.templateLanguage || 'en_US';

  // SPEC 049 §5.3 / 064 D-3 — same channel resolution as the immediate
  // path (`loadWhatsappConfig` above): a scheduled broadcast records its
  // number NOW, at scheduling, not at the hour it actually fires. That's
  // what stops "someone changed the default number" from silently
  // redirecting a campaign that was already scheduled.
  //
  // `channelSource` (SPEC 065 §11, achado de code review): calculado
  // AQUI — quando `input.channelId` ainda é o parâmetro original do
  // pedido, não o `channelId` já resolvido — e gravado junto de
  // `channel_id` na linha abaixo, para o cron poder ler os dois de
  // volta em vez de recalcular a partir de um `channel_id` que, uma
  // vez congelado, não distingue mais "escolhido" de "herdado do
  // padrão".
  const { channelId, channelSource, wabaId } = await loadWhatsappConfig(
    db,
    accountId,
    input.channelId
  );

  const templateRow = await assertTemplateExists(
    db,
    accountId,
    input.templateName,
    templateLanguage,
    wabaId
  );

  // SPEC 090 Q-20 — recusar AGORA a mídia de outra conta (o cron a
  // recusaria de novo, mas às 9h de sábado e como campanha falha). A
  // mídia efetiva: a escolhida ou, sem ela, a padrão do template.
  await assertEffectiveHeaderMedia(
    db,
    accountId,
    templateRow,
    input.headerMediaUrl
  );

  const percent = variant
    ? clampSplitPercent(splitPercent ?? AB_DEFAULT_SPLIT_PERCENT)
    : null;
  const variantLanguage = variant?.templateLanguage || 'en_US';

  if (variant) {
    if (
      variant.templateName === input.templateName &&
      variantLanguage === templateLanguage
    ) {
      throw new BroadcastError(
        'ab_same_template',
        'An A/B test needs two different templates.',
        400
      );
    }
    const variantTemplateRow = await assertTemplateExists(
      db,
      accountId,
      variant.templateName,
      variantLanguage,
      wabaId
    );
    await assertEffectiveHeaderMedia(
      db,
      accountId,
      variantTemplateRow,
      variant.headerMediaUrl
    );
  }

  const row = {
    name: input.name,
    template_name: input.templateName,
    template_language: templateLanguage,
    template_variables: input.variables,
    audience_filter: {
      type: input.audience.type,
      tagIds: input.audience.tagIds,
      customField: input.audience.customField,
      csvContacts: input.audience.csvContacts,
      excludeTagIds: input.audience.excludeTagIds,
      draftId: input.audience.draftId,
    },
    // `header_media_url` é coluna nova (048). Sem ela, um agendamento com
    // header de imagem perderia a mídia escolhida no passo 3 entre o
    // agendamento e o envio — é a lacuna que a §12 item 8 registrava.
    header_media_url: input.headerMediaUrl?.trim() || null,
    // SPEC 064 D-3: gravado no AGENDAMENTO, não recalculado quando o
    // cron efetivamente dispara — ver o comentário acima de `loadWhatsappConfig`.
    channel_id: channelId,
    // SPEC 065 §11 (achado de code review) — migração 076. Sem isto o
    // cron não tem como saber, na hora de entregar, se `channel_id`
    // veio de uma escolha explícita ou do padrão da conta.
    channel_source: channelSource,
    scheduled_at: scheduledAt.toISOString(),
    scheduled_timezone: timeZone,
    window_override: windowOverride,
    status: 'scheduled' as const,
    ...(variant
      ? { variant_label: 'A' as const, ab_split_percent: percent }
      : {}),
  };

  let broadcastId: string;
  let storedScheduledAt: string;

  // Adota o rascunho em vez de inserir, exatamente como o envio
  // imediato (`materializeArm`, mesma expressão): o agendamento É
  // aquele rascunho, com hora marcada. As linhas de
  // `broadcast_audience_staging` ficam onde estão — é delas que o cron
  // vai ler a audiência, e apagá-las agora esvaziaria o disparo.
  //
  // SPEC 070 §6.2 — `adoptBroadcastId` (o rascunho aberto na edição)
  // manda mesmo quando a audiência deixou de ser `staged`; sem ele,
  // vale o `draftId` da audiência triada, como antes.
  const adoptId =
    adoptBroadcastId ??
    (input.audience.type === 'staged' ? input.audience.draftId : undefined);

  if (input.audience.type === 'staged' && !adoptId) {
    throw new BroadcastError(
      'bad_request',
      "Staged audience is missing 'draftId'.",
      400
    );
  }

  if (adoptId) {
    // SPEC 090 P-1: conta explícita (com `service_role` não há RLS).
    let update = db
      .from('broadcasts')
      .update(row)
      .eq('id', adoptId)
      .eq('account_id', accountId)
      .eq('status', 'draft');
    // Q-14: ver `PlanDashboardBroadcastParams.expectedUpdatedAt`.
    if (expectedUpdatedAt !== undefined) {
      update = update.eq('updated_at', expectedUpdatedAt);
    }
    const { data: updated, error } = await update
      .select('id, scheduled_at')
      .single();

    if (error || !updated) {
      throw await adoptionMissError(
        db,
        accountId,
        adoptId,
        expectedUpdatedAt,
        error
      );
    }
    broadcastId = updated.id as string;
    storedScheduledAt = updated.scheduled_at as string;
  } else {
    const { data: inserted, error } = await db
      .from('broadcasts')
      .insert({ ...row, user_id: userId, account_id: accountId })
      .select('id, scheduled_at')
      .single();

    if (error || !inserted) {
      console.error('[broadcast-dispatch] schedule broadcast error:', error);
      throw new BroadcastError('internal', 'Failed to schedule broadcast', 500);
    }
    broadcastId = inserted.id as string;
    storedScheduledAt = inserted.scheduled_at as string;
  }

  if (!variant) return { broadcastId, scheduledAt: storedScheduledAt };

  // A variante B do agendamento carrega o próprio template/variáveis e
  // nada mais: audiência, horário e fuso são do teste, e o cron os lê da
  // variante A — a única linha que ele varre.
  const { data: variantRow, error: variantError } = await db
    .from('broadcasts')
    .insert({
      user_id: userId,
      account_id: accountId,
      name: input.name,
      template_name: variant.templateName,
      template_language: variantLanguage,
      template_variables: variant.variables,
      audience_filter: audienceForVariantB(input.audience),
      header_media_url: variant.headerMediaUrl?.trim() || null,
      // Mesmo número da variante A — é uma campanha só, com dois textos.
      channel_id: channelId,
      channel_source: channelSource,
      scheduled_at: scheduledAt.toISOString(),
      scheduled_timezone: timeZone,
      window_override: windowOverride,
      status: 'scheduled' as const,
      variant_label: 'B' as const,
      parent_broadcast_id: broadcastId,
    })
    .select('id')
    .single();

  if (variantError || !variantRow) {
    // Um agendamento A/B com metade das linhas viraria um disparo
    // simples na hora do envio, sem ninguém avisado. Desfaz a variante A
    // e devolve o erro: melhor não agendar do que agendar outra coisa.
    await db.from('broadcasts').delete().eq('id', broadcastId);
    console.error(
      '[broadcast-dispatch] schedule A/B variant error:',
      variantError
    );
    throw new BroadcastError(
      'internal',
      'Failed to schedule the A/B variant',
      500
    );
  }

  return {
    broadcastId,
    scheduledAt: storedScheduledAt,
    variantBroadcastId: variantRow.id as string,
  };
}

/**
 * Falhar hoje é melhor do que falhar às 9h de sábado sem ninguém olhando.
 *
 * Escopado ao WABA do canal agendado (D-2): sem isso, duas WABAs com um
 * template de mesmo nome fariam `.maybeSingle()` explodir com "multiple
 * rows" no primeiro agendamento depois que a segunda linha existisse.
 */
async function assertTemplateExists(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  templateLanguage: string,
  wabaId: string | null
): Promise<MessageTemplate | null> {
  const data = await findTemplateRowForWaba(db, {
    accountId,
    name: templateName,
    language: templateLanguage,
    wabaId,
  });

  if (!data) {
    throw new BroadcastError(
      'template_not_found',
      'Template not found for this account.',
      400
    );
  }
  // Linha malformada: sem leitura de header (a checagem de mídia do Q-20
  // vê "não é de mídia"); o cron recusa a linha na hora do envio.
  return isMessageTemplate(data) ? (data as MessageTemplate) : null;
}
