import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { refuseOwnAccount } from './api-self-guard';
import { makeFakeDb } from './fake-db.test-helper';

const OWNER = 'bruno@zapcrmbr.com';
const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const KEY = { createdBy: 'owner-user', createdByEmail: OWNER };

beforeEach(() => {
  process.env.PLATFORM_OWNER_EMAILS = `${OWNER}, outro@zapcrmbr.com`;
});
afterEach(() => {
  delete process.env.PLATFORM_OWNER_EMAILS;
});

function db(
  members: { email: string; account_role: string }[],
  ownerAccount: string | null = null
) {
  return makeFakeDb({
    'profiles.select': (op) =>
      op.filters.some((f) => f[0] === 'eq' && f[1] === 'user_id')
        ? {
            data: ownerAccount
              ? { user_id: 'owner-user', account_id: ownerAccount }
              : null,
          }
        : { data: members },
  }).client;
}

describe('refuseOwnAccount (A-17 pela API)', () => {
  it('conta de cliente comum → passa', async () => {
    const res = await refuseOwnAccount(
      db([{ email: 'cliente@loja.com', account_role: 'owner' }]),
      KEY,
      ACCOUNT
    );
    expect(res).toBeNull();
  });

  it('conta com qualquer membro proprietário da plataforma → recusa', async () => {
    const res = await refuseOwnAccount(
      db([
        { email: 'cliente@loja.com', account_role: 'owner' },
        { email: ' Outro@ZapCrmBr.com ', account_role: 'agent' },
      ]),
      KEY,
      ACCOUNT
    );
    expect(res).toMatchObject({ status: 400, code: 'self_account' });
  });

  it('conta do perfil do criador da chave → recusa', async () => {
    const res = await refuseOwnAccount(
      db([{ email: 'cliente@loja.com', account_role: 'owner' }], ACCOUNT),
      KEY,
      ACCOUNT
    );
    expect(res).toMatchObject({ code: 'self_account' });
  });

  it('criador com perfil em OUTRA conta → passa nesta', async () => {
    const res = await refuseOwnAccount(
      db([{ email: 'cliente@loja.com', account_role: 'owner' }], OTHER),
      KEY,
      ACCOUNT
    );
    expect(res).toBeNull();
  });

  it('falha ao ler os membros → recusa (falha fechada)', async () => {
    const failing = makeFakeDb({
      'profiles.select': { error: { message: 'boom' } },
    }).client;
    const res = await refuseOwnAccount(failing, KEY, ACCOUNT);
    expect(res).toMatchObject({ status: 500, code: 'guard_check_failed' });
  });
});
