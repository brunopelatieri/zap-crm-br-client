import { describe, expect, it } from 'vitest';

import {
  isPlatformDiagnosticTool,
  PLATFORM_DIAGNOSTIC_TOOLS,
} from '../diagnostic-tools';
import { consoleAdminCtx } from './context';
import { makeFakeDb } from './test-support';
import {
  listAssistantTools,
  parseToolPatch,
  PLATFORM_TOOL_CONFIG_MAX_CHARS,
  updateAssistantTool,
} from './tools-service';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };

describe('catálogo diagnostic-tools', () => {
  it('são seis ferramentas, todas de leitura, sem duplicata', () => {
    expect(PLATFORM_DIAGNOSTIC_TOOLS).toHaveLength(6);
    expect(new Set(PLATFORM_DIAGNOSTIC_TOOLS).size).toBe(6);
    for (const tool of PLATFORM_DIAGNOSTIC_TOOLS) {
      expect(tool).toMatch(/^get_[a-z_]+$/);
      expect(isPlatformDiagnosticTool(tool)).toBe(true);
    }
    expect(isPlatformDiagnosticTool('delete_everything')).toBe(false);
  });
});

describe('listAssistantTools', () => {
  it('lista o catálogo inteiro; sem linha = desligada', async () => {
    const fake = makeFakeDb(() => ({
      data: [
        {
          tool: 'get_plan_and_usage',
          enabled: true,
          config: { x: 1 },
          updated_at: 't',
        },
        // Linha de ferramenta que não está no catálogo é ignorada.
        { tool: 'rm_rf', enabled: true, config: {}, updated_at: null },
      ],
    }));
    const r = await listAssistantTools(consoleAdminCtx(fake.db, OWNER));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.tools.map((t) => t.tool)).toEqual([
      ...PLATFORM_DIAGNOSTIC_TOOLS,
    ]);
    expect(r.data.tools[0]).toMatchObject({ enabled: true, config: { x: 1 } });
    expect(r.data.tools.slice(1).every((t) => !t.enabled)).toBe(true);
  });
});

describe('parseToolPatch', () => {
  it('rejeita ferramenta fora do catálogo, corpo sem ação e tipos errados', () => {
    expect(parseToolPatch({ tool: 'rm_rf', enabled: true })).toMatchObject({
      code: 'unknown_tool',
    });
    expect(parseToolPatch({ tool: 'get_plan_and_usage' })).toMatchObject({
      ok: false,
    });
    expect(
      parseToolPatch({ tool: 'get_plan_and_usage', enabled: 'sim' })
    ).toMatchObject({ ok: false });
    expect(
      parseToolPatch({ tool: 'get_plan_and_usage', config: [] })
    ).toMatchObject({ ok: false });
    expect(
      parseToolPatch({ tool: 'get_plan_and_usage', enabled: true, extra: 1 })
    ).toMatchObject({ ok: false });
  });

  it('config grande demais é 400', () => {
    const r = parseToolPatch({
      tool: 'get_plan_and_usage',
      config: { blob: 'x'.repeat(PLATFORM_TOOL_CONFIG_MAX_CHARS) },
    });
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it('F4B-10: config com chave que parece credencial (em qualquer nível) é 400 key_not_accepted', () => {
    for (const config of [
      { api_key: 'sk-x' },
      { token_secret: 'x' },
      { nested: { password: 'x' } },
      { lista: [{ authorization_bearer: 'x' }] },
      { a: { b: { c: { secret: 'x' } } } },
    ]) {
      const r = parseToolPatch({ tool: 'get_plan_and_usage', config });
      expect(r, JSON.stringify(config)).toMatchObject({
        ok: false,
        status: 400,
        code: 'key_not_accepted',
      });
    }
  });

  it('F4B-10: config legítima (inclusive daily_token_budget-like) continua passando', () => {
    for (const config of [
      { limit: 5 },
      { max_tokens: 100, daily_token_budget: 5 },
      { nested: { days: 7 }, lista: [1, 2, { limit: 3 }] },
    ]) {
      expect(
        parseToolPatch({ tool: 'get_plan_and_usage', config })
      ).toMatchObject({ ok: true });
    }
  });

  it('aceita enabled e config', () => {
    expect(
      parseToolPatch({
        tool: 'get_channels_status',
        enabled: true,
        config: { limit: 5 },
      })
    ).toEqual({
      ok: true,
      data: {
        tool: 'get_channels_status',
        enabled: true,
        config: { limit: 5 },
      },
    });
  });
});

describe('updateAssistantTool', () => {
  it('faz upsert por tool e audita sem a configuração', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'upsert' && op.table === 'platform_assistant_tools'
        ? {
            data: {
              tool: 'get_channels_status',
              enabled: true,
              config: { token: 'valor-sensivel' },
              updated_at: 't',
            },
          }
        : { data: null }
    );
    const r = await updateAssistantTool(consoleAdminCtx(fake.db, OWNER), {
      tool: 'get_channels_status',
      enabled: true,
      config: { token: 'valor-sensivel' },
    });
    expect(r.ok).toBe(true);
    const up = fake
      .writes()
      .find((o) => o.table === 'platform_assistant_tools')!;
    expect(up.payload).toEqual({
      tool: 'get_channels_status',
      enabled: true,
      config: { token: 'valor-sensivel' },
    });
    const [audit] = fake.audits();
    expect(audit).toMatchObject({
      actor: 'console:dono@zap.com',
      action: 'assistant.tool.update',
      payload: {
        tool: 'get_channels_status',
        enabled: true,
        configChanged: true,
      },
    });
    expect(JSON.stringify(audit)).not.toContain('valor-sensivel');
  });

  it('falha do banco = 500 e nenhuma auditoria', async () => {
    const fake = makeFakeDb(() => ({ error: { message: 'x' } }));
    const r = await updateAssistantTool(consoleAdminCtx(fake.db, OWNER), {
      tool: 'get_plan_and_usage',
      enabled: true,
    });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(fake.audits()).toHaveLength(0);
  });
});
