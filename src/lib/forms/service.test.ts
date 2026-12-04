// ============================================================
// Serviço de formulários (SPEC 090 F4). O banco é um dublê que APLICA os
// filtros `eq`/`in` sobre linhas em memória — como o service_role, que não
// tem RLS: se o serviço esquecer o `account_id`, a linha da outra conta
// aparece e o teste de isolamento falha.
// ============================================================

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SupabaseClient } from '@supabase/supabase-js';

const h = vi.hoisted(() => ({ recordFormActivity: vi.fn() }));
vi.mock('./activity', async (orig) => ({
  ...(await orig<typeof import('./activity')>()),
  recordFormActivity: (...a: unknown[]) => h.recordFormActivity(...a),
}));

import { isServiceError } from '@/lib/service/errors';
import type { ServiceCtx } from '@/lib/service/types';

import { toFormsInternalResponse } from './internal-response';
import {
  createForm,
  createFormLink,
  deleteForm,
  deleteFormResponses,
  duplicateForm,
  FormsValidationError,
  getForm,
  replaceFormFields,
  throwFormsDbError,
  transitionForm,
  updateForm,
} from './service';
import {
  ACCOUNT_ID,
  CONTACT_ID,
  FORM_ID,
  leadFields,
  makeForm,
  OTHER_ACCOUNT_ID,
  USER_ID,
} from './test-fixtures';
import type { Form } from './types';

const KEY_ID = 'abababab-abab-4bab-8bab-abababababab';
const OWNER_ID = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
const OTHER_FORM_ID = '12121212-1212-4212-8212-121212121212';

type Row = Record<string, unknown>;

interface World {
  tables: Record<string, Row[]>;
  rpc: ReturnType<typeof vi.fn>;
  mutations: {
    table: string;
    op: string;
    value?: unknown;
    filters: Filter[];
  }[];
}

type Filter = { kind: 'eq' | 'neq' | 'in'; column: string; value: unknown };

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((f) =>
    f.kind === 'eq'
      ? row[f.column] === f.value
      : f.kind === 'neq'
        ? row[f.column] !== f.value
        : (f.value as unknown[]).includes(row[f.column])
  );
}

/** Dublê do PostgREST sem RLS: filtros aplicados de verdade. */
function makeWorld(tables: Record<string, Row[]>): World & {
  db: SupabaseClient;
} {
  const world: World = {
    tables,
    rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
    mutations: [],
  };
  const from = (table: string) => {
    const filters: Filter[] = [];
    let op: 'select' | 'update' | 'delete' | 'insert' = 'select';
    let value: unknown;
    let head = false;
    let single = false;
    const run = () => {
      const rows = world.tables[table] ?? [];
      if (op === 'insert') {
        const row = {
          id: `new-${world.mutations.length}`,
          version: 1,
          ...(value as Row),
        };
        rows.push(row);
        world.tables[table] = rows;
        world.mutations.push({ table, op, value, filters });
        return { data: row, error: null, count: null };
      }
      const hit = rows.filter((r) => matches(r, filters));
      if (op === 'update') {
        world.mutations.push({ table, op, value, filters });
        for (const r of hit) Object.assign(r, value as Row);
      }
      if (op === 'delete') {
        world.mutations.push({ table, op, filters });
        world.tables[table] = rows.filter((r) => !hit.includes(r));
      }
      if (head) return { data: null, error: null, count: hit.length };
      return {
        data: single ? (hit[0] ?? null) : hit,
        error: null,
        count: hit.length,
      };
    };
    const chain: Record<string, unknown> = {
      select: (_c?: string, opts?: { head?: boolean }) => {
        if (opts?.head) head = true;
        return chain;
      },
      insert: (v: unknown) => ((op = 'insert'), (value = v), chain),
      update: (v: unknown) => ((op = 'update'), (value = v), chain),
      delete: () => ((op = 'delete'), chain),
      eq: (column: string, v: unknown) => (
        filters.push({ kind: 'eq', column, value: v }),
        chain
      ),
      neq: (column: string, v: unknown) => (
        filters.push({ kind: 'neq', column, value: v }),
        chain
      ),
      in: (column: string, v: unknown[]) => (
        filters.push({ kind: 'in', column, value: v }),
        chain
      ),
      order: () => chain,
      maybeSingle: () => ((single = true), chain),
      single: () => ((single = true), chain),
      then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
        Promise.resolve(run()).then(res, rej),
    };
    return chain;
  };
  return {
    ...world,
    db: { from, rpc: world.rpc } as unknown as SupabaseClient,
  };
}

