// ============================================================
// Contexto de tela do Assistente (SPEC 093 E-11, §5.6).
//
// O navegador declara em que tela a pessoa está e alguns fatos dela. Só
// passa o que está NESTE catálogo: módulo, rota padrão, e fatos que são
// enumeração, inteiro com teto ou booleano. Nome, telefone, mensagem e campo
// livre não têm como entrar: chave de fora, valor de fora da enumeração e
// texto são descartados em silêncio, e o prompt é escrito aqui, com os
// valores conferidos, nunca com o que veio na requisição.
//
// `refs` (uuid do registro aberto) vai só para os diagnósticos, que leem com
// a sessão da pessoa: nunca ao prompt, ao log nem à telemetria. Só o módulo é
// gravado.
//
// As listas são presas aos tipos do domínio (`keysOf`): uma situação nova no
// produto quebra o `typecheck` aqui, em vez de sumir calada.
//
// Puro: sem banco, sem rede. A tela importa os nomes daqui.
// ============================================================

import type {
  StepKey,
  WizardMode,
} from '@/components/broadcasts/broadcast-wizard';
import type { SettingsSection } from '@/components/settings/settings-sections';
import { isUuid } from '@/lib/api/uuid';
import type { ChannelStatus, ChannelType } from '@/lib/channels/types';
import { EMPTY_VARIABLE_ERROR, META_ERROR_CATALOG } from '@/lib/meta-errors';
import type { SendState } from '@/lib/whatsapp/billing-monitor';
import type {
  AutomationLogStatus,
  AutomationTriggerType,
  BroadcastSource,
  BroadcastStatus,
  MessageTemplate,
  MessageTemplateStatus,
} from '@/types';

/** Rotas padrão do painel. Rota com id leva o nome do parâmetro, nunca o id. */
export const SCREEN_ROUTES = [
  '/dashboard',
  '/inbox',
  '/notifications',
  '/contacts',
  '/pipelines',
  '/broadcasts',
  '/broadcasts/new',
  '/broadcasts/new/[draftId]/triage',
  '/broadcasts/[id]',
  '/broadcasts/[id]/edit',
  '/automations',
  '/automations/new',
  '/automations/[id]/edit',
  '/automations/[id]/logs',
  '/flows',
  '/flows/[id]',
  '/flows/[id]/runs',
  '/forms',
  '/forms/[id]',
  '/forms/[id]/respostas',
  '/agents',
  '/activity',
  '/plan',
  '/settings',
] as const;
export type ScreenRoute = (typeof SCREEN_ROUTES)[number];

export const SCREEN_MODULES = [
  'shell',
  'channels',
  'broadcast',
  'automation',
  'flow',
  'templates',
] as const;
export type ScreenModule = (typeof SCREEN_MODULES)[number];

export type ScreenRefKey =
  'channel_id' | 'broadcast_id' | 'automation_id' | 'flow_id' | 'template_id';
export type ScreenRefs = Partial<Record<ScreenRefKey, string>>;

export type ScreenFactValue = string | number | boolean;

/** O que a tela envia no corpo de `POST /api/assistant/messages`. */
export interface ScreenPayload {
  module: ScreenModule;
  route: ScreenRoute;
  facts?: Record<string, ScreenFactValue>;
  refs?: ScreenRefs;
}

/** O mesmo, já conferido. */
export interface ScreenContext {
  module: ScreenModule;
  route: ScreenRoute;
  facts: Record<string, ScreenFactValue>;
  refs: ScreenRefs;
}

/** Tamanho máximo de `screen` (JSON, em bytes). */
export const SCREEN_MAX_BYTES = 2048;

export type FactSpec =
  | { type: 'enum'; values: readonly string[] }
  /** Acima de `max` vale `max` (o bloco escreve "or more"). */
  | { type: 'int'; max: number }
  | { type: 'bool' };

/** As chaves de um tipo de união; falta ou sobra não compila. */
function keysOf<T extends string>(all: Record<T, true>): readonly string[] {
  return Object.keys(all);
}
const oneOf = (values: readonly string[]): FactSpec => ({
  type: 'enum',
  values,
});
const upTo = (max: number): FactSpec => ({ type: 'int', max });
const flag: FactSpec = { type: 'bool' };

