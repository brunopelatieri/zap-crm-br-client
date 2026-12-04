// Paridade de conteúdo do esquema de formulários (SPEC 090 §4.6, §8): o
// exemplo de cada tipo passa pelo parser e pelo validador reais, e cada
// `required` faz falta de verdade. A paridade de TIPOS é o `satisfies
// Record<FieldType, …>` de `schema.ts` (typecheck).
import { describe, expect, it } from 'vitest';

import { parseFieldInput } from './account-input';
import { FIELD_SCHEMAS, formsSchemaDocument } from './schema';
import { makeForm } from './test-fixtures';
import { FIELD_TYPES, type FieldType, type FormFieldInput } from './types';
import { validateFormForPublish } from './validate';

const ACCOUNT = { accountId: '11111111-1111-4111-8111-111111111111' };

const IDENTITY = FIELD_SCHEMAS.phone.examples[0];

/** Formulário mínimo publicável com o bloco do exemplo depois da identidade. */
function issuesFor(type: FieldType, block: Record<string, unknown>) {
  const raw = type === 'phone' ? [block] : [IDENTITY, block];
  const fields: FormFieldInput[] = [];
  for (const item of raw) {
    const parsed = parseFieldInput(item, ACCOUNT);
    if (!parsed.ok) return { parseError: parsed.error, issues: [] };
    fields.push(parsed.value);
  }
  return {
    parseError: null,
    issues: validateFormForPublish(makeForm(), fields),
  };
}

describe('FIELD_SCHEMAS', () => {
  it('tem um esquema por FieldType', () => {
    expect(Object.keys(FIELD_SCHEMAS).sort()).toEqual([...FIELD_TYPES].sort());
  });

  it.each(FIELD_TYPES)('o exemplo de %s é publicável', (type) => {
    const { parseError, issues } = issuesFor(
      type,
      FIELD_SCHEMAS[type].examples[0]
    );
    expect(parseError).toBeNull();
    expect(issues).toEqual([]);
  });

  const requiredCases = FIELD_TYPES.flatMap((type) =>
    FIELD_SCHEMAS[type].required.map((prop) => [type, prop] as const)
  );

  it.each(requiredCases)(
    '%s sem "%s" é recusado pelo parser ou pela publicação',
    (type, prop) => {
      const example = { ...FIELD_SCHEMAS[type].examples[0] };
      delete (example as Record<string, unknown>)[prop];
      const { parseError, issues } = issuesFor(type, example);
      expect(parseError !== null || issues.length > 0).toBe(true);
    }
  );
});

describe('formsSchemaDocument', () => {
  it('cada $ref de bloco aponta para um esquema existente', () => {
    const doc = formsSchemaDocument() as {
      $defs: {
        fields_body: {
          properties: { fields: { items: { oneOf: { $ref: string }[] } } };
        };
        fields: Record<string, unknown>;
      };
    };
    const refs = doc.$defs.fields_body.properties.fields.items.oneOf.map(
      (r) => r.$ref
    );
    expect(refs).toHaveLength(FIELD_TYPES.length);
    for (const ref of refs) {
      const name = ref.replace('#/$defs/fields/', '');
      expect(doc.$defs.fields[name]).toBeDefined();
    }
  });

  it('é JSON puro (sem função nem undefined)', () => {
    const doc = formsSchemaDocument();
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });
});