function apiCtx(db: SupabaseClient, dryRun = false): ServiceCtx {
  return {
    db,
    accountId: ACCOUNT_ID,
    actor: {
      kind: 'api',
      apiKeyId: KEY_ID,
      apiKeyName: 'n8n',
      auditUserId: OWNER_ID,
    },
    dryRun,
  };
}

function userCtx(db: SupabaseClient): ServiceCtx {
  return {
    db,
    accountId: ACCOUNT_ID,
    actor: { kind: 'user', userId: USER_ID, role: 'admin' },
  };
}

/** O formulário da conta e um de OUTRA conta, lado a lado. */
function twoAccounts(own: Partial<Form> = {}) {
  return makeWorld({
    forms: [
      makeForm(own) as unknown as Row,
      makeForm({
        id: OTHER_FORM_ID,
        account_id: OTHER_ACCOUNT_ID,
        slug: 'outra',
        name: 'Outra conta',
      }) as unknown as Row,
    ],
    form_fields: leadFields() as unknown as Row[],
    form_responses: [],
    contacts: [{ id: CONTACT_ID, account_id: ACCOUNT_ID }],
  });
}

async function caught(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    return err;
  }
  throw new Error('expected a rejection');
}

beforeEach(() => {
  h.recordFormActivity.mockReset();
  vi.stubEnv('FORM_LINK_SECRET', 'k'.repeat(48));
});

describe('isolamento entre contas (service_role, sem RLS)', () => {
  const OPS: [string, (ctx: ServiceCtx) => Promise<unknown>][] = [
    ['getForm', (c) => getForm(c, { id: OTHER_FORM_ID })],
    [
      'updateForm',
      (c) => updateForm(c, { id: OTHER_FORM_ID, body: { name: 'x' } }),
    ],
    [
      'replaceFormFields',
      (c) => replaceFormFields(c, { id: OTHER_FORM_ID, body: { fields: [] } }),
    ],
    [
      'publish',
      (c) => transitionForm(c, { id: OTHER_FORM_ID, transition: 'publish' }),
    ],
    [
      'archive',
      (c) => transitionForm(c, { id: OTHER_FORM_ID, transition: 'archive' }),
    ],
    ['deleteForm', (c) => deleteForm(c, { id: OTHER_FORM_ID })],
    [
      'duplicateForm',
      (c) => duplicateForm(c, { id: OTHER_FORM_ID, body: null }),
    ],
    [
      'deleteFormResponses',
      (c) =>
        deleteFormResponses(c, {
          id: OTHER_FORM_ID,
          body: { all: true },
          requireConfirmName: false,
          storageAdmin: c.db,
        }),
    ],
    [
      'createFormLink',
      (c) =>
        createFormLink(c, {
          id: OTHER_FORM_ID,
          body: { contact_id: CONTACT_ID },
          origin: 'https://app.example.com',
        }),
    ],
  ];

  it.each(OPS)(
    '%s em formulário de outra conta → 404 not_found',
    async (_n, run) => {
      const w = twoAccounts();
      const err = await caught(run(apiCtx(w.db)));
      expect(isServiceError(err) && err.code).toBe('not_found');
      expect(isServiceError(err) && err.status).toBe(404);
      // Nada foi escrito e nenhuma RPC rodou.
      expect(w.mutations).toEqual([]);
      expect(w.rpc).not.toHaveBeenCalled();
      expect(h.recordFormActivity).not.toHaveBeenCalled();
    }
  );

  it('id que não é UUID → 404, sem consulta', async () => {
    const w = twoAccounts();
    const err = await caught(getForm(apiCtx(w.db), { id: 'abc' }));
    expect(isServiceError(err) && err.status).toBe(404);
  });
});

