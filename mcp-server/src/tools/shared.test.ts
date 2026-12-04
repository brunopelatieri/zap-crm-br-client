import { describe, expect, it } from 'vitest';

import { WacrmApiError } from '../client.js';
import { errorHint, handle } from './shared.js';

// SPEC 090 Q-27: os dois erros que o modelo resolve sozinho ganham uma
// dica do que fazer em seguida; o resto sai como antes.

const failWith = (err: unknown) =>
  handle(async () => {
    throw err;
  })({});

const textOf = (r: Awaited<ReturnType<typeof failWith>>) =>
  (r.content[0] as { text: string }).text;

describe('errorHint (Q-27)', () => {
  it('409 invalid_state com reason modified: reler e repetir', async () => {
    const r = await failWith(
      new WacrmApiError(409, 'invalid_state', 'The flow changed meanwhile', {
        status: 'active',
        reason: 'modified',
      })
    );
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('[invalid_state]');
    expect(textOf(r)).toContain('Details:');
    expect(textOf(r)).toContain('Hint: the resource changed');
    expect(textOf(r)).toContain('Read it again');
  });

  it('400 invalid_reference: não inventar ids, usar os catálogos', async () => {
    const r = await failWith(
      new WacrmApiError(400, 'invalid_reference', 'Some ids do not belong', {
        references: [{ path: 'nodes[1].config.tag_id', kind: 'tag', id: 'x' }],
      })
    );
    expect(textOf(r)).toContain('nodes[1].config.tag_id');
    expect(textOf(r)).toContain('Never invent ids');
    expect(textOf(r)).toContain('list_tags');
  });

  it('outros erros (e invalid_state sem reason) ficam sem dica', () => {
    expect(
      errorHint(new WacrmApiError(409, 'invalid_state', 'x', { status: 'a' }))
    ).toBeNull();
    expect(errorHint(new WacrmApiError(404, 'not_found', 'x'))).toBeNull();
    expect(
      errorHint(new WacrmApiError(409, 'invalid_state', 'x', null))
    ).toBeNull();
  });
});
