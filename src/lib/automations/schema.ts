// ============================================================
// Esquema das automações para a API pública e o MCP (SPEC 090 §4.6, M-6
// ajustada na F0: escrito à mão, com paridade no `typecheck` e em teste).
//
// `GET /api/v1/automations/schema` devolve `automationsSchemaDocument()`.
// É o que deixa um assistente montar gatilho e passos VÁLIDOS sem
// adivinhar campo:
//
//   * `TRIGGER_SCHEMAS` tem uma entrada por `AutomationTriggerType` e
//     `STEP_SCHEMAS` uma por `AutomationStepType` (`satisfies Record<…>`):
//     tipo novo sem esquema quebra o typecheck.
//   * Cada esquema traz `examples[0]`; `schema.test.ts` passa o exemplo
//     pelo validador real (`validateTriggerForActivation`,
//     `validateStepsForActivation`) e confere que cada `required` faz
//     falta de verdade.
//   * Limites da Meta vêm de `INTERACTIVE_LIMITS` e das constantes de
//     `window-trigger.ts`, nunca de números repetidos aqui.
//   * A rota v1 lê as listas de tipos daqui (`TRIGGER_TYPES`,
//     `STEP_TYPES`): o que o esquema anuncia é o que a rota aceita.
//
// Regras que dependem da conta (a etiqueta, o funil, o agente e o canal
// existem NA conta; a capacidade do canal) ficam na `description`: a rota
// v1 confere as referências (400 `invalid_reference`) e a capacidade só é
// conferida na ativação (`…/activate`, também em `dry_run`).
// ============================================================

import type { AutomationStepType, AutomationTriggerType } from '@/types';
import { INTERACTIVE_LIMITS } from '@/lib/whatsapp/meta-api';

import { AUTOMATION_TEMPLATES, type TemplateSlug } from './templates';
import { MAX_MARGIN_MINUTES, MIN_MARGIN_MINUTES } from './window-trigger';

export type JsonSchema = Record<string, unknown>;

/** Esquema de um `trigger_config` ou `step_config`: JSON Schema + exemplo. */
export interface ConfigSchema extends JsonSchema {
  title: string;
  description: string;
  type: 'object';
  required: readonly string[];
  properties: Record<string, JsonSchema>;
  examples: readonly [Record<string, unknown>, ...Record<string, unknown>[]];
}

// ------------------------------------------------------------
// Limites da API pública (forma do corpo; o resto é do validador)
// ------------------------------------------------------------

export const AUTOMATION_NAME_MAX = 200;
export const AUTOMATION_DESCRIPTION_MAX = 2000;
/** Passos no total (todas as ramificações somadas). */
export const AUTOMATION_MAX_STEPS = 100;
/** Condições aninhadas dentro de condições. */
export const AUTOMATION_MAX_DEPTH = 10;

const UUID = {
  type: 'string',
  format: 'uuid',
} as const;

// ------------------------------------------------------------
// Gatilhos
// ------------------------------------------------------------

const NO_CONFIG = (title: string, description: string): ConfigSchema => ({
  title,
  description,
  type: 'object',
  required: [],
  properties: {},
  examples: [{}],
});

