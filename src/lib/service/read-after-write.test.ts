import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  isWrittenRef,
  readAfterWrite,
  serializeUnlessRef,
  WrittenRef,
} from './read-after-write';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readAfterWrite (SPEC 090 Q-22)', () => {
  it('returns what the re-read returns', async () => {
    const out = await readAfterWrite('thing', 'id-1', async () => ({
      id: 'id-1',
      name: 'X',
    }));
    expect(out).toEqual({ id: 'id-1', name: 'X' });
    expect(isWrittenRef(out)).toBe(false);
  });

  it('a failing re-read becomes WrittenRef(id), logged, never thrown', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await readAfterWrite('thing', 'id-1', async () => {
      throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    });
    expect(out).toEqual(new WrittenRef('id-1'));
    expect(isWrittenRef(out)).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.any(String), 'ECONNRESET');
  });

  it('serializes as { id } and passes through serializeUnlessRef', () => {
    const ref = new WrittenRef('id-1');
    expect(JSON.parse(JSON.stringify(ref))).toEqual({ id: 'id-1' });
    expect(serializeUnlessRef(ref, () => 'full')).toBe(ref);
    expect(serializeUnlessRef({ id: 'x' }, () => 'full')).toBe('full');
  });
});
