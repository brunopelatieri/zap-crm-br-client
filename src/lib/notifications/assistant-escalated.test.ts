import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSystemEmail } from '@/lib/mailer/render';

import { dedupeKeyFor } from './dedupe';
import { SYSTEM_EVENT_TYPES, buildEventPayload } from './types';

// SPEC 091 A-10 — o evento `assistant.escalated` (arquivo à parte para não
// mexer nos testes existentes de render/dedupe).

const now = new Date('2026-12-09T12:00:00.000Z');
const account = {
  id: 'acct-1',
  name: 'Acme Ltda',
  ownerEmail: 'dono@acme.com',
};
const data = {
  escalation: {
    id: 'esc-1',
    source: 'assistant',
    locale: 'pt-BR',
    threadId: 'thr-1',
    requesterUserId: 'user-1',
    requesterEmail: 'maria@acme.com',
  },
};

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.zapcrmbr.com');
});

describe('assistant.escalated', () => {
  it('faz parte do vocabulário', () => {
    expect(SYSTEM_EVENT_TYPES).toContain('assistant.escalated');
  });

  it('dedupe pelo id da escalada (um e-mail por escalada)', () => {
    expect(
      dedupeKeyFor(
        { type: 'assistant.escalated', accountId: 'acct-1', data },
        now
      )
    ).toBe('assistant.escalated:esc-1');
    expect(
      dedupeKeyFor(
        { type: 'assistant.escalated', accountId: 'acct-1', data: {} },
        now
      )
    ).toBeNull();
  });

  it('e-mail: quem pediu, origem, link do console; nenhum texto da conversa', () => {
    const payload = buildEventPayload(
      { type: 'assistant.escalated', accountId: 'acct-1', account, data },
      now
    );
    const email = renderSystemEmail(payload);
    expect(email.subject).toBe(
      '[ZAP CRM BR] Acme Ltda — pediu ajuda ao suporte pelo assistente'
    );
    expect(email.text).toContain('maria@acme.com');
    // S-3: o user_id sempre aparece, ao lado do e-mail.
    expect(email.text).toContain('(usuário user-1)');
    expect(email.text).toContain('o assistente não encontrou a resposta');
    expect(email.text).toContain('esc-1');
    expect(email.text).toContain(
      'https://app.zapcrmbr.com/admin/accounts/acct-1'
    );
    expect(email.html).not.toMatch(/<script|<img/);
  });

  it('S-3: sem e-mail confirmado, o suporte vê só o user_id', () => {
    const payload = buildEventPayload(
      {
        type: 'assistant.escalated',
        accountId: 'acct-1',
        account,
        data: {
          escalation: { ...data.escalation, requesterEmail: null },
        },
      },
      now
    );
    const email = renderSystemEmail(payload);
    expect(email.text).toContain(
      'Quem pediu: (e-mail não confirmado) (usuário user-1)'
    );
  });

  it('o payload (webhook) é o mesmo objeto e não traz resumo', () => {
    const payload = buildEventPayload(
      { type: 'assistant.escalated', accountId: 'acct-1', account, data },
      now
    );
    expect(payload).toMatchObject({
      v: 1,
      type: 'assistant.escalated',
      escalation: data.escalation,
    });
    expect(JSON.stringify(payload)).not.toContain('summary');
  });
});
