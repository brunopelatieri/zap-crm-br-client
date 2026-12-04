// ============================================================
// Esquema dos formulários para a API pública e o MCP (SPEC 090 §4.6, M-6
// ajustada na F0: escrito à mão, com paridade no `typecheck` e em teste).
//
// `GET /api/v1/forms/schema` devolve `formsSchemaDocument()`. É o que
// deixa um assistente montar blocos VÁLIDOS sem adivinhar campo:
//
//   * `FIELD_SCHEMAS` tem uma entrada por `FieldType` (`satisfies
//     Record<FieldType, …>`): tipo novo sem esquema quebra o typecheck.
//   * Cada esquema traz `examples[0]`; `schema.test.ts` passa o exemplo
//     pelo validador real (`parseFieldInput` + `validateFormForPublish`) e
//     confere que cada `required` faz falta de verdade.
//   * Limites vêm das constantes do validador e do parser, nunca de
//     números repetidos aqui.
//
// Regras que dependem da conta (o campo personalizado existe, a etiqueta é
// da conta, o funil e a etapa existem) ficam na `description`: o banco e a
// aplicação de faixa conferem na hora; o `dry_run` não as testa.
// ============================================================

import { SUPPORTED_LOCALES } from '@/lib/i18n/locales';

import {
  FORM_NAME_MAX,
  MAX_BANDS,
  MAX_FIELDS,
  MAX_OPTIONS,
} from './account-input';
import { FORM_LINK_MAX_TTL_DAYS } from './link-token';
import { FORM_TEMPLATE_IDS } from './templates';
import { FIELD_TYPES, type FieldType } from './types';
import { FORM_UPLOAD_ALLOWED_MIMES } from './uploads';
import {
  EMBED_ORIGINS_MAX,
  MAPPING_TARGETS_BY_TYPE,
  MAX_FILES_MAX,
  RATING_SCALE_MAX,
  RATING_SCALE_MIN,
} from './validate';

export type JsonSchema = Record<string, unknown>;

/** Esquema de um tipo de bloco: JSON Schema + um exemplo válido. */
export interface FieldSchema extends JsonSchema {
  title: string;
  description: string;
  type: 'object';
  required: readonly string[];
  properties: Record<string, JsonSchema>;
  examples: readonly [Record<string, unknown>, ...Record<string, unknown>[]];
}

const KEY = {
  type: 'string',
  pattern: '^[a-z0-9_]{1,40}$',
  description:
    'Stable block key, unique in the form. Answers, show_if and jump_to refer to it.',
} as const;

const OPTION_ID = {
  type: 'string',
  pattern: '^[A-Za-z0-9_-]{1,60}$',
} as const;

const MAPPING_TARGET_DESCRIPTION =
  "Where the answer is copied on the contact. 'custom:<custom_field_id>' uses a custom field id of the account (GET /api/v1/custom-fields); 'tag' adds the tags of tag_by_option (option_id → tag_id of the account). Ids are checked when the response is applied, not by dry_run.";

function mappingSchema(type: FieldType): JsonSchema | null {
  const targets = MAPPING_TARGETS_BY_TYPE[type];
  if (targets.length === 0) return null;
  const enumTargets = targets.filter((t) => t !== 'custom');
  const anyOf: JsonSchema[] = [];
  if (enumTargets.length) anyOf.push({ enum: enumTargets });
  if (targets.includes('custom')) {
    anyOf.push({ type: 'string', pattern: '^custom:[0-9a-fA-F-]{36}$' });
  }
  return {
    type: ['object', 'null'],
    description: MAPPING_TARGET_DESCRIPTION,
    required: ['target'],
    properties: {
      target: { anyOf },
      overwrite: {
        type: 'boolean',
        description: 'false (default) fills the contact field only when empty.',
      },
      ...(targets.includes('tag')
        ? {
            tag_by_option: {
              type: 'object',
              additionalProperties: { type: 'string', format: 'uuid' },
            },
          }
        : {}),
    },
  };
}

