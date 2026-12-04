// ============================================================
// Esquema dos fluxos para a API pública e o MCP (SPEC 090 §4.6, M-6
// ajustada na F0: escrito à mão, com paridade no `typecheck` e em teste).
//
// `GET /api/v1/flows/schema` devolve `flowsSchemaDocument()`. É o que
// deixa um assistente montar um grafo VÁLIDO sem adivinhar campo:
//
//   * `NODE_SCHEMAS` tem uma entrada por `FlowNodeType` e
//     `TRIGGER_SCHEMAS` uma por tipo de gatilho (`satisfies Record<…>`):
//     tipo novo sem esquema quebra o typecheck.
//   * Cada esquema traz `examples[0]` (a `config` do nó); `schema.test.ts`
//     monta um grafo mínimo em volta do exemplo, passa por
//     `validateFlowForActivation` e confere que cada `required` faz falta
//     de verdade.
//   * Limites da Meta vêm de `INTERACTIVE_LIMITS` (`whatsapp/meta-api.ts`),
//     as mesmas constantes do validador, nunca números repetidos aqui.
//
// Regras que dependem da conta (a etiqueta de `set_tag` existe, o agente de
// `handoff` é da conta, o canal está ligado) ficam na `description`: só a
// ativação as confere, e o `dry_run` do `activate` as testa.
// ============================================================

import { INTERACTIVE_LIMITS } from '@/lib/whatsapp/meta-api';

import {
  FLOW_STATUSES,
  FLOW_TRIGGER_TYPES,
  type FlowTriggerType,
} from './service';
import { listFlowTemplates } from './templates';
import { DEFAULT_FALLBACK_POLICY, type FlowNodeType } from './types';

export type JsonSchema = Record<string, unknown>;

/** Esquema da `config` de um tipo de nó: JSON Schema + um exemplo válido. */
export interface NodeSchema extends JsonSchema {
  title: string;
  description: string;
  type: 'object';
  required: readonly string[];
  properties: Record<string, JsonSchema>;
  examples: readonly [Record<string, unknown>, ...Record<string, unknown>[]];
}

/** Todo tipo de nó, na ordem do menu do editor. */
export const FLOW_NODE_TYPES = [
  'start',
  'send_message',
  'send_buttons',
  'send_list',
  'send_media',
  'collect_input',
  'condition',
  'set_tag',
  'handoff',
  'end',
] as const satisfies readonly FlowNodeType[];

const NODE_KEY_REF = {
  type: 'string',
  minLength: 1,
  description:
    'node_key of another node of the same flow (not a database id). Must exist when the flow is activated.',
} as const;

const BODY = {
  type: 'string',
  minLength: 1,
  maxLength: INTERACTIVE_LIMITS.bodyMaxLength,
  description:
    'Text sent to the customer. May interpolate {{vars.<var_key>}} captured by collect_input.',
} as const;

const HEADER = {
  type: 'string',
  maxLength: INTERACTIVE_LIMITS.headerTextMaxLength,
} as const;

const FOOTER = {
  type: 'string',
  maxLength: INTERACTIVE_LIMITS.footerMaxLength,
} as const;

const REPLY_ID = {
  type: 'string',
  minLength: 1,
  description:
    'Stable id WhatsApp sends back when this option is tapped. Unique within the node.',
} as const;