const FLOW_TRIGGERS = ['keyword', 'first_inbound_message', 'manual'];
const FLOW_STATUSES = ['draft', 'active', 'archived'];
const FLOW_RUN_STATUSES = [
  'active',
  'completed',
  'handed_off',
  'timed_out',
  'paused_by_agent',
  'failed',
];

export const SCREEN_CATALOG: Readonly<
  Record<
    ScreenModule,
    { ref: ScreenRefKey | null; facts: Readonly<Record<string, FactSpec>> }
  >
> = Object.freeze({
  shell: {
    ref: null,
    facts: {
      settings_section: oneOf(
        keysOf<SettingsSection>({
          overview: true,
          profile: true,
          security: true,
          appearance: true,
          whatsapp: true,
          'whatsapp-qrcode': true,
          templates: true,
          'quick-replies': true,
          fields: true,
          deals: true,
          members: true,
          'contact-portal': true,
          forms: true,
          api: true,
          'webhook-log': true,
          danger: true,
        })
      ),
    },
  },
  channels: {
    ref: 'channel_id',
    facts: {
      channel_type: oneOf(
        keysOf<ChannelType>({ whatsapp_cloud: true, whatsapp_qr: true })
      ),
      view: oneOf(['list', 'detail', 'new', 'connect']),
      channel_count: upTo(50),
      not_connected: upTo(50),
      connection_status: oneOf(
        keysOf<ChannelStatus>({
          disconnected: true,
          connecting: true,
          connected: true,
          error: true,
          disabled: true,
        })
      ),
      is_default: flag,
      registered: flag,
      webhook_subscribed: flag,
      // `reason` de `GET /api/whatsapp/config`.
      check_reason: oneOf([
        'no_config',
        'disabled',
        'db_error',
        'token_corrupted',
        'meta_api_error',
      ]),
      send_state: oneOf(
        keysOf<SendState>({
          ok: true,
          limited: true,
          blocked: true,
          payment_blocked: true,
          auth_error: true,
          no_credentials: true,
          unknown: true,
        })
      ),
      qr_configured: flag,
      qr_limit: oneOf(['account_limit', 'deployment_limit']),
    },
  },
  broadcast: {
    ref: 'broadcast_id',
    facts: {
      status: oneOf(
        keysOf<BroadcastStatus>({
          draft: true,
          scheduled: true,
          sending: true,
          sent: true,
          failed: true,
          streaming: true,
          awaiting_check: true,
        })
      ),
      source: oneOf(
        keysOf<BroadcastSource>({ dashboard: true, api: true, webhook: true })
      ),
      total: upTo(1_000_000),
      sent: upTo(1_000_000),
      delivered: upTo(1_000_000),
      failed: upTo(1_000_000),
      has_schedule: flag,
      top_error: oneOf([
        ...META_ERROR_CATALOG.map((e) => e.code),
        EMPTY_VARIABLE_ERROR.code,
        'other',
      ]),
      mode: oneOf(keysOf<WizardMode>({ create: true, edit: true })),
      step: oneOf(
        keysOf<StepKey | 'triage'>({
          sendFrom: true,
          template: true,
          audience: true,
          personalize: true,
          send: true,
          triage: true,
        })
      ),
      blocked_qr_only: flag,
      template_missing: flag,
      not_editable: oneOf([
        'not_found',
        'webhook_funnel',
        'ab_variant',
        'not_a_draft',
      ]),
    },
  },
  automation: {
    ref: 'automation_id',
    facts: {
      trigger_type: oneOf(
        keysOf<AutomationTriggerType>({
          new_message_received: true,
          first_inbound_message: true,
          keyword_match: true,
          new_contact_created: true,
          conversation_assigned: true,
          tag_added: true,
          time_based: true,
          interactive_reply: true,
          session_window_expiring: true,
        })
      ),
      active: flag,
      channel_scope: oneOf(['all', 'one']),
      step_count: upTo(100),
      last_run: oneOf(
        keysOf<AutomationLogStatus | 'none'>({
          success: true,
          partial: true,
          failed: true,
          none: true,
        })
      ),
      failed_recent: upTo(100),
    },
  },
  flow: {
    ref: 'flow_id',
    facts: {
      trigger_type: oneOf(FLOW_TRIGGERS),
      status: oneOf(FLOW_STATUSES),
      node_count: upTo(200),
      last_run: oneOf([...FLOW_RUN_STATUSES, 'none']),
      failed_recent: upTo(50),
    },
  },
  templates: {
    ref: 'template_id',
    facts: {
      total: upTo(500),
      approved: upTo(500),
      pending: upTo(500),
      rejected: upTo(500),
      paused: upTo(500),
      dialog: oneOf(['create', 'edit', 'delete']),
      status: oneOf(
        keysOf<MessageTemplateStatus>({
          DRAFT: true,
          PENDING: true,
          APPROVED: true,
          REJECTED: true,
          PAUSED: true,
          DISABLED: true,
          IN_APPEAL: true,
          PENDING_DELETION: true,
        })
      ),
      category: oneOf(
        keysOf<MessageTemplate['category']>({
          Marketing: true,
          Utility: true,
          Authentication: true,
        })
      ),
      quality: oneOf(
        keysOf<NonNullable<MessageTemplate['quality_score']>>({
          GREEN: true,
          YELLOW: true,
          RED: true,
        })
      ),
    },
  },
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(o, key) ? o[key] : undefined;

/** Infinito quando nem dá para medir (aninhamento absurdo). */
function jsonBytes(v: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(v)).length;
  } catch {
    return Infinity;
  }
}