export const TRIGGER_SCHEMAS = {
  new_message_received: NO_CONFIG(
    'New message received',
    'Fires on every inbound message. trigger_config is empty.'
  ),
  first_inbound_message: NO_CONFIG(
    'First message from a contact',
    'Fires on the first inbound message of a contact. trigger_config is empty.'
  ),
  keyword_match: {
    title: 'Keyword match',
    description:
      'Fires when an inbound message matches one of the keywords. match_type defaults to "contains".',
    type: 'object',
    required: ['keywords'],
    properties: {
      keywords: {
        type: 'array',
        minItems: 1,
        items: { type: 'string', minLength: 1 },
      },
      match_type: { enum: ['exact', 'contains'], default: 'contains' },
      case_sensitive: { type: 'boolean', default: false },
    },
    examples: [{ keywords: ['price', 'quote'], match_type: 'contains' }],
  },
  new_contact_created: NO_CONFIG(
    'New contact',
    'Fires when a contact is created. trigger_config is empty.'
  ),
  conversation_assigned: NO_CONFIG(
    'Conversation assigned',
    'Fires when a conversation is assigned to an agent. trigger_config is empty.'
  ),
  tag_added: {
    title: 'Tag added',
    description:
      'Fires when the tag is added to a contact. tag_id is a tag of the account (GET /api/v1/tags).',
    type: 'object',
    required: ['tag_id'],
    properties: { tag_id: UUID },
    examples: [{ tag_id: '00000000-0000-4000-8000-000000000001' }],
  },
  time_based: {
    title: 'Time-based (schedule)',
    description:
      'Runs on a schedule, once per contact that has audience_tag_id. schedule is a 5-field cron (minute hour day-of-month month day-of-week), at least 15 minutes apart, evaluated in timezone; occurrences outside the send window (weekdays 09:00-20:00) are skipped, and a schedule with none inside it is rejected. audience_tag_id is a tag of the account.',
    type: 'object',
    required: ['schedule', 'audience_tag_id'],
    properties: {
      schedule: { type: 'string', examples: ['0 10 * * 1-5'] },
      timezone: {
        type: 'string',
        description: 'IANA timezone, e.g. America/Sao_Paulo.',
      },
      audience_tag_id: UUID,
    },
    examples: [
      {
        schedule: '0 10 * * 1-5',
        timezone: 'America/Sao_Paulo',
        audience_tag_id: '00000000-0000-4000-8000-000000000001',
      },
    ],
  },
  interactive_reply: {
    title: 'Button or list reply',
    description:
      'Fires when the contact taps a reply button or list row whose id is in reply_ids (exact match). Use it to chain menus across automations.',
    type: 'object',
    required: ['reply_ids'],
    properties: {
      reply_ids: {
        type: 'array',
        minItems: 1,
        items: { type: 'string', minLength: 1 },
      },
    },
    examples: [{ reply_ids: ['menu_sales'] }],
  },
  session_window_expiring: {
    title: '24h window closing',
    description: `Fires margin_minutes before the 24h WhatsApp Cloud session window of a stalled conversation closes. Only Cloud channels have the window: on an account with only QR code channels it never fires (warning on activation).`,
    type: 'object',
    required: [],
    properties: {
      margin_minutes: {
        type: 'integer',
        minimum: MIN_MARGIN_MINUTES,
        maximum: MAX_MARGIN_MINUTES,
        default: 240,
      },
      ignore_business_hours: { type: 'boolean', default: true },
    },
    examples: [{ margin_minutes: 240 }],
  },
} as const satisfies Record<AutomationTriggerType, ConfigSchema>;

export const TRIGGER_TYPES = Object.keys(
  TRIGGER_SCHEMAS
) as AutomationTriggerType[];

// ------------------------------------------------------------
// Passos
// ------------------------------------------------------------

const WINDOW_GUARD_PROPERTIES = {
  on_window_closed: {
    enum: ['skip', 'fail', 'fallback_template', 'fallback_channel'],
    description:
      'What to do when the 24h session window is closed at send time. "fallback_template" needs fallback_template.template_name; "fallback_channel" (send_message only) needs fallback_channel_id, a channel of the account (normally a QR code instance). Absent = "fail".',
  },
  fallback_template: {
    type: 'object',
    required: ['template_name'],
    properties: {
      template_name: { type: 'string', minLength: 1 },
      language: { type: 'string' },
      variables: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
    },
  },
  fallback_channel_id: UUID,
} as const;

const INTERACTIVE_COMMON = {
  body: {
    type: 'string',
    minLength: 1,
    maxLength: INTERACTIVE_LIMITS.bodyMaxLength,
  },
  header: { type: 'string', maxLength: INTERACTIVE_LIMITS.headerTextMaxLength },
  footer: { type: 'string', maxLength: INTERACTIVE_LIMITS.footerMaxLength },
} as const;

const CAPABILITY_NOTE =
  'Needs a channel that supports it (WhatsApp Cloud; not a QR code instance): blocked on activation when no channel of the scope supports it, a warning when only some do.';

