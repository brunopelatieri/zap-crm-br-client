import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { parseToolsets, RESOURCE_TOOLSETS } from './toolsets.js';
import { ALL_TOOLS } from './tools/index.js';
import { VERSION } from './version.js';

const readJson = (file: string) =>
  JSON.parse(
    readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  ) as Record<string, unknown> & {
    version: string;
    name: string;
  };

const BASE = { ZAPCRM_BASE_URL: 'https://crm.test/', ZAPCRM_API_KEY: 'k' };

describe('loadConfig', () => {
  it('defaults to core and no opt-in', () => {
    const config = loadConfig(BASE);
    expect(config.baseUrl).toBe('https://crm.test');
    expect([...config.toolsets]).toEqual(['core']);
    expect(config.optIns).toEqual({
      writes: false,
      config: false,
      deletes: false,
      broadcasts: false,
    });
  });

  it('reads the four ZAPCRM_ENABLE_* opt-ins independently', () => {
    const config = loadConfig({
      ...BASE,
      ZAPCRM_ENABLE_CONFIG: 'true',
      ZAPCRM_ENABLE_DELETES: '1',
    });
    expect(config.optIns).toEqual({
      writes: false,
      config: true,
      deletes: true,
      broadcasts: false,
    });
  });

  it('accepts the upstream WACRM_* names as synonyms', () => {
    const config = loadConfig({
      WACRM_BASE_URL: 'https://old.test',
      WACRM_API_KEY: 'old',
      WACRM_ENABLE_WRITES: 'true',
      WACRM_ENABLE_BROADCASTS: 'yes',
      WACRM_TOOLSETS: 'forms',
    });
    expect(config.baseUrl).toBe('https://old.test');
    expect(config.apiKey).toBe('old');
    expect(config.optIns.writes).toBe(true);
    expect(config.optIns.broadcasts).toBe(true);
    expect([...config.toolsets].sort()).toEqual(['core', 'forms']);
  });

  it('prefers ZAPCRM_* when both names are set', () => {
    const config = loadConfig({
      ...BASE,
      WACRM_BASE_URL: 'https://old.test',
      ZAPCRM_ENABLE_WRITES: 'false',
      WACRM_ENABLE_WRITES: 'true',
    });
    expect(config.baseUrl).toBe('https://crm.test');
    expect(config.optIns.writes).toBe(false);
  });

  it('a present ZAPCRM_* decides even when blank or unresolved', () => {
    for (const blank of ['', '  ', '${user_config.enable_writes}']) {
      const config = loadConfig({
        ...BASE,
        ZAPCRM_ENABLE_WRITES: blank,
        WACRM_ENABLE_WRITES: 'true',
      });
      expect(config.optIns.writes, JSON.stringify(blank)).toBe(false);
    }
  });

  it('treats blank and unresolved ${...} values as unset', () => {
    const config = loadConfig({
      ...BASE,
      ZAPCRM_TOOLSETS: '${user_config.toolsets}',
      ZAPCRM_ENABLE_WRITES: '${user_config.enable_writes}',
      ZAPCRM_ENABLE_DELETES: '  ',
    });
    expect([...config.toolsets]).toEqual(['core']);
    expect(config.optIns.writes).toBe(false);
    expect(config.optIns.deletes).toBe(false);
    expect(() =>
      loadConfig({
        ZAPCRM_BASE_URL: '${user_config.base_url}',
        ZAPCRM_API_KEY: 'k',
      })
    ).toThrow(/ZAPCRM_BASE_URL/);
  });

  it('reads ZAPCRM_TIMEOUT_MS (WACRM_TIMEOUT_MS as synonym), 30 s by default', () => {
    expect(loadConfig(BASE).timeoutMs).toBe(30_000);
    expect(loadConfig({ ...BASE, ZAPCRM_TIMEOUT_MS: '45000' }).timeoutMs).toBe(
      45_000
    );
    expect(loadConfig({ ...BASE, WACRM_TIMEOUT_MS: '5000' }).timeoutMs).toBe(
      5_000
    );
    expect(
      loadConfig({ ...BASE, ZAPCRM_TIMEOUT_MS: '30000.0' }).timeoutMs
    ).toBe(30_000);
    expect(
      loadConfig({
        ...BASE,
        ZAPCRM_TIMEOUT_MS: '${user_config.timeout_ms}',
        WACRM_TIMEOUT_MS: '5000',
      }).timeoutMs
    ).toBe(30_000);
    for (const bad of ['abc', '10s', '-1', '999', '600001', '1.5', '1e4']) {
      expect(
        () => loadConfig({ ...BASE, ZAPCRM_TIMEOUT_MS: bad }),
        bad
      ).toThrow(/ZAPCRM_TIMEOUT_MS/);
    }
  });

  it('does not tie broadcasts to writes (opt-ins are independent)', () => {
    expect(() =>
      loadConfig({ ...BASE, ZAPCRM_ENABLE_BROADCASTS: 'true' })
    ).not.toThrow();
  });

  it('requires URL and key, and an http(s) URL', () => {
    expect(() => loadConfig({})).toThrow(/ZAPCRM_BASE_URL, ZAPCRM_API_KEY/);
    expect(() =>
      loadConfig({ ZAPCRM_BASE_URL: 'crm.test', ZAPCRM_API_KEY: 'k' })
    ).toThrow(/http/);
  });

  describe('S-6: platform key never over plain http to another host', () => {
    const KEY = 'zapcrm_platform_' + 'a'.repeat(43);

    it('refuses http:// with the platform key on a remote host', () => {
      for (const url of [
        'http://crm.example.com',
        'http://10.0.0.5:3000',
        'http://localhost.evil.com',
        'http://127.0.0.1.nip.io',
      ]) {
        expect(() =>
          loadConfig({ ZAPCRM_BASE_URL: url, ZAPCRM_PLATFORM_KEY: KEY })
        ).toThrow(/requires an https/);
      }
      // Esquema em maiúsculas já cai na checagem de formato (nunca passa).
      expect(() =>
        loadConfig({
          ZAPCRM_BASE_URL: 'HTTP://crm.example.com',
          ZAPCRM_PLATFORM_KEY: KEY,
        })
      ).toThrow();
    });

    it('accepts https, and http only for loopback', () => {
      for (const url of [
        'https://crm.example.com',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://[::1]:3000',
      ]) {
        expect(() =>
          loadConfig({ ZAPCRM_BASE_URL: url, ZAPCRM_PLATFORM_KEY: KEY })
        ).not.toThrow();
      }
    });

    it('the account key alone keeps accepting http (SPEC 090)', () => {
      expect(() =>
        loadConfig({
          ZAPCRM_BASE_URL: 'http://crm.example.com',
          ZAPCRM_API_KEY: 'k',
        })
      ).not.toThrow();
    });

    it('the error never echoes the key', () => {
      try {
        loadConfig({
          ZAPCRM_BASE_URL: 'http://crm.example.com',
          ZAPCRM_PLATFORM_KEY: KEY,
        });
      } catch (err) {
        expect((err as Error).message).not.toContain(KEY);
      }
    });
  });
});