/** Propriedades que todo bloco aceita. */
function baseProperties(type: FieldType): Record<string, JsonSchema> {
  const mapping = mappingSchema(type);
  return {
    id: {
      type: 'string',
      format: 'uuid',
      description:
        'Only when editing: id of an existing block of THIS form (keeps it). Omit to create.',
    },
    key: KEY,
    type: { const: type },
    label: { type: 'string', maxLength: 500 },
    description: { type: ['string', 'null'], maxLength: 1000 },
    required: { type: 'boolean', default: false },
    show_if: {
      type: ['object', 'null'],
      description:
        'Show the block only when an EARLIER block matches. One condition, no graph.',
      required: ['field_key', 'op'],
      properties: {
        field_key: KEY,
        op: { enum: ['eq', 'neq', 'contains', 'answered'] },
        value: { type: ['string', 'number', 'boolean', 'null'] },
      },
    },
    media: {
      type: ['object', 'null'],
      description:
        "{ kind: 'video', url } with a YouTube/Vimeo URL. Images are uploaded in the dashboard only.",
    },
    ...(mapping ? { mapping } : {}),
  };
}

const OPTIONS = (min: number): JsonSchema => ({
  type: 'array',
  minItems: min,
  maxItems: MAX_OPTIONS,
  items: {
    type: 'object',
    required: ['id', 'label'],
    properties: {
      id: OPTION_ID,
      label: { type: 'string', minLength: 1, maxLength: 200 },
      points: { type: 'integer', description: 'Score points (optional).' },
      jump_to: {
        type: ['string', 'null'],
        description:
          'Key of a LATER block to jump to when chosen (not allowed in multi_select).',
      },
    },
  },
});

const POINTS_RANGES: JsonSchema = {
  type: 'array',
  maxItems: 20,
  items: {
    type: 'object',
    required: ['min', 'max', 'points'],
    properties: {
      min: { type: ['number', 'null'] },
      max: { type: ['number', 'null'] },
      points: { type: 'integer' },
    },
  },
};

function field(
  type: FieldType,
  description: string,
  extra: {
    required?: readonly string[];
    properties?: Record<string, JsonSchema>;
    example: Record<string, unknown>;
  }
): FieldSchema {
  return {
    title: type,
    description,
    type: 'object',
    required: ['key', 'type', 'label', ...(extra.required ?? [])],
    properties: { ...baseProperties(type), ...(extra.properties ?? {}) },
    examples: [{ type, ...extra.example }],
  };
}