describe('RPC por porta (113)', () => {
  it('ator api grava blocos por form_fields_replace_for_account com a conta', async () => {
    const w = twoAccounts();
    await replaceFormFields(apiCtx(w.db), {
      id: FORM_ID,
      body: { fields: [{ key: 'a', type: 'short_text', label: 'A' }] },
    });
    expect(w.rpc).toHaveBeenCalledWith(
      'form_fields_replace_for_account',
      expect.objectContaining({ p_account_id: ACCOUNT_ID, p_form_id: FORM_ID })
    );
    expect(h.recordFormActivity).toHaveBeenCalledWith(
      w.db,
      expect.objectContaining({
        action: 'form.updated',
        actor: { kind: 'api', keyId: KEY_ID, keyName: 'n8n' },
        metadata: { part: 'fields', count: 0 },
      })
    );
  });

  it('ator user continua na form_fields_replace da 097 e não grava form.updated', async () => {
    const w = twoAccounts();
    await replaceFormFields(userCtx(w.db), {
      id: FORM_ID,
      body: { fields: [] },
    });
    expect(w.rpc).toHaveBeenCalledWith('form_fields_replace', {
      p_form_id: FORM_ID,
      p_fields: [],
    });
    expect(h.recordFormActivity).not.toHaveBeenCalled();
  });

  it('apagar respostas pela api usa a variante por conta e só remove arquivos da pasta da conta', async () => {
    const w = twoAccounts();
    w.rpc.mockResolvedValueOnce({
      data: [
        {
          storage_path: `account-${ACCOUNT_ID}/${FORM_ID}/r1/a.pdf`,
          deleted_count: 2,
          freed_bytes: 50,
        },
        {
          storage_path: `account-${OTHER_ACCOUNT_ID}/${FORM_ID}/r1/b.pdf`,
          deleted_count: 2,
          freed_bytes: 50,
        },
      ],
      error: null,
    });
    const remove = vi.fn().mockResolvedValue({ error: null });
    const adminRpc = vi.fn().mockResolvedValue({ error: null });
    const out = await deleteFormResponses(apiCtx(w.db), {
      id: FORM_ID,
      body: { all: true },
      requireConfirmName: false,
      storageAdmin: {
        storage: { from: () => ({ remove }) },
        rpc: adminRpc,
      } as unknown as SupabaseClient,
    });
    expect(w.rpc).toHaveBeenCalledWith('form_responses_delete_for_account', {
      p_account_id: ACCOUNT_ID,
      p_form_id: FORM_ID,
      p_ids: null,
    });
    expect(remove).toHaveBeenCalledWith([
      `account-${ACCOUNT_ID}/${FORM_ID}/r1/a.pdf`,
    ]);
    expect(adminRpc).toHaveBeenCalledWith('form_upload_bytes_add', {
      p_account_id: ACCOUNT_ID,
      p_delta: -50,
    });
    expect(out).toEqual({ deleted: 2, filesRemoved: 1 });
  });

  it('o painel exige confirm_name igual ao nome', async () => {
    const w = twoAccounts();
    const err = await caught(
      deleteFormResponses(userCtx(w.db), {
        id: FORM_ID,
        body: { all: true, confirm_name: 'errado' },
        requireConfirmName: true,
        storageAdmin: w.db,
      })
    );
    expect(isServiceError(err) && err.code).toBe('bad_request');
    expect(w.rpc).not.toHaveBeenCalled();
  });
});