describe('parseToolsets', () => {
  it('always includes core; all expands to every toolset', () => {
    expect([...parseToolsets('')]).toEqual(['core']);
    expect([...parseToolsets(' Contacts , FLOWS,, ')].sort()).toEqual([
      'contacts',
      'core',
      'flows',
    ]);
    expect([...parseToolsets('all')].sort()).toEqual(
      [...RESOURCE_TOOLSETS].sort()
    );
  });

  it('rejects an unknown toolset instead of silently ignoring it', () => {
    expect(() => parseToolsets('contacts,form')).toThrow(
      /Unknown toolset.*form/
    );
  });
});

describe('package metadata (M-14, M-15)', () => {
  const pkg = readJson('package.json') as ReturnType<typeof readJson> & {
    mcpName: string;
    bin: Record<string, string>;
  };
  const server = readJson('server.json') as ReturnType<typeof readJson> & {
    packages: { identifier: string; version: string }[];
  };
  const manifest = readJson('manifest.json') as ReturnType<typeof readJson> & {
    server: {
      entry_point: string;
      mcp_config: { env: Record<string, string> };
    };
    tools: { name: string }[];
    user_config: Record<string, { type: string; sensitive?: boolean }>;
  };

  it('VERSION comes from package.json and every manifest agrees', () => {
    expect(VERSION).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages[0].version).toBe(pkg.version);
    expect(manifest.version).toBe(pkg.version);
  });

  it('carries the fork names', () => {
    expect(pkg.name).toBe('zap-crm-br-mcp');
    expect(pkg.bin).toEqual({ 'zap-crm-br-mcp': './dist/index.js' });
    expect(pkg.mcpName).toBe('io.github.brunopelatieri/zap-crm-br-mcp');
    expect(server.name).toBe(pkg.mcpName);
    expect(server.packages[0].identifier).toBe(pkg.name);
    expect(manifest.name).toBe(pkg.name);
  });

  it('the .mcpb manifest asks for URL and key, the key as sensitive', () => {
    expect(manifest.server.entry_point).toBe('dist/index.js');
    expect(manifest.user_config.base_url.type).toBe('string');
    expect(manifest.user_config.api_key.sensitive).toBe(true);
    expect(manifest.user_config.base_url.sensitive).toBeFalsy();
    // Every env var it sets is one loadConfig understands.
    for (const name of Object.keys(manifest.server.mcp_config.env)) {
      expect(name).toMatch(
        /^ZAPCRM_(BASE_URL|API_KEY|PLATFORM_KEY|TOOLSETS|TIMEOUT_MS|(PLATFORM_)?ENABLE_(WRITES|CONFIG|DELETES|BROADCASTS))$/
      );
    }
  });

  it('the .mcpb manifest lists exactly the core tools', () => {
    expect(manifest.tools.map((t) => t.name).sort()).toEqual(
      ALL_TOOLS.filter((t) => t.toolsets.includes('core'))
        .map((t) => t.name)
        .sort()
    );
  });
});
