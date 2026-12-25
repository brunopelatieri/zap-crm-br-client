import { describe, expect, it } from 'vitest';

import { parseScreenContext, SCREEN_ROUTES } from './catalog';
import { createScreenRegistry, screenRouteOf } from './client';

const ID = '0b0f8a4e-5a0e-4d52-9a55-2f4f9f0c9a11';

describe('screenRouteOf', () => {
  it('acha cada rota do catálogo a partir de um caminho real', () => {
    for (const route of SCREEN_ROUTES) {
      expect(screenRouteOf(route.replace(/\[\w+\]/g, ID))).toBe(route);
    }
  });

  it('rota sem parâmetro ganha da que tem', () => {
    expect(screenRouteOf('/broadcasts/new')).toBe('/broadcasts/new');
    expect(screenRouteOf('/automations/new')).toBe('/automations/new');
  });

  it('barra no fim não muda; fora do catálogo é null', () => {
    expect(screenRouteOf('/contacts/')).toBe('/contacts');
    for (const path of ['/', '/admin', '/flows/a/b/c', '/broadcasts/a/x']) {
      expect(screenRouteOf(path)).toBeNull();
    }
  });
});

describe('createScreenRegistry', () => {
  it('sem declaração vale shell, com a rota padrão e sem o id', () => {
    const payload = createScreenRegistry().payload({
      pathname: `/forms/${ID}/respostas`,
      settingsSection: 'overview',
    });
    expect(payload).toEqual({
      module: 'shell',
      route: '/forms/[id]/respostas',
    });
  });

  it('em Configurações, a seção entra como fato', () => {
    const payload = createScreenRegistry().payload({
      pathname: '/settings',
      settingsSection: 'members',
    });
    expect(payload).toEqual({
      module: 'shell',
      route: '/settings',
      facts: { settings_section: 'members' },
    });
    expect(parseScreenContext(payload)?.facts).toEqual({
      settings_section: 'members',
    });
  });

  it('fora do catálogo não há tela', () => {
    const registry = createScreenRegistry();
    registry.declare({ module: 'flow' });
    expect(registry.payload({ pathname: '/admin' })).toBeNull();
  });

  it('omite fato e referência ausentes e mantém falso e zero', () => {
    const registry = createScreenRegistry();
    registry.declare({
      module: 'broadcast',
      facts: {
        failed: 0,
        has_schedule: false,
        top_error: null,
        mode: undefined,
      },
      refs: { broadcast_id: null },
    });
    expect(registry.payload({ pathname: `/broadcasts/${ID}` })).toEqual({
      module: 'broadcast',
      route: '/broadcasts/[id]',
      facts: { failed: 0, has_schedule: false },
    });
  });

  it('a última declarada vale; ao sair, volta a anterior', () => {
    const registry = createScreenRegistry();
    const at = () => registry.payload({ pathname: '/settings' })?.module;
    const first = registry.declare({ module: 'channels' });
    const second = registry.declare({ module: 'templates' });
    expect(at()).toBe('templates');
    second();
    expect(at()).toBe('channels');
    first();
    expect(at()).toBe('shell');
  });

  it('alteração não salva vale até a última tela desfazer', () => {
    const registry = createScreenRegistry();
    expect(registry.hasUnsaved()).toBe(false);
    const a = registry.markUnsaved();
    const b = registry.markUnsaved();
    a();
    a();
    expect(registry.hasUnsaved()).toBe(true);
    b();
    expect(registry.hasUnsaved()).toBe(false);
  });
});