export const FIELD_SCHEMAS = {
  short_text: field('short_text', 'One-line text.', {
    properties: {
      validation: {
        type: 'object',
        properties: {
          max_length: { type: 'integer', minimum: 1 },
          mask: { enum: ['none', 'cpf', 'cep'] },
        },
      },
    },
    example: { key: 'name', label: 'Your name', required: true },
  }),
  long_text: field('long_text', 'Multi-line text.', {
    properties: {
      validation: {
        type: 'object',
        properties: { max_length: { type: 'integer', minimum: 1 } },
      },
    },
    example: { key: 'message', label: 'Tell us more' },
  }),
  email: field('email', 'E-mail address.', {
    example: { key: 'email', label: 'E-mail' },
  }),
  phone: field(
    'phone',
    'Phone number. Exactly one phone block may have is_identity: true; it identifies the contact and must be the FIRST block that takes an answer, without show_if. Required when settings.accept_generic_link is not false.',
    {
      properties: { is_identity: { type: 'boolean', default: false } },
      example: {
        key: 'phone',
        label: 'WhatsApp',
        required: true,
        is_identity: true,
      },
    }
  ),
  number: field('number', 'Number, with optional score ranges.', {
    properties: {
      validation: {
        type: 'object',
        properties: {
          min: { type: 'number' },
          max: { type: 'number', description: 'Must be >= min.' },
          step: { type: 'number', exclusiveMinimum: 0 },
          points_ranges: POINTS_RANGES,
        },
      },
    },
    example: { key: 'budget', label: 'Budget', validation: { min: 0 } },
  }),
  date: field('date', 'Calendar date (YYYY-MM-DD).', {
    example: { key: 'visit_date', label: 'Preferred date' },
  }),
  single_select: field('single_select', 'Pick one option.', {
    required: ['options'],
    properties: { options: OPTIONS(2) },
    example: {
      key: 'interest',
      label: 'When do you want to buy?',
      options: [
        { id: 'now', label: 'Now', points: 40 },
        { id: 'later', label: 'Later', points: 10 },
      ],
    },
  }),
  multi_select: field('multi_select', 'Pick several options.', {
    required: ['options'],
    properties: {
      options: OPTIONS(2),
      validation: {
        type: 'object',
        properties: {
          min_choices: { type: 'integer', minimum: 0 },
          max_choices: {
            type: 'integer',
            minimum: 0,
            description: 'At most the number of options.',
          },
        },
      },
    },
    example: {
      key: 'channels',
      label: 'How did you hear about us?',
      options: [
        { id: 'instagram', label: 'Instagram' },
        { id: 'friend', label: 'A friend' },
      ],
    },
  }),
  dropdown: field('dropdown', 'Pick one option from a list.', {
    required: ['options'],
    properties: { options: OPTIONS(2) },
    example: {
      key: 'state',
      label: 'State',
      options: [
        { id: 'sp', label: 'SP' },
        { id: 'rj', label: 'RJ' },
      ],
    },
  }),
  yes_no: field(
    'yes_no',
    "Yes or no. options is optional; when sent it must be exactly the ids 'yes' and 'no' (to give points or jumps).",
    {
      properties: { options: { ...OPTIONS(0), maxItems: 2 } },
      example: { key: 'has_cnpj', label: 'Do you have a CNPJ?' },
    }
  ),
  rating: field('rating', 'Rating scale.', {
    properties: {
      validation: {
        type: 'object',
        properties: {
          scale: {
            type: 'integer',
            minimum: RATING_SCALE_MIN,
            maximum: RATING_SCALE_MAX,
            default: 5,
          },
          points_ranges: POINTS_RANGES,
        },
      },
    },
    example: { key: 'nps', label: 'How likely are you to recommend us?' },
  }),
  file_upload: field(
    'file_upload',
    'File upload by the visitor (private bucket).',
    {
      properties: {
        validation: {
          type: 'object',
          properties: {
            max_files: {
              type: 'integer',
              minimum: 1,
              maximum: MAX_FILES_MAX,
              default: 1,
            },
            accept: {
              type: 'array',
              items: { enum: FORM_UPLOAD_ALLOWED_MIMES },
            },
          },
        },
      },
      example: { key: 'document', label: 'Upload your document' },
    }
  ),
  statement: field(
    'statement',
    'Text screen without an answer (does not count as an input block).',
    { example: { key: 'intro', label: 'Thanks for your interest!' } }
  ),
  consent: field(
    'consent',
    "Consent checkbox. Must be required: true. Map to 'contact.opt_in' to record WhatsApp opt-in.",
    {
      required: ['required'],
      properties: { required: { const: true } },
      example: {
        key: 'consent',
        label: 'I agree to receive messages on WhatsApp',
        required: true,
        mapping: { target: 'contact.opt_in' },
      },
    }
  ),
} as const satisfies Record<FieldType, FieldSchema>;

const BAND: JsonSchema = {
  type: 'object',
  required: ['key', 'label', 'min', 'max'],
  properties: {
    key: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' },
    label: { type: 'string' },
    min: { type: 'integer' },
    max: { type: ['integer', 'null'], description: 'null = no upper bound.' },
    actions: {
      type: 'object',
      description:
        'Applied when a response lands in the band: tag_ids, deal { pipeline_id, stage_id, title_template?, assign? }, notify_user_ids. Ids must belong to the account (GET /api/v1/tags, /pipelines, /members).',
    },
  },
};

