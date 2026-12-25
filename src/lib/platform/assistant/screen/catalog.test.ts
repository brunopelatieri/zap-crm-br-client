import { describe, expect, it } from 'vitest';

import {
  SCREEN_CATALOG,
  SCREEN_MAX_BYTES,
  SCREEN_MODULES,
  SCREEN_ROUTES,
  parseScreenContext,
  screenBlock,
  type FactSpec,
} from './catalog';

const ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const FACTS = SCREEN_MODULES.flatMap((module) =>
  Object.entries(SCREEN_CATALOG[module].facts).map(
    ([key, spec]) => [module, key, spec] as [typeof module, string, FactSpec]
  )
);

const one = (module: string, facts: Record<string, unknown>) =>
  parseScreenContext({ module, route: '/dashboard', facts });

const good = (spec: FactSpec) =>
  spec.type === 'enum' ? spec.values[0] : spec.type === 'int' ? 3 : true;

describe('catálogo de tela: cada fato de cada módulo', () => {
  it.each(FACTS)('%s.%s aceita o valor do catálogo', (module, key, spec) => {
    expect(one(module, { [key]: good(spec) })?.facts).toEqual({
      [key]: good(spec),
    });
  });

  it.each(FACTS)('%s.%s recusa o que está fora dele', (module, key, spec) => {
    const bad: unknown[] = [
      'Maria Souza, +55 11 98765-4321',
      '',
      null,
      {},
      [good(spec)],
      { toString: () => String(good(spec)) },
      ...(spec.type === 'enum' ? [0, true, `${spec.values[0]} `] : []),
      ...(spec.type === 'int' ? [-1, 1.5, NaN, Infinity, '3', true] : []),
      ...(spec.type === 'bool' ? [0, 1, 'true'] : []),
    ];
    for (const value of bad) {
      expect(one(module, { [key]: value })?.facts, String(value)).toEqual({});
    }
  });

  it('só há enumeração de códigos, inteiro com teto e booleano', () => {
    for (const [, key, spec] of FACTS) {
      if (spec.type === 'enum') {
        expect(spec.values.length, key).toBeGreaterThan(0);
        for (const v of spec.values) expect(v).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
      }
      if (spec.type === 'int') expect(spec.max, key).toBeGreaterThan(0);
    }
  });

  it('o nome do módulo cabe no CHECK de `screen_module` (128)', () => {
    for (const m of SCREEN_MODULES)
      expect(m).toMatch(/^[a-z][a-z0-9_-]{0,39}$/);
  });
});

describe('parseScreenContext', () => {
  it('monta só com o que conhece; o resto some', () => {
    expect(
      parseScreenContext({
        module: 'broadcast',
        route: '/broadcasts/[id]',
        facts: {
          status: 'failed',
          failed: 37,
          name: 'Black Friday',
          __proto__: { total: 9 },
        },
        refs: { broadcast_id: ID.toUpperCase(), contact_id: ID },
        extra: 'x',
      })
    ).toEqual({
      module: 'broadcast',
      route: '/broadcasts/[id]',
      facts: { status: 'failed', failed: 37 },
      refs: { broadcast_id: ID },
    });
  });

  it('inteiro acima do teto vale o teto (D-8)', () => {
    expect(one('broadcast', { total: 5_000_000 })?.facts).toEqual({
      total: 1_000_000,
    });
  });

  it('referência: só uuid e só a do próprio módulo', () => {
    const refs = (module: string, value: unknown) =>
      parseScreenContext({ module, route: '/broadcasts', refs: value })?.refs;
    expect(refs('broadcast', { broadcast_id: 'x' })).toEqual({});
    expect(refs('broadcast', { flow_id: ID })).toEqual({});
    expect(refs('shell', { broadcast_id: ID })).toEqual({});
    expect(refs('flow', { flow_id: ID })).toEqual({ flow_id: ID });
  });

  it('sem módulo, rota ou formato conhecidos = null', () => {
    const ok = { module: 'shell', route: '/inbox' };
    expect(parseScreenContext(ok)).not.toBeNull();
    for (const raw of [
      undefined,
      null,
      'shell',
      [ok],
      { ...ok, module: 'inbox' },
      { ...ok, module: 'constructor' },
      { ...ok, route: `/broadcasts/${ID}` },
      { ...ok, route: '/inbox?c=1' },
      { route: '/inbox' },
      { module: 'shell' },
    ]) {
      expect(parseScreenContext(raw)).toBeNull();
    }
  });

  it('grande demais ou aninhado demais = null, sem lançar', () => {
    const base = { module: 'shell', route: '/inbox' };
    expect(
      parseScreenContext({ ...base, x: 'é'.repeat(SCREEN_MAX_BYTES / 2) })
    ).toBeNull();
    let deep: unknown = 1;
    for (let i = 0; i < 50_000; i++) deep = [deep];
    expect(parseScreenContext({ ...base, x: deep })).toBeNull();
  });
});

describe('screenBlock', () => {
  const screen = parseScreenContext({
    module: 'broadcast',
    route: '/broadcasts/[id]',
    facts: { status: 'failed', total: 1_000_000, has_schedule: false },
    refs: { broadcast_id: ID },
  })!;

  it('fatos em palavras do catálogo; a referência nunca aparece', () => {
    const text = screenBlock(screen, {
      itemTool: 'get_recent_broadcast_failures',
    });
    expect(text).toContain(
      'module broadcast; page /broadcasts/[id]; status failed; total 1000000 or more; has_schedule no.'
    );
    expect(text).toContain('get_recent_broadcast_failures');
    expect(text).not.toContain(ID);
  });

  it('sem diagnóstico ou sem registro aberto, não promete `on_screen`', () => {
    expect(screenBlock(screen)).not.toContain('on_screen');
    expect(
      screenBlock({ ...screen, refs: {} }, { itemTool: 'get_flow_status' })
    ).not.toContain('on_screen');
  });
});

describe('rotas', () => {
  it('são as páginas do painel que existem', async () => {
    const { globSync } = await import('node:fs');
    const pages = globSync('src/app/(dashboard)/**/page.tsx').map((p) =>
      p
        .replace(/\\/g, '/')
        .replace('src/app/(dashboard)', '')
        .replace('/page.tsx', '')
    );
    expect([...SCREEN_ROUTES].sort()).toEqual(pages.sort());
  });
});
