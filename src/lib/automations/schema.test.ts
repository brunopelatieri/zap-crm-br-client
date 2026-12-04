// Paridade de conteúdo do esquema de automações (SPEC 090 §4.6, §8): o
// exemplo de cada gatilho e de cada passo passa pelo validador real, e
// cada `required` faz falta de verdade. A paridade de TIPOS é o
// `satisfies Record<…>` de `schema.ts` (typecheck).
import { describe, expect, it } from 'vitest';

import {
  STEP_SCHEMAS,
  STEP_TYPES,
  TEMPLATE_SLUGS,
  TRIGGER_SCHEMAS,
  TRIGGER_TYPES,
  automationsSchemaDocument,
} from './schema';
import { AUTOMATION_TEMPLATES } from './templates';
import { TRIGGER_META } from './trigger-meta';
import {
  validateStepsForActivation,
  validateTriggerForActivation,
  type ValidationIssue,
} from './validate';

const blockers = (issues: ValidationIssue[]) =>
  issues.filter((i) => i.severity !== 'warning');

function stepIssues(type: string, config: Record<string, unknown>) {
  return blockers(
    validateStepsForActivation([{ step_type: type, step_config: config }])
  );
}

describe('TRIGGER_SCHEMAS', () => {
  it('tem um esquema por tipo de gatilho (o mesmo conjunto de TRIGGER_META)', () => {
    expect([...TRIGGER_TYPES].sort()).toEqual(Object.keys(TRIGGER_META).sort());
  });

  it.each(TRIGGER_TYPES)('o exemplo de %s passa na ativação', (type) => {
    const issues = validateTriggerForActivation(
      type,
      TRIGGER_SCHEMAS[type].examples[0]
    );
    expect(blockers(issues)).toEqual([]);
  });

  const requiredCases = TRIGGER_TYPES.flatMap((type) =>
    TRIGGER_SCHEMAS[type].required.map((prop) => [type, prop] as const)
  );

  it.each(requiredCases)(
    '%s sem "%s" é recusado na ativação, no caminho do campo',
    (type, prop) => {
      const example: Record<string, unknown> = {
        ...TRIGGER_SCHEMAS[type].examples[0],
      };
      delete example[prop];
      const issues = blockers(validateTriggerForActivation(type, example));
      expect(issues.map((i) => i.path)).toContain(`trigger.${prop}`);
    }
  );
});

describe('STEP_SCHEMAS', () => {
  it('cada tipo de passo é conhecido do validador', () => {
    for (const type of STEP_TYPES) {
      const issues = stepIssues(type, {});
      expect(issues.map((i) => i.message)).not.toContain(
        `unknown step type: ${type}`
      );
    }
    // E o validador recusa o que o esquema não lista.
    expect(stepIssues('nao_existe', {})[0]?.message).toBe(
      'unknown step type: nao_existe'
    );
  });

  it.each(STEP_TYPES)('o exemplo de %s passa na ativação', (type) => {
    expect(stepIssues(type, STEP_SCHEMAS[type].examples[0])).toEqual([]);
  });

  const requiredCases = STEP_TYPES.flatMap((type) =>
    STEP_SCHEMAS[type].required.map((prop) => [type, prop] as const)
  );

  it.each(requiredCases)('%s sem "%s" é recusado na ativação', (type, prop) => {
    const example: Record<string, unknown> = {
      ...STEP_SCHEMAS[type].examples[0],
    };
    delete example[prop];
    expect(stepIssues(type, example).length).toBeGreaterThan(0);
  });

  it('assign_conversation "specific" sem agent_id é recusado', () => {
    expect(
      stepIssues('assign_conversation', { mode: 'specific' }).map((i) => i.path)
    ).toContain('steps[0].agent_id');
  });

  it('limites interativos do esquema batem com o validador', () => {
    const buttons = STEP_SCHEMAS.send_buttons.properties.buttons;
    const tooMany = Array.from({ length: buttons.maxItems + 1 }, (_, i) => ({
      id: `b${i}`,
      title: `B${i}`,
    }));
    expect(
      stepIssues('send_buttons', {
        ...STEP_SCHEMAS.send_buttons.examples[0],
        buttons: tooMany,
      }).length
    ).toBeGreaterThan(0);
  });
});

describe('automationsSchemaDocument', () => {
  it('lista os modelos que existem', () => {
    expect([...TEMPLATE_SLUGS].sort()).toEqual(
      Object.keys(AUTOMATION_TEMPLATES).sort()
    );
    expect(automationsSchemaDocument().templates).toEqual(TEMPLATE_SLUGS);
  });

  it('é JSON puro (vai no fio sem perder nada)', () => {
    const doc = automationsSchemaDocument();
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
  });
});