export const STEP_SCHEMAS = {
  send_message: {
    title: 'Send text message',
    description:
      'Sends a text message in the conversation. text supports {{ contact.name }}, {{ message.text }} and {{ vars.* }}.',
    type: 'object',
    required: ['text'],
    properties: {
      text: { type: 'string', minLength: 1 },
      ...WINDOW_GUARD_PROPERTIES,
    },
    examples: [{ text: 'Hi! How can we help?', on_window_closed: 'skip' }],
  },
  send_buttons: {
    title: 'Send reply buttons',
    description: `Sends up to ${INTERACTIVE_LIMITS.maxButtons} reply buttons. The tapped button id can fire an interactive_reply trigger. ${CAPABILITY_NOTE}`,
    type: 'object',
    required: ['kind', 'body', 'buttons'],
    properties: {
      kind: { const: 'buttons' },
      ...INTERACTIVE_COMMON,
      buttons: {
        type: 'array',
        minItems: 1,
        maxItems: INTERACTIVE_LIMITS.maxButtons,
        items: {
          type: 'object',
          required: ['id', 'title'],
          properties: {
            id: { type: 'string', minLength: 1 },
            title: {
              type: 'string',
              minLength: 1,
              maxLength: INTERACTIVE_LIMITS.buttonTitleMaxLength,
            },
          },
        },
        description: 'Button ids must be unique.',
      },
      on_window_closed: {
        enum: ['skip', 'fail', 'fallback_template'],
      },
      fallback_template: WINDOW_GUARD_PROPERTIES.fallback_template,
    },
    examples: [
      {
        kind: 'buttons',
        body: 'What do you need?',
        buttons: [
          { id: 'menu_sales', title: 'Sales' },
          { id: 'menu_support', title: 'Support' },
        ],
      },
    ],
  },
  send_list: {
    title: 'Send list',
    description: `Sends a list (up to ${INTERACTIVE_LIMITS.maxListSections} sections, ${INTERACTIVE_LIMITS.maxListRowsTotal} rows in total). The chosen row id can fire an interactive_reply trigger. ${CAPABILITY_NOTE}`,
    type: 'object',
    required: ['kind', 'body', 'button_label', 'sections'],
    properties: {
      kind: { const: 'list' },
      ...INTERACTIVE_COMMON,
      button_label: {
        type: 'string',
        minLength: 1,
        maxLength: INTERACTIVE_LIMITS.buttonTitleMaxLength,
      },
      sections: {
        type: 'array',
        minItems: 1,
        maxItems: INTERACTIVE_LIMITS.maxListSections,
        items: {
          type: 'object',
          required: ['rows'],
          properties: {
            title: { type: 'string' },
            rows: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'title'],
                properties: {
                  id: { type: 'string', minLength: 1 },
                  title: {
                    type: 'string',
                    minLength: 1,
                    maxLength: INTERACTIVE_LIMITS.listRowTitleMaxLength,
                  },
                  description: {
                    type: 'string',
                    maxLength: INTERACTIVE_LIMITS.listRowDescriptionMaxLength,
                  },
                },
              },
            },
          },
        },
        description: `Row ids must be unique across sections; at most ${INTERACTIVE_LIMITS.maxListRowsTotal} rows in total.`,
      },
      on_window_closed: {
        enum: ['skip', 'fail', 'fallback_template'],
      },
      fallback_template: WINDOW_GUARD_PROPERTIES.fallback_template,
    },
    examples: [
      {
        kind: 'list',
        body: 'Pick a department',
        button_label: 'Options',
        sections: [
          {
            title: 'Departments',
            rows: [
              { id: 'dep_sales', title: 'Sales' },
              { id: 'dep_billing', title: 'Billing' },
            ],
          },
        ],
      },
    ],
  },
  send_template: {
    title: 'Send approved template',
    description: `Sends an approved Meta template (works outside the 24h window). template_name is a template of the account (GET /api/v1/templates); variables fill {{1}}, {{2}}… ${CAPABILITY_NOTE}`,
    type: 'object',
    required: ['template_name'],
    properties: {
      template_name: { type: 'string', minLength: 1 },
      language: { type: 'string', examples: ['pt_BR'] },
      variables: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
    },
    examples: [{ template_name: 'follow_up', language: 'pt_BR' }],
  },
  add_tag: {
    title: 'Add tag',
    description: 'Adds a tag of the account (GET /api/v1/tags) to the contact.',
    type: 'object',
    required: ['tag_id'],
    properties: { tag_id: UUID },
    examples: [{ tag_id: '00000000-0000-4000-8000-000000000001' }],
  },
  remove_tag: {
    title: 'Remove tag',
    description:
      'Removes a tag of the account (GET /api/v1/tags) from the contact.',
    type: 'object',
    required: ['tag_id'],
    properties: { tag_id: UUID },
    examples: [{ tag_id: '00000000-0000-4000-8000-000000000001' }],
  },
  assign_conversation: {
    title: 'Assign conversation',
    description:
      'Assigns the conversation. "specific" needs agent_id, an assignable member of the account (GET /api/v1/members); "round_robin" picks an eligible member.',
    type: 'object',
    required: [],
    properties: {
      mode: { enum: ['specific', 'round_robin'] },
      agent_id: UUID,
    },
    examples: [{ mode: 'round_robin' }],
  },
  update_contact_field: {
    title: 'Update contact field',
    description:
      'Writes a contact field: "name", "email", "company", or "custom:<custom_field_id>" with a custom field of the account (GET /api/v1/custom-fields). value supports {{ vars.* }} and {{ message.text }}.',
    type: 'object',
    required: ['field', 'value'],
    properties: {
      field: {
        type: 'string',
        pattern:
          '^(name|email|company|custom:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$',
      },
      value: { type: 'string', minLength: 1 },
    },
    examples: [{ field: 'company', value: '{{ message.text }}' }],
  },
  create_deal: {
    title: 'Create deal',
    description:
      'Creates a deal for the contact. pipeline_id and stage_id are a pipeline of the account and one of ITS stages (GET /api/v1/pipelines). title supports {{ contact.name }}.',
    type: 'object',
    required: ['pipeline_id', 'stage_id', 'title'],
    properties: {
      pipeline_id: UUID,
      stage_id: UUID,
      title: { type: 'string', minLength: 1 },
      value: { type: 'number', minimum: 0 },
    },
    examples: [
      {
        pipeline_id: '00000000-0000-4000-8000-000000000002',
        stage_id: '00000000-0000-4000-8000-000000000003',
        title: 'Lead {{ contact.name }}',
      },
    ],
  },
  wait: {
    title: 'Wait',
    description: 'Pauses the run before the next step.',
    type: 'object',
    required: ['amount', 'unit'],
    properties: {
      amount: { type: 'number', exclusiveMinimum: 0 },
      unit: { enum: ['minutes', 'hours', 'days'] },
    },
    examples: [{ amount: 2, unit: 'hours' }],
  },
  condition: {
    title: 'Condition (branch)',
    description:
      'Branches the run. The step carries `branches: { yes: [...], no: [...] }` next to step_config. subject/operand/value: "tag_presence" (operand = tag id of the account), "contact_field" (operand = name|email|company, value = expected value), "message_content" (operand = "contains", value = substring), "time_of_day" (operand = "HH:mm-HH:mm"), "session_window" (operand = open|closed|closing_soon, value = minutes for closing_soon).',
    type: 'object',
    required: ['subject', 'operand'],
    properties: {
      subject: {
        enum: [
          'contact_field',
          'tag_presence',
          'message_content',
          'time_of_day',
          'session_window',
        ],
      },
      operand: { type: 'string', minLength: 1 },
      value: { type: 'string' },
    },
    examples: [{ subject: 'time_of_day', operand: '09:00-18:00' }],
  },
  send_webhook: {
    title: 'Send webhook',
    description:
      'POSTs to an http(s) URL. body_template supports the same {{ }} variables.',
    type: 'object',
    required: ['url'],
    properties: {
      url: { type: 'string', format: 'uri' },
      headers: {
        type: 'object',
        additionalProperties: { type: 'string' },
      },
      body_template: { type: 'string' },
    },
    examples: [{ url: 'https://example.com/hook' }],
  },
  close_conversation: NO_CONFIG(
    'Close conversation',
    'Closes the conversation. step_config is empty.'
  ),
} as const satisfies Record<AutomationStepType, ConfigSchema>;