export const NODE_SCHEMAS = {
  start: {
    title: 'Start',
    description:
      'Entry marker. Points to the first node that does something. Put its node_key in the flow’s entry_node_id.',
    type: 'object',
    required: ['next_node_key'],
    properties: { next_node_key: NODE_KEY_REF },
    examples: [{ next_node_key: 'welcome' }],
  },
  send_message: {
    title: 'Send message',
    description: 'Sends a plain text message, then advances.',
    type: 'object',
    required: ['text', 'next_node_key'],
    properties: { text: BODY, next_node_key: NODE_KEY_REF },
    examples: [{ text: 'Hi! How can we help?', next_node_key: 'done' }],
  },
  send_buttons: {
    title: 'Send buttons',
    description: `Text with 1 to ${INTERACTIVE_LIMITS.maxButtons} reply buttons; the run waits for a tap and follows the tapped button. Not supported on QR code (unofficial) channels.`,
    type: 'object',
    required: ['text', 'buttons'],
    properties: {
      text: BODY,
      header_text: HEADER,
      footer_text: FOOTER,
      buttons: {
        type: 'array',
        minItems: 1,
        maxItems: INTERACTIVE_LIMITS.maxButtons,
        items: {
          type: 'object',
          required: ['reply_id', 'title', 'next_node_key'],
          properties: {
            reply_id: REPLY_ID,
            title: {
              type: 'string',
              minLength: 1,
              maxLength: INTERACTIVE_LIMITS.buttonTitleMaxLength,
            },
            next_node_key: NODE_KEY_REF,
          },
        },
      },
    },
    examples: [
      {
        text: 'What do you need?',
        buttons: [
          { reply_id: 'sales', title: 'Sales', next_node_key: 'done' },
          { reply_id: 'support', title: 'Support', next_node_key: 'done' },
        ],
      },
    ],
  },
  send_list: {
    title: 'Send list',
    description: `Text with a tap-to-expand list of up to ${INTERACTIVE_LIMITS.maxListRowsTotal} rows in total (across sections); the run waits for a choice and follows the chosen row. Not supported on QR code (unofficial) channels.`,
    type: 'object',
    required: ['text', 'button_label', 'sections'],
    properties: {
      text: BODY,
      button_label: {
        type: 'string',
        minLength: 1,
        maxLength: INTERACTIVE_LIMITS.buttonTitleMaxLength,
        description: 'Label of the button that opens the list.',
      },
      header_text: HEADER,
      footer_text: FOOTER,
      sections: {
        type: 'array',
        minItems: 1,
        maxItems: INTERACTIVE_LIMITS.maxListSections,
        description: `At least 1 and at most ${INTERACTIVE_LIMITS.maxListRowsTotal} rows in total.`,
        items: {
          type: 'object',
          required: ['rows'],
          properties: {
            title: {
              type: 'string',
              maxLength: INTERACTIVE_LIMITS.listRowTitleMaxLength,
            },
            rows: {
              type: 'array',
              minItems: 1,
              maxItems: INTERACTIVE_LIMITS.maxListRowsTotal,
              items: {
                type: 'object',
                required: ['reply_id', 'title', 'next_node_key'],
                properties: {
                  reply_id: REPLY_ID,
                  title: {
                    type: 'string',
                    minLength: 1,
                    maxLength: INTERACTIVE_LIMITS.listRowTitleMaxLength,
                  },
                  description: {
                    type: 'string',
                    maxLength: INTERACTIVE_LIMITS.listRowDescriptionMaxLength,
                  },
                  next_node_key: NODE_KEY_REF,
                },
              },
            },
          },
        },
      },
    },
    examples: [
      {
        text: 'Pick a topic',
        button_label: 'Topics',
        sections: [
          {
            title: 'Help',
            rows: [
              {
                reply_id: 'hours',
                title: 'Opening hours',
                next_node_key: 'done',
              },
              { reply_id: 'price', title: 'Prices', next_node_key: 'done' },
            ],
          },
        ],
      },
    ],
  },
  send_media: {
    title: 'Send media',
    description:
      'Sends an image, video or document, then advances. media_url must be a public HTTPS URL WhatsApp can fetch (files can only be uploaded in the dashboard).',
    type: 'object',
    required: ['media_type', 'media_url', 'next_node_key'],
    properties: {
      media_type: { enum: ['image', 'video', 'document'] },
      media_url: { type: 'string', minLength: 1, format: 'uri' },
      caption: { type: 'string', maxLength: INTERACTIVE_LIMITS.bodyMaxLength },
      filename: {
        type: 'string',
        description: 'Documents only: file name shown in the chat.',
      },
      next_node_key: NODE_KEY_REF,
    },
    examples: [
      {
        media_type: 'image',
        media_url: 'https://example.com/menu.png',
        caption: 'Our menu',
        next_node_key: 'done',
      },
    ],
  },
  collect_input: {
    title: 'Collect input',
    description:
      'Sends prompt_text, waits for the customer’s next free-text reply and stores it in the run variable var_key (usable as {{vars.<var_key>}} and by condition nodes).',
    type: 'object',
    required: ['prompt_text', 'var_key', 'next_node_key'],
    properties: {
      prompt_text: BODY,
      var_key: {
        type: 'string',
        pattern: '^[a-zA-Z_][a-zA-Z0-9_]*$',
      },
      validation: {
        enum: ['any', 'email', 'phone', 'regex'],
        description:
          'Reserved: accepted but not enforced yet (any reply is captured).',
      },
      regex: {
        type: 'string',
        description: 'Used only with validation = regex (reserved).',
      },
      next_node_key: NODE_KEY_REF,
    },
    examples: [
      {
        prompt_text: 'What is your e-mail?',
        var_key: 'email',
        next_node_key: 'done',
      },
    ],
  },
  condition: {
    title: 'Condition',
    description:
      'Branches on a run variable, a contact tag or a contact field, without sending anything. subject_key is the var_key (var), a tag id of the account (tag, GET /api/v1/tags) or one of name, email, phone, company (contact_field).',
    type: 'object',
    required: ['subject', 'subject_key', 'operator', 'true_next', 'false_next'],
    properties: {
      subject: { enum: ['var', 'tag', 'contact_field'] },
      subject_key: { type: 'string', minLength: 1 },
      operator: {
        enum: ['equals', 'contains', 'present', 'absent'],
        description:
          'equals/contains compare with value; present/absent ignore it.',
      },
      value: { type: 'string' },
      true_next: NODE_KEY_REF,
      false_next: NODE_KEY_REF,
    },
    examples: [
      {
        subject: 'var',
        subject_key: 'email',
        operator: 'present',
        true_next: 'done',
        false_next: 'done',
      },
    ],
  },
  set_tag: {
    title: 'Set tag',
    description:
      'Adds or removes a tag on the contact, then advances. tag_id is a tag id of the account (GET /api/v1/tags); it is not checked by dry_run.',
    type: 'object',
    required: ['mode', 'tag_id', 'next_node_key'],
    properties: {
      mode: { enum: ['add', 'remove'] },
      tag_id: { type: 'string', minLength: 1 },
      next_node_key: NODE_KEY_REF,
    },
    examples: [
      {
        mode: 'add',
        tag_id: '00000000-0000-4000-8000-000000000001',
        next_node_key: 'done',
      },
    ],
  },
  handoff: {
    title: 'Handoff',
    description:
      'Terminal: ends the run and hands the conversation to a human. assign_to is an optional member id of the account (GET /api/v1/members).',
    type: 'object',
    required: [],
    properties: {
      note: {
        type: 'string',
        description: 'Internal note kept on the run history.',
      },
      assign_to: { type: 'string' },
    },
    examples: [{ note: 'Customer asked for a human' }],
  },
  end: {
    title: 'End',
    description: 'Terminal: ends the run. No configuration.',
    type: 'object',
    required: [],
    properties: {},
    examples: [{}],
  },
} as const satisfies Record<FlowNodeType, NodeSchema>;

