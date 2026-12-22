import { describe, it, expect } from 'vitest';
import { buildAgentHandoffSummary, buildHandoffSummary } from './handoff';

describe('buildHandoffSummary', () => {
  it('notes the reply count and quotes the last customer message', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
        { role: 'user', content: 'I want a refund' },
      ],
      replyCount: 2,
    });
    expect(summary).toBe(
      '🤖 AI agent handed off after 2 replies. Last customer message: “I want a refund”'
    );
  });

  it('uses the singular "reply" for a count of one', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'help' }],
      replyCount: 1,
    });
    expect(summary).toContain('after 1 reply.');
  });

  it('says "without replying" when the bot bailed on the first inbound', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'agent please' }],
      replyCount: 0,
    });
    expect(summary).toContain('handed off without replying.');
    expect(summary).toContain('“agent please”');
  });

  it('picks the most recent customer turn, ignoring assistant turns', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
        { role: 'assistant', content: 'a reply' },
      ],
      replyCount: 1,
    });
    expect(summary).toContain('“second”');
  });

  it('collapses whitespace and truncates a long message', () => {
    const long = 'x'.repeat(300);
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: long }],
      replyCount: 0,
    });
    expect(summary).toContain('…');
    // 160-char cap on the quote; the whole note stays well under 250.
    expect(summary.length).toBeLessThan(250);
  });

  it('degrades gracefully when there is no customer message', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'assistant', content: 'greeting' }],
      replyCount: 0,
    });
    expect(summary).toBe('🤖 AI agent handed off without replying.');
  });
});

describe('buildHandoffSummary — send_failed note (SPEC 092 D-6)', () => {
  const messages = [{ role: 'user' as const, content: 'I want a refund' }];

  it('adds the "may not have been delivered" sentence after the base line', () => {
    const s = buildHandoffSummary({
      messages,
      replyCount: 1,
      note: 'send_failed',
    });
    expect(s).toBe(
      '🤖 AI agent handed off after 1 reply. The automatic reply may not have been delivered. Last customer message: “I want a refund”'
    );
  });

  it('is absent without the note', () => {
    expect(buildHandoffSummary({ messages, replyCount: 1 })).not.toContain(
      'may not have been delivered'
    );
  });

  it('is kept when there is no customer message to quote', () => {
    expect(
      buildHandoffSummary({ messages: [], replyCount: 0, note: 'send_failed' })
    ).toBe(
      '🤖 AI agent handed off without replying. The automatic reply may not have been delivered.'
    );
  });
});

describe('buildAgentHandoffSummary (model-written, SPEC 089 F5)', () => {
  it('leads like the deterministic one and marks the text as unverified', () => {
    const s = buildAgentHandoffSummary({
      reason: 'Wants a discount',
      summary: 'Asked for 15% off on the Pro plan.',
      replyCount: 2,
    });
    expect(s).toContain('AI agent handed off after 2 replies.');
    expect(s).toContain('unverified');
    expect(s).toContain('Wants a discount');
    expect(s).toContain('Asked for 15% off on the Pro plan.');
  });

  it('does not repeat the reason when the summary is the same text, and is bounded', () => {
    const same = buildAgentHandoffSummary({
      reason: 'Angry customer',
      summary: 'Angry customer',
      replyCount: 0,
    });
    expect(same.match(/Angry customer/g)).toHaveLength(1);
    expect(same).toContain('without replying');
    const long = buildAgentHandoffSummary({
      reason: 'r'.repeat(900),
      summary: 's'.repeat(900),
      replyCount: 1,
    });
    expect(long.length).toBeLessThan(900);
  });
});