export const STEP_TYPES = Object.keys(STEP_SCHEMAS) as AutomationStepType[];

export const TEMPLATE_SLUGS = Object.keys(
  AUTOMATION_TEMPLATES
) as TemplateSlug[];

// ------------------------------------------------------------
// Corpos
// ------------------------------------------------------------

const STEP_NODE: JsonSchema = {
  type: 'object',
  required: ['step_type'],
  additionalProperties: false,
  properties: {
    step_type: { enum: STEP_TYPES },
    step_config: {
      type: 'object',
      description: 'Shape by step_type: $defs.steps.<step_type>.',
    },
    branches: {
      type: 'object',
      additionalProperties: false,
      description: 'Only on "condition".',
      properties: {
        yes: { type: 'array', items: { $ref: '#/$defs/step' } },
        no: { type: 'array', items: { $ref: '#/$defs/step' } },
      },
    },
  },
};

const STEPS_PROPERTY: JsonSchema = {
  type: 'array',
  items: { $ref: '#/$defs/step' },
  description: `Ordered steps (tree: a condition carries its branches). At most ${AUTOMATION_MAX_STEPS} steps in total and ${AUTOMATION_MAX_DEPTH} nested conditions. Step ids are not accepted: the steps are replaced as a whole.`,
};

const COMMON_PROPERTIES: Record<string, JsonSchema> = {
  name: { type: 'string', minLength: 1, maxLength: AUTOMATION_NAME_MAX },
  description: {
    type: ['string', 'null'],
    maxLength: AUTOMATION_DESCRIPTION_MAX,
  },
  trigger_type: { enum: TRIGGER_TYPES },
  trigger_config: {
    type: 'object',
    description: 'Shape by trigger_type: $defs.triggers.<trigger_type>.',
  },
  channel_id: {
    type: ['string', 'null'],
    format: 'uuid',
    description:
      'Scope the automation to one channel of the account; null = all channels.',
  },
  steps: STEPS_PROPERTY,
};