describe('dry run (M-5)', () => {
  it('createForm em dry run não insere nem registra atividade', async () => {
    const w = twoAccounts();
    const out = await createForm(apiCtx(w.db, true), {
      body: { template: 'blank', name: 'Novo' },
    });
    expect(out.dryRun).toBe(true);
    if (out.dryRun) {
      expect(out.wouldWrite.form).toMatchObject({
        name: 'Novo',
        status: 'draft',
      });
    }
    expect(w.mutations).toEqual([]);
    expect(w.rpc).not.toHaveBeenCalled();
    expect(h.recordFormActivity).not.toHaveBeenCalled();
  });

  it('publish em dry run valida e não muda o status', async () => {
    const w = twoAccounts();
    const out = await transitionForm(apiCtx(w.db, true), {
      id: FORM_ID,
      transition: 'publish',
    });
    expect(out.dryRun).toBe(true);
    expect(w.tables.forms[0].status).toBe('draft');
  });

  it('publish inválido → FormsValidationError com issues no formato da v1', async () => {
    const w = twoAccounts();
    w.tables.form_fields = [];
    const err = await caught(
      transitionForm(apiCtx(w.db), { id: FORM_ID, transition: 'publish' })
    );
    expect(err).toBeInstanceOf(FormsValidationError);
    const e = err as FormsValidationError;
    expect(e.status).toBe(422);
    expect(e.code).toBe('validation_failed');
    expect(e.details?.issues).toContainEqual(
      expect.objectContaining({ code: 'no_fields', path: '' })
    );
  });
});

describe('criar e duplicar pela API', () => {
  it('nasce rascunho, autoria do dono da conta, atividade com o nome da chave', async () => {
    const w = twoAccounts();
    const out = await createForm(apiCtx(w.db), {
      body: { template: 'blank', name: 'Pela API' },
    });
    expect(out.dryRun).toBe(false);
    const insert = w.mutations.find((m) => m.op === 'insert');
    expect(insert?.value).toMatchObject({
      account_id: ACCOUNT_ID,
      user_id: OWNER_ID,
      status: 'draft',
      name: 'Pela API',
    });
    expect(w.rpc).toHaveBeenCalledWith(
      'form_fields_replace_for_account',
      expect.objectContaining({ p_account_id: ACCOUNT_ID })
    );
    expect(h.recordFormActivity).toHaveBeenCalledWith(
      w.db,
      expect.objectContaining({ action: 'form.created' })
    );
  });

  it('bloco recusado pelo banco desfaz o INSERT filtrando a conta', async () => {
    const w = twoAccounts();
    w.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '23505', message: 'form_fields_form_key_unique' },
    });
    const err = await caught(
      createForm(apiCtx(w.db), { body: { template: 'blank' } })
    );
    expect(err).toBeInstanceOf(FormsValidationError);
    const del = w.mutations.find((m) => m.op === 'delete');
    expect(del?.filters).toContainEqual({
      kind: 'eq',
      column: 'account_id',
      value: ACCOUNT_ID,
    });
  });

  it('duplicar grava form.created com duplicated_from', async () => {
    const w = twoAccounts();
    await duplicateForm(apiCtx(w.db), { id: FORM_ID, body: null });
    expect(h.recordFormActivity).toHaveBeenCalledWith(
      w.db,
      expect.objectContaining({
        action: 'form.created',
        metadata: { duplicated_from: FORM_ID },
      })
    );
  });
});

describe('editar', () => {
  it('ator api grava form.updated com as chaves mudadas', async () => {
    const w = twoAccounts();
    const out = await updateForm(apiCtx(w.db), {
      id: FORM_ID,
      body: { name: 'Novo nome', description: 'x' },
    });
    expect(out.dryRun).toBe(false);
    expect(h.recordFormActivity).toHaveBeenCalledWith(
      w.db,
      expect.objectContaining({
        action: 'form.updated',
        metadata: { part: 'settings', changed: ['description', 'name'] },
      })
    );
    const update = w.mutations.find((m) => m.op === 'update');
    expect(update?.filters).toContainEqual({
      kind: 'eq',
      column: 'account_id',
      value: ACCOUNT_ID,
    });
  });

  it('arquivado → invalid_state', async () => {
    const w = twoAccounts({ status: 'archived' });
    const err = await caught(
      updateForm(apiCtx(w.db), { id: FORM_ID, body: { name: 'x' } })
    );
    expect(isServiceError(err) && err.code).toBe('invalid_state');
  });
});