export const TRIGGER_SCHEMAS = {
  keyword: {
    title: 'Keyword',
    description:
      'Starts the flow when an inbound message matches one of the keywords.',
    type: 'object',
    required: ['keywords'],
    properties: {
      keywords: {
        type: 'array',
        minItems: 1,
        items: { type: 'string', minLength: 1 },
      },
      match_type: { enum: ['exact', 'contains'] },
      case_sensitive: { type: 'boolean' },
    },
    examples: [{ keywords: ['menu', 'hi'], match_type: 'contains' }],
  },
  first_inbound_message: {
    title: 'First inbound message',
    description:
      'Starts the flow on the first message a contact ever sends. No configuration.',
    type: 'object',
    required: [],
    properties: {},
    examples: [{}],
  },
  manual: {
    title: 'Manual',
    description:
      'Never starts by itself (started by an agent). No configuration.',
    type: 'object',
    required: [],
    properties: {},
    examples: [{}],
  },
} as const satisfies Record<FlowTriggerType, NodeSchema>;

const NODE = {
  type: 'object',
  required: ['node_key', 'node_type', 'config'],
  properties: {
    node_key: {
      type: 'string',
      minLength: 1,
      description:
        'Stable id of the node, unique in the flow. Edges refer to it.',
    },
    node_type: { enum: [...FLOW_NODE_TYPES] },
    config: {
      type: 'object',
      description: 'Shape depends on node_type: see $defs.nodes.<node_type>.',
    },
    position_x: { type: 'number', description: 'Canvas position (default 0).' },
    position_y: { type: 'number', description: 'Canvas position (default 0).' },
  },
} as const;