export const AUTOMATION_CREATE_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  description:
    'Created INACTIVE (is_active is rejected): validate with POST …/{id}/activate?dry_run=true, go live with POST …/{id}/activate. name and trigger_type are required unless template is given.',
  properties: {
    ...COMMON_PROPERTIES,
    template: {
      enum: TEMPLATE_SLUGS,
      description:
        'Starting template; fills name, description, trigger and steps that were not sent (steps only when steps is absent or empty).',
    },
  },
};

export const AUTOMATION_UPDATE_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  minProperties: 1,
  description:
    'Only the keys sent change; steps, when sent, replace all the steps. is_active is rejected: use …/activate and …/deactivate. An ACTIVE automation is validated with the merged result (422 validation_failed).',
  properties: COMMON_PROPERTIES,
};

/** O documento inteiro de `GET /api/v1/automations/schema`. */
export function automationsSchemaDocument(): JsonSchema {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'ZAP CRM BR automations',
    description:
      'Bodies of POST /api/v1/automations and PATCH /api/v1/automations/{id}, one schema per trigger_config and per step_config, and the activation rules. Account-dependent ids (tags, pipelines and stages, members, channels, custom fields) are checked on write (400 invalid_reference); the activation rules run on …/activate (422 validation_failed with details.issues; issues with severity "warning" do not block).',
    $defs: {
      create: AUTOMATION_CREATE_SCHEMA,
      update: AUTOMATION_UPDATE_SCHEMA,
      step: STEP_NODE,
      triggers: TRIGGER_SCHEMAS,
      steps: STEP_SCHEMAS,
    },
    templates: TEMPLATE_SLUGS,
    activation_rules: [
      'At least one step.',
      'Each trigger and step config satisfies its schema ($defs.triggers, $defs.steps).',
      'A channel scope must be a channel of the account that is not disabled.',
      'Steps needing a capability the channel scope lacks (templates, buttons, lists) are blocked.',
    ],
  };
}
