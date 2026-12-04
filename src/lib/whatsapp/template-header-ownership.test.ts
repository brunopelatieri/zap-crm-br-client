import { describe, expect, it } from 'vitest';

import { fakeDb } from '@/lib/ai/tools/test-fake-db';

import { headerMediaInAccount } from './template-header-ownership';

// SPEC 090 Q-25 — o `header_media_url` gravado por template tem de ser
// desta conta (ou externo): quem envia o template assina com service_role.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const USER_A = 'aaaaaaaa-1111-4000-8000-000000000001';

const BASE = 'https://proj.supabase.co/storage/v1/object/public';
const url = (bucket: string, path: string) => `${BASE}/${bucket}/${path}`;

const db = () => fakeDb({ profiles: [{ user_id: USER_A, account_id: A }] }).db;

describe('headerMediaInAccount', () => {
  it('sem mídia, ou valor que não é string: nada a conferir', async () => {
    for (const v of [undefined, null, '', '   ', 42]) {
      expect(await headerMediaInAccount(db(), A, v), String(v)).toBe(true);
    }
  });

  it('URL externa passa (não há assinatura)', async () => {
    expect(
      await headerMediaInAccount(db(), A, 'https://cdn.example.com/x.png')
    ).toBe(true);
  });

  it('arquivo desta conta passa', async () => {
    expect(
      await headerMediaInAccount(
        db(),
        A,
        url('chat-media', `account-${A}/1-x.png`)
      )
    ).toBe(true);
  });

  it('arquivo de outra conta é recusado, inclusive em URL assinada', async () => {
    expect(
      await headerMediaInAccount(
        db(),
        A,
        url('chat-media', `account-${B}/1-x.png`)
      )
    ).toBe(false);
    expect(
      await headerMediaInAccount(
        db(),
        A,
        `https://proj.supabase.co/storage/v1/object/sign/flow-media/account-${B}/x.png?token=t`
      )
    ).toBe(false);
  });

  it('desvio de caminho para outra conta é recusado', async () => {
    expect(
      await headerMediaInAccount(
        db(),
        A,
        url('chat-media', `account-${A}/%2e%2e/account-${B}/x.png`)
      )
    ).toBe(false);
  });

  it('espaço em volta não esconde o arquivo de outra conta', async () => {
    expect(
      await headerMediaInAccount(
        db(),
        A,
        `  ${url('chat-media', `account-${B}/1-x.png`)}  `
      )
    ).toBe(false);
  });
});