const FALLBACK_POLICY = {
  type: 'object',
  description: 'What the run does with a reply that matches no option.',
  properties: {
    on_unknown_reply: { enum: ['reprompt', 'handoff', 'ignore'] },
    max_reprompts: { type: 'integer', minimum: 0 },
    on_timeout_hours: { type: 'integer', minimum: 1 },
    on_exhaust: { enum: ['handoff', 'end'] },
  },
  examples: [DEFAULT_FALLBACK_POLICY],
} as const;

const TRIGGER_TYPE = { enum: [...FLOW_TRIGGER_TYPES] } as const;
const CHANNEL_ID = {
  type: ['string', 'null'],
  description:
    'Restricts the trigger to one WhatsApp number of the account (channel id); null = every number. Replies always go out on the conversation’s channel.',
} as const;

/** Corpo de `POST /api/v1/flows`. */
export const FLOW_CREATE_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Creates a DRAFT flow, empty or cloned from a template (template_slug, see GET /api/v1/flows/templates). name is required without a template. Add nodes with PUT; turn it on with POST …/activate.',
  properties: {
    name: { type: 'string', minLength: 1 },
    description: { type: ['string', 'null'] },
    trigger_type: TRIGGER_TYPE,
    trigger_config: {
      type: 'object',
      description: 'Shape depends on trigger_type: see $defs.triggers.',
    },
    template_slug: {
      enum: listFlowTemplates().map((t) => t.slug),
    },
    channel_id: CHANNEL_ID,
  },
};

/** Corpo de `PUT /api/v1/flows/{id}`. */
export const FLOW_UPDATE_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'Only the keys sent change. nodes, when sent, REPLACES the whole graph. A draft accepts an incomplete graph; an ACTIVE flow is validated like an activation (422 validation_failed). status cannot be set here: use …/activate and …/deactivate.',
  properties: {
    name: { type: 'string', minLength: 1 },
    description: { type: ['string', 'null'] },
    trigger_type: TRIGGER_TYPE,
    trigger_config: { type: 'object' },
    entry_node_id: {
      type: ['string', 'null'],
      description: 'node_key of the entry node (usually the start node).',
    },
    fallback_policy: FALLBACK_POLICY,
    channel_id: CHANNEL_ID,
    nodes: { type: 'array', items: { $ref: '#/$defs/node' } },
  },
};

/** Documento de `GET /api/v1/flows/schema`. */
export function flowsSchemaDocument(): JsonSchema {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'ZAP CRM BR flows',
    description:
      'Request bodies of the /api/v1/flows endpoints, one schema per node type (config) and per trigger type. Edges live inside the node configs (next_node_key, buttons[].next_node_key, true_next…), always as node_key. Use ?dry_run=true to check without saving.',
    $defs: {
      create: FLOW_CREATE_SCHEMA,
      update: FLOW_UPDATE_SCHEMA,
      node: NODE,
      nodes: NODE_SCHEMAS,
      triggers: TRIGGER_SCHEMAS,
      fallback_policy: FALLBACK_POLICY,
    },
    node_types: [...FLOW_NODE_TYPES],
    trigger_types: [...FLOW_TRIGGER_TYPES],
    statuses: [...FLOW_STATUSES],
    activation_rules: [
      'entry_node_id is set and names an existing node.',
      'At least one node; node_key unique.',
      'Every edge (next_node_key, buttons, list rows, true_next/false_next) points to an existing node_key.',
      'Keyword triggers have at least one keyword.',
      `WhatsApp limits: at most ${INTERACTIVE_LIMITS.maxButtons} buttons (title ≤ ${INTERACTIVE_LIMITS.buttonTitleMaxLength}), at most ${INTERACTIVE_LIMITS.maxListRowsTotal} list rows in total (title ≤ ${INTERACTIVE_LIMITS.listRowTitleMaxLength}, description ≤ ${INTERACTIVE_LIMITS.listRowDescriptionMaxLength}), caption ≤ ${INTERACTIVE_LIMITS.bodyMaxLength}.`,
      'The channel_id, if set, belongs to the account and is not disabled.',
      'Unreachable nodes are a warning, not an error.',
    ],
  };
}
