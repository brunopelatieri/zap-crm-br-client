import { describe, expect, it } from 'vitest';

import { listPlatformAudit, maskEmails, maskEmailsDeep } from './audit-read';
import { makeFakeDb } from './fake-db.test-helper';

describe('maskEmails', () => {
  it('mascara o e-mail e mantém o domínio', () => {
    expect(maskEmails('console:bruno@zapcrmbr.com')).toBe(
      'console:b***@zapcrmbr.com'
    );
  });

  it('vários e-mails no mesmo texto', () => {
    expect(maskEmails('de ana@a.com para joao.silva@b.com.br')).toBe(
      'de a***@a.com para j***@b.com.br'
    );
  });

  it('texto sem e-mail não muda', () => {
    expect(maskEmails('api:zapcrm_platform_AbCd1234')).toBe(
      'api:zapcrm_platform_AbCd1234'
    );
  });

  it('em profundidade, só nas strings', () => {
    expect(
      maskEmailsDeep({
        from: 'old@x.com',
        nested: [{ to: 'new@y.org' }],
        periods: 2,
        ok: true,
      })
    ).toEqual({
      from: 'o***@x.com',
      nested: [{ to: 'n***@y.org' }],
      periods: 2,
      ok: true,
    });
  });
});

describe('listPlatformAudit', () => {
  it('mascara ator e payload, e pagina com limit + 1', async () => {
    const rows = [
      {
        id: 'b',
        actor: 'console:bruno@zapcrmbr.com',
        action: 'user.profile_update',
        account_id: null,
        target_user_id: null,
        payload: { previousEmail: 'velho@cliente.com' },
        created_at: '2026-12-09T10:00:00Z',
      },
      {
        id: 'a',
        actor: 'api:zapcrm_platform_AbCd1234',
        action: 'plan.change',
        account_id: null,
        target_user_id: null,
        payload: {},
        created_at: '2026-12-09T09:00:00Z',
      },
    ];
    const fake = makeFakeDb({ 'platform_audit_log.select': { data: rows } });
    const res = await listPlatformAudit(fake.client, { limit: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.items).toHaveLength(1);
    expect(res.items[0].actor).toBe('console:b***@zapcrmbr.com');
    expect(res.items[0].payload).toEqual({ previousEmail: 'v***@cliente.com' });
    expect(res.nextCursor).not.toBeNull();
    expect(fake.ops[0].filters).toContainEqual(['limit', 2]);
  });

  it('erro de leitura → ok: false', async () => {
    const fake = makeFakeDb({
      'platform_audit_log.select': { error: { message: 'x' } },
    });
    expect((await listPlatformAudit(fake.client, { limit: 10 })).ok).toBe(
      false
    );
  });
});