/** Corpo de `POST /api/v1/forms`. */
export const FORM_CREATE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    template: { enum: FORM_TEMPLATE_IDS, default: 'blank' },
    locale: { enum: SUPPORTED_LOCALES, default: 'pt-BR' },
    name: { type: 'string', maxLength: FORM_NAME_MAX },
  },
  description:
    'The form is created as a DRAFT from a template (blank has no blocks). Set blocks with PUT /forms/{id}/fields and publish with POST /forms/{id}/publish.',
};

/** Corpo de `PUT /api/v1/forms/{id}` (só as chaves presentes mudam). */
export const FORM_UPDATE_SCHEMA: JsonSchema = {
  type: 'object',
  minProperties: 1,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: FORM_NAME_MAX },
    slug: {
      type: 'string',
      pattern: '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$',
      description:
        'Unique in the deployment (409 slug_taken); some are reserved.',
    },
    locale: { enum: SUPPORTED_LOCALES },
    description: { type: ['string', 'null'] },
    theme: {
      type: 'object',
      description:
        'colors (hex only: #rgb/#rrggbb), font, radius, welcome, thank_you (redirect_url https only). Logo and images: dashboard only.',
    },
    settings: {
      type: 'object',
      properties: {
        accept_generic_link: { type: 'boolean', default: true },
        confirm_phone_with_token: { type: 'boolean' },
        require_phone_proof: { type: 'boolean' },
        allow_multiple_responses: { type: 'boolean' },
        token_ttl_days: {
          type: 'integer',
          minimum: 1,
          maximum: FORM_LINK_MAX_TTL_DAYS,
        },
        turnstile: { type: 'boolean' },
        embed_origins: {
          type: 'array',
          maxItems: EMBED_ORIGINS_MAX,
          items: { type: 'string', description: 'https://host, no path.' },
        },
        robots_noindex: { type: 'boolean' },
      },
    },
    scoring: {
      type: 'object',
      properties: {
        bands: {
          type: 'array',
          maxItems: MAX_BANDS,
          items: BAND,
          description:
            'Start at 0, no gaps or overlaps, the last one open (max null).',
        },
      },
    },
    portal_visibility: { enum: ['none', 'fill', 'responses', 'both'] },
    ai_offerable: { type: 'boolean' },
    ai_offer_hint: { type: ['string', 'null'], maxLength: 300 },
  },
};

/** Corpo de `PUT /api/v1/forms/{id}/fields`. */
export const FORM_FIELDS_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['fields'],
  properties: {
    fields: {
      type: 'array',
      maxItems: MAX_FIELDS,
      description:
        'The FULL ordered list of blocks (replaces the current one). Send the id of a block to keep it.',
      items: {
        oneOf: FIELD_TYPES.map((t) => ({ $ref: `#/$defs/fields/${t}` })),
      },
    },
  },
};

/** Documento de `GET /api/v1/forms/schema`. */
export function formsSchemaDocument(): JsonSchema {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'ZAP CRM BR forms',
    description:
      'Request bodies of the /api/v1/forms endpoints and one schema per block type. Draft forms may be incomplete; publishing (and editing a published form) runs the full validation (422 validation_failed with details.issues). Use ?dry_run=true to validate without saving.',
    $defs: {
      create: FORM_CREATE_SCHEMA,
      update: FORM_UPDATE_SCHEMA,
      fields_body: FORM_FIELDS_SCHEMA,
      band: BAND,
      fields: FIELD_SCHEMAS,
    },
    field_types: [...FIELD_TYPES],
    publish_rules: [
      'At least one block that takes an answer (statement does not count).',
      'Exactly one phone block with is_identity: true, the first block that takes an answer, when settings.accept_generic_link is not false.',
      'Block keys unique; choice blocks need at least 2 options with unique ids; consent must be required.',
      'show_if and jump_to only point to blocks that exist; show_if to an EARLIER block, jump_to to a LATER one.',
      'Score bands start at 0, without gaps or overlaps, the last one open.',
    ],
  };
}