describe('excluir (P-20)', () => {
  it('publicado → invalid_state', async () => {
    const w = twoAccounts({ status: 'published' });
    const err = await caught(deleteForm(apiCtx(w.db), { id: FORM_ID }));
    expect(isServiceError(err) && err.code).toBe('invalid_state');
    expect(w.mutations).toEqual([]);
  });

  it('com respostas → form_has_responses com a contagem; respostas de outra conta não contam', async () => {
    const w = twoAccounts();
    w.tables.form_responses = [
      { id: 'r1', form_id: FORM_ID, account_id: ACCOUNT_ID },
      { id: 'r2', form_id: FORM_ID, account_id: ACCOUNT_ID },
      { id: 'r3', form_id: FORM_ID, account_id: OTHER_ACCOUNT_ID },
    ];
    const err = await caught(deleteForm(apiCtx(w.db), { id: FORM_ID }));
    expect(isServiceError(err) && err.code).toBe('form_has_responses');
    expect(isServiceError(err) && err.details).toEqual({ count: 2 });
  });

  it('o DELETE leva status <> published: publicação concorrente não perde o formulário', async () => {
    const w = twoAccounts();
    // Corrida: entre a leitura (rascunho) e o DELETE, alguém publicou.
    const realFrom = w.db.from.bind(w.db);
    let reads = 0;
    (w.db as unknown as { from: typeof realFrom }).from = (table: string) => {
      if (table === 'forms' && ++reads === 2) {
        w.tables.forms[0].status = 'published';
      }
      return realFrom(table);
    };
    const err = await caught(deleteForm(apiCtx(w.db), { id: FORM_ID }));
    expect(isServiceError(err) && err.code).toBe('invalid_state');
    expect(w.tables.forms.map((f) => f.id)).toContain(FORM_ID);
    const del = w.mutations.find((m) => m.op === 'delete');
    expect(del?.filters).toContainEqual({
      kind: 'neq',
      column: 'status',
      value: 'published',
    });
    expect(h.recordFormActivity).not.toHaveBeenCalled();
  });

  it('rascunho sem respostas: apaga e registra', async () => {
    const w = twoAccounts();
    const out = await deleteForm(apiCtx(w.db), { id: FORM_ID });
    expect(out.deleted).toBe(true);
    expect(w.tables.forms.map((f) => f.id)).toEqual([OTHER_FORM_ID]);
    expect(h.recordFormActivity).toHaveBeenCalledWith(
      w.db,
      expect.objectContaining({ action: 'form.deleted' })
    );
  });
});

describe('link com token', () => {
  it('rascunho → invalid_state', async () => {
    const w = twoAccounts();
    const err = await caught(
      createFormLink(apiCtx(w.db), {
        id: FORM_ID,
        body: { contact_id: CONTACT_ID },
        origin: 'https://app.example.com',
      })
    );
    expect(isServiceError(err) && err.code).toBe('invalid_state');
  });

  it('contato de outra conta → 404 Contact', async () => {
    const w = twoAccounts({ status: 'published' });
    w.tables.contacts = [{ id: CONTACT_ID, account_id: OTHER_ACCOUNT_ID }];
    const err = await caught(
      createFormLink(apiCtx(w.db), {
        id: FORM_ID,
        body: { contact_id: CONTACT_ID },
        origin: 'https://app.example.com',
      })
    );
    expect(isServiceError(err) && err.message).toBe('Contact not found');
  });

  it('publicado: URL na origem dada, com token e validade de ttl_days', async () => {
    const w = twoAccounts({ status: 'published' });
    const before = Date.now();
    const out = await createFormLink(apiCtx(w.db), {
      id: FORM_ID,
      body: { contact_id: CONTACT_ID, ttl_days: 2 },
      origin: 'https://crm.example.com/',
      defaultSource: 'api',
    });
    expect(out.url).toMatch(/^https:\/\/crm\.example\.com\/f\/captacao\?t=/);
    const exp = Date.parse(out.expires_at ?? '');
    expect(exp - before).toBeGreaterThan(1.9 * 86_400_000);
    expect(exp - before).toBeLessThan(2.1 * 86_400_000);
  });

  it('genérico (v1): URL /f/<slug>; formulário só de link pessoal → invalid_state', async () => {
    const w = twoAccounts({ status: 'published' });
    const generic = await createFormLink(apiCtx(w.db), {
      id: FORM_ID,
      body: {},
      origin: 'https://crm.example.com',
      allowGeneric: true,
    });
    expect(generic).toEqual({
      url: 'https://crm.example.com/f/captacao',
      expires_at: null,
    });

    const closed = twoAccounts({
      status: 'published',
      settings: { ...makeForm().settings, accept_generic_link: false },
    });
    const err = await caught(
      createFormLink(apiCtx(closed.db), {
        id: FORM_ID,
        body: {},
        origin: 'https://crm.example.com',
        allowGeneric: true,
      })
    );
    expect(isServiceError(err) && err.code).toBe('invalid_state');
  });

  it('ttl_days fora de 1..365 → bad_request', async () => {
    const w = twoAccounts({ status: 'published' });
    const err = await caught(
      createFormLink(apiCtx(w.db), {
        id: FORM_ID,
        body: { contact_id: CONTACT_ID, ttl_days: 0 },
        origin: 'https://crm.example.com',
      })
    );
    expect(isServiceError(err) && err.code).toBe('bad_request');
  });

  it('sem FORM_LINK_SECRET → 503 form_link_secret_missing', async () => {
    vi.stubEnv('FORM_LINK_SECRET', '');
    const w = twoAccounts({ status: 'published' });
    const err = await caught(
      createFormLink(apiCtx(w.db), {
        id: FORM_ID,
        body: { contact_id: CONTACT_ID },
        origin: 'https://crm.example.com',
      })
    );
    expect(isServiceError(err) && err.code).toBe('form_link_secret_missing');
    expect(isServiceError(err) && err.status).toBe(503);
  });
});

