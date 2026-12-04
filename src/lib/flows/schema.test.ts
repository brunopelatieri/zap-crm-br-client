// Paridade de conteúdo do esquema de fluxos (SPEC 090 §4.6, §8): o exemplo
// de cada nó e de cada gatilho passa pelo validador real de ativação, cada
// `required` faz falta de verdade, e os modelos da galeria são ativáveis. A
// paridade de TIPOS é o `satisfies Record<…>` de `schema.ts` (typecheck).
import { describe, expect, it } from 'vitest';

import {
  FLOW_NODE_TYPES,
  flowsSchemaDocument,
  NODE_SCHEMAS,
  TRIGGER_SCHEMAS,
} from './schema';
import { FLOW_TRIGGER_TYPES } from './service';
import { listFlowTemplates } from './templates';
import { validateFlowForActivation } from './validate';

type NodeIn = {
  node_key: string;
  node_type: string;
  config: Record<string, unknown>;
};

const DONE: NodeIn = { node_key: 'done', node_type: 'end', config: {} };
const WELCOME: NodeIn = {
  node_key: 'welcome',
  node_type: 'send_message',
  config: { text: 'Hi', next_node_key: 'done' },
};

/** Grafo mínimo ativável em volta da `config` do nó testado: os exemplos
 *  apontam para `done` (fim) e `welcome` (só o `start`). */
function errorsFor(type: string, config: Record<string, unknown>) {
  const nodes: NodeIn[] =
    type === 'start'
      ? [{ node_key: 'entry', node_type: 'start', config }, WELCOME, DONE]
      : [
          {
            node_key: 'entry',
            node_type: 'start',
            config: { next_node_key: 'n' },
          },
          { node_key: 'n', node_type: type, config },
          DONE,
        ];
  return validateFlowForActivation(
    {
      name: 'T',
      trigger_type: 'manual',
      trigger_config: {},
      entry_node_id: 'entry',
    },
    nodes
  ).filter((i) => i.severity === 'error');
}

describe('NODE_SCHEMAS', () => {
  it('tem um esquema por tipo de nó, na lista FLOW_NODE_TYPES', () => {
    expect(Object.keys(NODE_SCHEMAS).sort()).toEqual(
      [...FLOW_NODE_TYPES].sort()
    );
  });

  it.each(FLOW_NODE_TYPES)('o exemplo de %s é ativável', (type) => {
    expect(errorsFor(type, { ...NODE_SCHEMAS[type].examples[0] })).toEqual([]);
  });

  const requiredCases = FLOW_NODE_TYPES.flatMap((type) =>
    NODE_SCHEMAS[type].required.map((prop) => [type, prop] as const)
  );

  it.each(requiredCases)(
    '%s sem "%s" é recusado na ativação, com o campo apontado',
    (type, prop) => {
      const config: Record<string, unknown> = {
        ...NODE_SCHEMAS[type].examples[0],
      };
      delete config[prop];
      const errors = errorsFor(type, config);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.field === prop)).toBe(true);
    }
  );

  it('um tipo de nó desconhecido é recusado (o esquema não inventa tipos)', () => {
    expect(errorsFor('http_fetch', {})).not.toEqual([]);
  });
});

describe('TRIGGER_SCHEMAS', () => {
  it('tem um esquema por tipo de gatilho', () => {
    expect(Object.keys(TRIGGER_SCHEMAS).sort()).toEqual(
      [...FLOW_TRIGGER_TYPES].sort()
    );
  });

  it.each(FLOW_TRIGGER_TYPES)('o exemplo de %s é ativável', (type) => {
    const errors = validateFlowForActivation(
      {
        name: 'T',
        trigger_type: type,
        trigger_config: { ...TRIGGER_SCHEMAS[type].examples[0] },
        entry_node_id: 'entry',
      },
      [
        {
          node_key: 'entry',
          node_type: 'start',
          config: { next_node_key: 'done' },
        },
        DONE,
      ]
    ).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('keyword sem "keywords" é recusado', () => {
    const errors = validateFlowForActivation(
      {
        name: 'T',
        trigger_type: 'keyword',
        trigger_config: {},
        entry_node_id: 'entry',
      },
      [
        {
          node_key: 'entry',
          node_type: 'start',
          config: { next_node_key: 'done' },
        },
        DONE,
      ]
    ).filter((i) => i.severity === 'error');
    expect(errors.map((e) => e.field)).toContain('trigger_config.keywords');
  });
});

describe('modelos da galeria', () => {
  it.each(listFlowTemplates().map((t) => [t.slug, t] as const))(
    '%s é ativável e só usa tipos do esquema',
    (_slug, t) => {
      const errors = validateFlowForActivation(
        {
          name: t.name,
          trigger_type: t.trigger_type,
          trigger_config: t.trigger_config as Record<string, unknown>,
          entry_node_id: t.entry_node_id,
        },
        t.nodes.map((n) => ({
          node_key: n.node_key,
          node_type: n.node_type,
          config: n.config as Record<string, unknown>,
        }))
      ).filter((i) => i.severity === 'error');
      expect(errors).toEqual([]);
      for (const n of t.nodes) {
        expect(FLOW_NODE_TYPES as readonly string[]).toContain(n.node_type);
      }
    }
  );
});

describe('flowsSchemaDocument', () => {
  it('traz corpos, nós, gatilhos e os slugs dos modelos', () => {
    const doc = flowsSchemaDocument() as {
      $defs: Record<string, unknown>;
      node_types: string[];
    };
    expect(Object.keys(doc.$defs)).toEqual(
      expect.arrayContaining(['create', 'update', 'node', 'nodes', 'triggers'])
    );
    expect(doc.node_types).toEqual([...FLOW_NODE_TYPES]);
    const create = doc.$defs.create as {
      properties: { template_slug: { enum: string[] } };
    };
    expect(create.properties.template_slug.enum).toEqual(
      listFlowTemplates().map((t) => t.slug)
    );
  });

  it('é JSON puro (serializa e volta igual)', () => {
    const doc = flowsSchemaDocument();
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });
});
