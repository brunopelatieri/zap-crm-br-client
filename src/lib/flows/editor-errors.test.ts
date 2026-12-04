import { describe, expect, it } from 'vitest';

import { flowEditorErrorKey } from './editor-errors';

describe('flowEditorErrorKey', () => {
  it('409 invalid_state com reason modified vira a chave traduzida', () => {
    expect(
      flowEditorErrorKey({
        error: 'The flow changed meanwhile',
        code: 'invalid_state',
        reason: 'modified',
        status: 'active',
      })
    ).toBe('modified');
  });

  it('outros erros seguem com a mensagem da rota', () => {
    expect(flowEditorErrorKey({ error: 'x', code: 'invalid_state' })).toBe(
      null
    );
    expect(flowEditorErrorKey({ error: 'x', reason: 'modified' })).toBe(null);
    expect(flowEditorErrorKey(null)).toBe(null);
    expect(flowEditorErrorKey('texto')).toBe(null);
  });
});
