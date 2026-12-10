import { beforeEach, describe, expect, it, vi } from 'vitest';

import { consoleAdminCtx } from './context';
import {
  listPromptVersions,
  parsePromptInput,
  PLATFORM_PROMPT_MAX_CHARS,
  restorePromptVersion,
  updatePrompt,
} from './prompt-service';
import { makeFakeDb, type RecordedOp } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const VID = '11111111-1111-4111-8111-111111111111';

function setup(current: string | null, versions: Record<string, unknown> = {}) {
  const fake = makeFakeDb((op: RecordedOp) => {
    if (op.table === 'platform_assistant_config' && op.op === 'select') {
      return { data: { system_prompt: current } };
    }
    if (op.table === 'platform_assistant_prompts' && op.op === 'insert') {
      return { data: { id: VID } };
    }
    if (op.table === 'platform_assistant_prompts' && op.op === 'select') {
      return { data: versions.row ?? null };
    }
    return { data: null };
  });
  return { ...fake, ctx: consoleAdminCtx(fake.db, OWNER) };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parsePromptInput', () => {
  it('rejeita não-objeto, campo desconhecido, não-string e texto grande demais', () => {
    expect(parsePromptInput(null)).toMatchObject({ ok: false });
    expect(parsePromptInput({ x: 1 })).toMatchObject({ ok: false });
    expect(parsePromptInput({ system_prompt: 1 })).toMatchObject({ ok: false });
    expect(
      parsePromptInput({
        system_prompt: 'a'.repeat(PLATFORM_PROMPT_MAX_CHARS + 1),
      })
    ).toMatchObject({ code: 'prompt_too_long' });
  });

  it('aparelha a nota e vazio vira null', () => {
    expect(parsePromptInput({ system_prompt: 'x', note: '  ' })).toEqual({
      ok: true,
      data: { system_prompt: 'x', note: null },
    });
    const r = parsePromptInput({ system_prompt: 'x', note: 'n'.repeat(900) });
    expect(r.ok && r.data.note?.length).toBe(500);
  });
});

describe('updatePrompt', () => {
  it('prompt diferente: grava, cria versão e audita só id e tamanho (nunca o texto)', async () => {
    const { ctx, writes, audits } = setup('antigo');
    const r = await updatePrompt(ctx, {
      system_prompt: 'Texto novo e confidencial',
      note: 'ajuste',
    });
    expect(r).toEqual({ ok: true, data: { changed: true, version_id: VID } });
    const version = writes().find(
      (o) => o.table === 'platform_assistant_prompts'
    )!;
    expect(version.payload).toMatchObject({
      system_prompt: 'Texto novo e confidencial',
      note: 'ajuste',
      source: 'console',
      created_by: 'console:dono@zap.com',
    });
    const [audit] = audits();
    expect(audit.action).toBe('assistant.prompt.update');
    expect(audit.payload).toMatchObject({ versionId: VID });
    expect(JSON.stringify(audit)).not.toContain('confidencial');
  });

  it('prompt igual ao vivo: não grava nada nem cria versão', async () => {
    const { ctx, writes } = setup('igual');
    const r = await updatePrompt(ctx, { system_prompt: 'igual' });
    expect(r).toEqual({ ok: true, data: { changed: false, version_id: null } });
    expect(writes()).toHaveLength(0);
  });

  it('prompt vazio limpa o vivo (null)', async () => {
    const { ctx, writes } = setup('algo');
    await updatePrompt(ctx, { system_prompt: '   ' });
    const cfg = writes().find((o) => o.table === 'platform_assistant_config')!;
    expect(cfg.payload).toMatchObject({ id: true, system_prompt: null });
  });

  it('ator de API marca a versão como source api', async () => {
    const fake = makeFakeDb((op) =>
      op.table === 'platform_assistant_prompts' && op.op === 'insert'
        ? { data: { id: VID } }
        : { data: { system_prompt: null } }
    );
    const ctx = { db: fake.db, actor: 'api:abc123', userId: null };
    await updatePrompt(ctx, { system_prompt: 'novo' });
    const v = fake
      .writes()
      .find((o) => o.table === 'platform_assistant_prompts')!;
    expect(v.payload).toMatchObject({
      source: 'api',
      created_by: 'api:abc123',
    });
  });
});

describe('restorePromptVersion', () => {
  it('id inválido = 404 e versão inexistente = 404', async () => {
    const { ctx } = setup('x');
    expect(await restorePromptVersion(ctx, { id: 'nao-uuid' })).toMatchObject({
      status: 404,
    });
    expect(await restorePromptVersion(ctx, { id: VID })).toMatchObject({
      status: 404,
    });
  });

  it('restaurar cria uma versão NOVA e audita com restoredFrom', async () => {
    const { ctx, writes, audits } = setup('atual', {
      row: { id: VID, system_prompt: 'texto antigo' },
    });
    const r = await restorePromptVersion(ctx, { id: VID });
    expect(r).toMatchObject({ ok: true, data: { changed: true } });
    expect(
      writes().filter((o) => o.table === 'platform_assistant_prompts')
    ).toHaveLength(1);
    expect(audits()[0]).toMatchObject({
      action: 'assistant.prompt.restore',
      payload: { restoredFrom: VID },
    });
  });
});

describe('listPromptVersions', () => {
  it('devolve a lista; erro do banco = 500 sem detalhe', async () => {
    const ok = makeFakeDb(() => ({ data: [{ id: VID }] }));
    expect(await listPromptVersions(consoleAdminCtx(ok.db, OWNER))).toEqual({
      ok: true,
      data: { versions: [{ id: VID }] },
    });
    const bad = makeFakeDb(() => ({ error: { message: 'segredo interno' } }));
    const r = await listPromptVersions(consoleAdminCtx(bad.db, OWNER));
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(JSON.stringify(r)).not.toContain('segredo interno');
  });
});