function readFact(spec: FactSpec, raw: unknown): ScreenFactValue | undefined {
  switch (spec.type) {
    case 'enum':
      return typeof raw === 'string' && spec.values.includes(raw)
        ? raw
        : undefined;
    case 'int':
      return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0
        ? Math.min(raw, spec.max)
        : undefined;
    case 'bool':
      return typeof raw === 'boolean' ? raw : undefined;
  }
}

/**
 * `screen` do corpo, conferido campo a campo. `null` quando não há tela
 * aproveitável (tipo errado, grande demais, módulo ou rota de fora). Fato ou
 * referência inválidos somem sozinhos; o resto vale. Nunca lança.
 */
export function parseScreenContext(raw: unknown): ScreenContext | null {
  if (!isObject(raw)) return null;
  if (jsonBytes(raw) > SCREEN_MAX_BYTES) return null;
  const moduleRaw = own(raw, 'module');
  const routeRaw = own(raw, 'route');
  const name = SCREEN_MODULES.find((m) => m === moduleRaw);
  const route = SCREEN_ROUTES.find((r) => r === routeRaw);
  if (!name || !route) return null;

  const spec = SCREEN_CATALOG[name];
  const facts: ScreenContext['facts'] = {};
  const rawFacts = own(raw, 'facts');
  if (isObject(rawFacts)) {
    // Percorre o CATÁLOGO, não o que veio: chave de fora nem é olhada.
    for (const [key, fact] of Object.entries(spec.facts)) {
      const value = readFact(fact, own(rawFacts, key));
      if (value !== undefined) facts[key] = value;
    }
  }
  const refs: ScreenRefs = {};
  const rawRefs = own(raw, 'refs');
  if (spec.ref && isObject(rawRefs)) {
    const id = own(rawRefs, spec.ref);
    if (isUuid(id)) refs[spec.ref] = id.toLowerCase();
  }
  return { module: name, route, facts, refs };
}

function factText(spec: FactSpec, value: ScreenFactValue): string {
  if (spec.type === 'bool') return value ? 'yes' : 'no';
  if (spec.type === 'int' && value === spec.max) return `${value} or more`;
  return String(value);
}

/**
 * A linha da tela no prompt. Só palavras do catálogo e números: nada do que
 * a requisição trouxe é copiado. A referência não aparece, só o aviso de que
 * o diagnóstico a conhece.
 */
export function screenBlock(
  screen: ScreenContext,
  opts: { itemTool?: string | null } = {}
): string {
  const spec = SCREEN_CATALOG[screen.module];
  const facts = Object.entries(spec.facts)
    .filter(([key]) => screen.facts[key] !== undefined)
    .map(([key, fact]) => `${key} ${factText(fact, screen.facts[key])}`);
  const lines = [
    `Screen the user is on now: ${[`module ${screen.module}`, `page ${screen.route}`, ...facts].join('; ')}.`,
    'Use it to understand "here", "this" or "it" and to skip steps already done. Ignore it when the question is about something else, and say the page name as the guide does, never the address or the names above.',
  ];
  if (opts.itemTool && Object.keys(screen.refs).length > 0) {
    lines.push(
      `The user has one item open on this screen: ${opts.itemTool} returns it as "on_screen" (null = it was not found or is not saved yet).`
    );
  }
  return lines.join('\n');
}
