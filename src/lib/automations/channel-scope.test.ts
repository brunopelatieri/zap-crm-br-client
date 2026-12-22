import { describe, it, expect } from 'vitest';
import { automationChannelFilter } from './channel-scope';

describe('automationChannelFilter (SPEC 092 D-5)', () => {
  it('builds the engine scope: no channel, or this channel', () => {
    expect(
      automationChannelFilter('0b0e7f5c-7d1b-4a37-9b0e-5d6f6a1c2e11')
    ).toBe(
      'channel_id.is.null,channel_id.eq.0b0e7f5c-7d1b-4a37-9b0e-5d6f6a1c2e11'
    );
  });

  it('refuses an id that could rewrite the PostgREST expression', () => {
    expect(automationChannelFilter('a,channel_id.not.is.null')).toBeNull();
    expect(automationChannelFilter('a)')).toBeNull();
    expect(automationChannelFilter('a(b')).toBeNull();
    expect(automationChannelFilter('a.b')).toBeNull();
    expect(automationChannelFilter('')).toBeNull();
  });

  it('is null when the channel is unknown (the gate stays per account)', () => {
    expect(automationChannelFilter(null)).toBeNull();
    expect(automationChannelFilter(undefined)).toBeNull();
  });
});
