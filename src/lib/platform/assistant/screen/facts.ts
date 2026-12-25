// ============================================================
// Os fatos que cada tela declara ao Assistente (SPEC 093 E-11;
// `docs/spec-093-f5-inventario.md`). As telas passam o que já têm carregado;
// aqui sai só enumeração, contagem e booleano, com os nomes de `catalog.ts`.
// Nome, telefone, mensagem de erro e texto livre não são sequer lidos, a não
// ser para virar código (`top_error`).
//
// `facts.test.ts` passa cada resultado por `parseScreenContext`: fato que o
// servidor descartaria falha lá.
//
// Puro: sem banco, sem rede.
// ============================================================

import type { ChannelStatus } from '@/lib/channels/types';
import { getMetaErrorTranslationKey } from '@/lib/meta-errors';
import type { SendState } from '@/lib/whatsapp/billing-monitor';
import type {
  Automation,
  AutomationLogStatus,
  Broadcast,
  MessageTemplate,
} from '@/types';

import type { ScreenFacts } from './client';

// ---- Canais ------------------------------------------------

/** O começo comum às duas abas: que canal é e o tamanho da lista. */
function channelList(
  channels: readonly { status: string }[]
): Pick<ScreenFacts, 'channel_count' | 'not_connected'> {
  return {
    channel_count: channels.length,
    not_connected: channels.filter((c) => c.status !== 'connected').length,
  };
}

export function cloudListFacts(
  channels: readonly { status: string }[]
): ScreenFacts {
  return {
    channel_type: 'whatsapp_cloud',
    view: 'list',
    ...channelList(channels),
  };
}

/** `current: null` = formulário de número novo. */
export function cloudDetailFacts(input: {
  channels: readonly { status: string }[];
  current: {
    status: string;
    is_default: boolean;
    registered_at: string | null;
    subscribed_apps_at: string | null;
  } | null;
  checkReason: 'token_corrupted' | 'meta_api_error' | null;
  sendState: SendState | undefined;
}): ScreenFacts {
  const { current } = input;
  return {
    channel_type: 'whatsapp_cloud',
    view: current ? 'detail' : 'new',
    ...channelList(input.channels),
    connection_status: current?.status,
    is_default: current?.is_default,
    registered: current ? current.registered_at !== null : null,
    webhook_subscribed: current ? current.subscribed_apps_at !== null : null,
    check_reason: input.checkReason,
    send_state: input.sendState,
  };
}

export function qrFacts(input: {
  configured: boolean;
  instances: readonly { status: ChannelStatus }[];
  limitReason: 'account_limit' | 'deployment_limit' | undefined;
  /** Diálogo aberto: criar, parear ou ver uma instância. */
  dialog: 'new' | 'connect' | 'detail' | null;
  current: { status: ChannelStatus; isDefault: boolean } | null;
}): ScreenFacts {
  return {
    channel_type: 'whatsapp_qr',
    qr_configured: input.configured,
    // Sem a Evolution configurada não há lista: zero enganaria.
    ...(input.configured
      ? { view: input.dialog ?? 'list', ...channelList(input.instances) }
      : {}),
    qr_limit: input.limitReason,
    connection_status: input.current?.status,
    is_default: input.current?.isDefault,
  };
}

// ---- Disparos ----------------------------------------------

/** O código de falha mais comum entre os destinatários carregados. */
export function topErrorCode(
  recipients: readonly { status: string; error_message?: string | null }[]
): string | null {
  const counts = new Map<string, number>();
  for (const r of recipients) {
    if (r.status !== 'failed') continue;
    const code = getMetaErrorTranslationKey(r.error_message) ?? 'other';
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  let top: string | null = null;
  for (const [code, count] of counts) {
    if (top === null || count > (counts.get(top) ?? 0)) top = code;
  }
  return top;
}

export function broadcastFacts(
  broadcast: Pick<
    Broadcast,
    | 'status'
    | 'source'
    | 'total_recipients'
    | 'sent_count'
    | 'delivered_count'
    | 'failed_count'
    | 'scheduled_at'
  >,
  recipients: Parameters<typeof topErrorCode>[0]
): ScreenFacts {
  return {
    status: broadcast.status,
    source: broadcast.source ?? 'dashboard',
    total: broadcast.total_recipients,
    sent: broadcast.sent_count,
    delivered: broadcast.delivered_count,
    failed: broadcast.failed_count,
    has_schedule: Boolean(broadcast.scheduled_at),
    top_error: topErrorCode(recipients),
  };
}

// ---- Automações --------------------------------------------

interface StepLike {
  branches?: { yes: StepLike[]; no: StepLike[] };
}

function countSteps(steps: readonly StepLike[]): number {
  return steps.reduce(
    (n, s) =>
      n +
      1 +
      (s.branches ? countSteps(s.branches.yes) + countSteps(s.branches.no) : 0),
    0
  );
}

export function automationFacts(
  automation: Pick<Automation, 'trigger_type' | 'is_active'> & {
    channel_id?: string | null;
  },
  extra: {
    /** No editor. */
    steps?: readonly StepLike[];
    /** Na tela de registros, do mais novo ao mais velho. */
    logs?: readonly { status: AutomationLogStatus }[];
  }
): ScreenFacts {
  const { steps, logs } = extra;
  return {
    trigger_type: automation.trigger_type,
    active: automation.is_active,
    channel_scope: automation.channel_id ? 'one' : 'all',
    step_count: steps ? countSteps(steps) : null,
    last_run: logs ? (logs[0]?.status ?? 'none') : null,
    failed_recent: logs
      ? logs.filter((l) => l.status !== 'success').length
      : null,
  };
}

// ---- Fluxos ------------------------------------------------

export function flowEditorFacts(flow: {
  trigger_type: string;
  status: string;
  nodes: readonly unknown[];
}): ScreenFacts {
  return {
    trigger_type: flow.trigger_type,
    status: flow.status,
    node_count: flow.nodes.length,
  };
}

/** `runs` do mais novo ao mais velho. */
export function flowRunsFacts(
  runs: readonly { status: string }[]
): ScreenFacts {
  return {
    last_run: runs[0]?.status ?? 'none',
    failed_recent: runs.filter((r) => r.status === 'failed').length,
  };
}

// ---- Templates ---------------------------------------------

type TemplateLike = Pick<
  MessageTemplate,
  'status' | 'category' | 'quality_score'
>;

export function templateFacts(
  templates: readonly Pick<MessageTemplate, 'status'>[],
  dialog: {
    kind: 'create' | 'edit' | 'delete';
    template: TemplateLike | null;
  } | null
): ScreenFacts {
  // Sem situação = só local, como `DRAFT` (`template-status.ts`).
  const count = (status: MessageTemplate['status']): number =>
    templates.filter((t) => (t.status ?? 'DRAFT') === status).length;
  const focus = dialog?.template;
  return {
    total: templates.length,
    approved: count('APPROVED'),
    pending: count('PENDING'),
    rejected: count('REJECTED'),
    paused: count('PAUSED'),
    dialog: dialog?.kind,
    status: focus ? (focus.status ?? 'DRAFT') : null,
    category: focus?.category,
    quality: focus?.quality_score,
  };
}
