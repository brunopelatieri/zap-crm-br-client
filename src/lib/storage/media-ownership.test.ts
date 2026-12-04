import { afterEach, describe, expect, it, vi } from 'vitest';

import { fakeDb } from '@/lib/ai/tools/test-fake-db';

import {
  checkMediaInAccount,
  isSafeStoragePath,
  storagePathInAccount,
} from './media-ownership';

// SPEC 090 Q-20 — a mídia citada tem de ser desta conta antes de ser
// assinada com service_role.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const USER_A = 'aaaaaaaa-1111-4000-8000-000000000001';
const USER_B = 'bbbbbbbb-1111-4000-8000-000000000002';

const BASE = 'https://proj.supabase.co/storage/v1/object/public';
const url = (bucket: string, path: string) => `${BASE}/${bucket}/${path}`;

function db() {
  return fakeDb({
    profiles: [
      { user_id: USER_A, account_id: A },
      { user_id: USER_B, account_id: B },
    ],
  }).db;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isSafeStoragePath', () => {
  it('accepts the paths the app writes', () => {
    expect(isSafeStoragePath(`account-${A}/1733-foto.png`)).toBe(true);
    expect(isSafeStoragePath(`account-${A}/f/r/x.pdf`)).toBe(true);
  });

  it('refuses whatever the fetch URL parser rewrites into .. or /', () => {
    for (const p of [
      `account-${A}/../account-${B}/x.png`,
      `account-${A}/./x.png`,
      `account-${A}/%2e%2e/account-${B}/x.png`,
      `account-${A}/.%2e/account-${B}/x.png`,
      `account-${A}/..\\account-${B}/x.png`,
      `account-${A}/.\t./account-${B}/x.png`,
      `account-${A}/.\n./account-${B}/x.png`,
      `account-${A}/x.png?/../../account-${B}/y`,
      `account-${A}/x#y`,
      '',
    ]) {
      expect(isSafeStoragePath(p), JSON.stringify(p)).toBe(false);
    }
  });

  it('the parser really does what the rule fears (proof of the bypass)', () => {
    const signed = new URL(
      `https://p.co/storage/v1/object/sign/chat-media/account-${A}/%2e%2e/account-${B}/x.png`
    );
    expect(signed.pathname).toBe(
      `/storage/v1/object/sign/chat-media/account-${B}/x.png`
    );
    const backslash = new URL(
      `https://p.co/o/chat-media/account-${A}/..\\account-${B}/x.png`
    );
    expect(backslash.pathname).toBe(`/o/chat-media/account-${B}/x.png`);
  });
});

describe('storagePathInAccount', () => {
  it('own folder, case-insensitive', () => {
    expect(storagePathInAccount(`account-${A.toUpperCase()}/x.png`, A)).toBe(
      true
    );
  });

  it('another account, a lookalike prefix or a bare folder → no', () => {
    expect(storagePathInAccount(`account-${B}/x.png`, A)).toBe(false);
    expect(storagePathInAccount(`account-${A}x/x.png`, A)).toBe(false);
    expect(storagePathInAccount(`account-${A}`, A)).toBe(false);
  });
});

describe('checkMediaInAccount', () => {
  it('external URL, inbound proxy and no media pass (nothing is signed)', async () => {
    const d = db();
    expect(
      await checkMediaInAccount(d, A, 'https://cdn.example.com/a.png')
    ).toEqual({ ok: true });
    expect(await checkMediaInAccount(d, A, '/api/whatsapp/media/123')).toEqual({
      ok: true,
    });
    expect(await checkMediaInAccount(d, A, null)).toEqual({ ok: true });
  });

  it('own file in any private bucket → ok', async () => {
    const d = db();
    for (const bucket of ['chat-media', 'flow-media', 'contact-avatars']) {
      expect(
        await checkMediaInAccount(d, A, url(bucket, `account-${A}/x.png`))
      ).toEqual({ ok: true });
    }
  });

  it('a file of another account → refused, with the path', async () => {
    expect(
      await checkMediaInAccount(
        db(),
        A,
        url('chat-media', `account-${B}/x.png`)
      )
    ).toEqual({ ok: false, path: `account-${B}/x.png` });
  });

  it('traversal hidden behind double encoding → refused', async () => {
    const res = await checkMediaInAccount(
      db(),
      A,
      url('chat-media', `account-${A}/%252e%252e/account-${B}/x.png`)
    );
    expect(res.ok).toBe(false);
  });

  it('media_path wins over the URL and is checked too', async () => {
    const res = await checkMediaInAccount(
      db(),
      A,
      url('chat-media', `account-${A}/ok.png`),
      `account-${B}/x.png`
    );
    expect(res.ok).toBe(false);
  });

  it('legacy per-user folder is refused by default (Q-28), without a lookup', async () => {
    vi.stubEnv('MEDIA_ALLOW_LEGACY_USER_FOLDERS', '');
    const d = fakeDb({}, { failOn: ['profiles'] }).db;
    expect(
      await checkMediaInAccount(d, A, url('flow-media', `${USER_A}/old.png`))
    ).toEqual({ ok: false, path: `${USER_A}/old.png` });
  });

  it('legacy per-user folder with the opt-in: a member of this account → ok; of another → no', async () => {
    vi.stubEnv('MEDIA_ALLOW_LEGACY_USER_FOLDERS', 'true');
    const d = db();
    expect(
      await checkMediaInAccount(d, A, url('flow-media', `${USER_A}/old.png`))
    ).toEqual({ ok: true });
    expect(
      (await checkMediaInAccount(d, A, url('flow-media', `${USER_B}/old.png`)))
        .ok
    ).toBe(false);
    // Avatars never had the per-user convention.
    expect(
      (
        await checkMediaInAccount(
          d,
          A,
          url('contact-avatars', `${USER_A}/old.png`)
        )
      ).ok
    ).toBe(false);
  });

  it('legacy lookup failing with the opt-in → refused (fail closed)', async () => {
    vi.stubEnv('MEDIA_ALLOW_LEGACY_USER_FOLDERS', 'true');
    const d = fakeDb({}, { failOn: ['profiles'] }).db;
    expect(
      (await checkMediaInAccount(d, A, url('flow-media', `${USER_A}/old.png`)))
        .ok
    ).toBe(false);
  });
});