describe('throwFormsDbError', () => {
  const run = (e: unknown) => {
    try {
      throwFormsDbError(e, 'test');
    } catch (err) {
      return err;
    }
  };

  it('quota → 403 quota_exceeded com details', () => {
    const err = run({ message: 'QUOTA_EXCEEDED:forms:3:3' });
    expect(isServiceError(err) && err.code).toBe('quota_exceeded');
    expect(isServiceError(err) && err.status).toBe(403);
    expect(isServiceError(err) && err.details).toEqual({
      metric: 'forms',
      used: 3,
      limit: 3,
    });
  });

  it('slug duplicado → slug_taken 409', () => {
    const err = run({ code: '23505', message: 'forms_slug_key' });
    expect(isServiceError(err) && err.code).toBe('slug_taken');
  });

  it('42501 da RPC → 404', () => {
    const err = run({ code: '42501', message: 'x' });
    expect(isServiceError(err) && err.status).toBe(404);
  });

  it('desconhecido → 500 internal sem a mensagem do banco', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = run({ code: 'XX000', message: 'Key (phone)=(+55…)' });
    expect(isServiceError(err) && err.code).toBe('internal');
    expect(isServiceError(err) && err.message).toBe('Internal server error');
  });
});

describe('toFormsInternalResponse (JSON do painel)', () => {
  it.each([
    [
      { message: 'QUOTA_EXCEEDED:forms:3:3' },
      409,
      { error: 'QUOTA_EXCEEDED', metric: 'forms', used: 3, limit: 3 },
    ],
    [
      { code: '23505', message: 'forms_slug_key' },
      409,
      { error: 'SLUG_TAKEN' },
    ],
    [{ code: '23514', message: 'check' }, 400, { error: 'INVALID_FORM' }],
    [
      { code: '23505', message: 'form_fields_form_key_unique' },
      400,
      { error: 'INVALID_FORM', issues: [{ code: 'key_duplicate' }] },
    ],
    [{ code: '42501' }, 404, { error: 'Not found' }],
  ])('banco %o → %i', async (dbErr, status, body) => {
    let thrown: unknown;
    try {
      throwFormsDbError(dbErr, 'test');
    } catch (err) {
      thrown = err;
    }
    const res = toFormsInternalResponse(thrown);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(body);
  });

  it('form_has_responses → FORM_HAS_RESPONSES com count', async () => {
    const w = twoAccounts();
    w.tables.form_responses = [
      { id: 'r1', form_id: FORM_ID, account_id: ACCOUNT_ID },
    ];
    const err = await caught(deleteForm(userCtx(w.db), { id: FORM_ID }));
    const res = toFormsInternalResponse(err);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'FORM_HAS_RESPONSES', count: 1 });
  });
});
