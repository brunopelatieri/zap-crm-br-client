// ============================================================
// manifest.json (pacote .mcpb) × config.ts — SPEC 091 F4a/F4b.
//
// O Claude Desktop monta o ambiente do servidor a partir de
// `server.mcp_config.env`, trocando `${user_config.<campo>}` pelo que a
// pessoa preencheu. Estes testes garantem que o manifesto e o
// `loadConfig` falam das mesmas variáveis e que o pacote nasce seguro:
// chave sensível sem valor padrão, escritas desligadas por padrão,
// e a chave de plataforma só com https.
// ============================================================

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig, type Env } from './config.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface UserConfigField {
  type: string;
  title: string;
  description: string;
  required?: boolean;
  sensitive?: boolean;
  default?: unknown;
}

interface Manifest {
  version: string;
  description: string;
  long_description: string;
  server: { mcp_config: { env: Record<string, string> } };
  user_config: Record<string, UserConfigField>;
}

const manifest: Manifest = JSON.parse(
  readFileSync(join(root, 'manifest.json'), 'utf8')
);
const configSource = readFileSync(join(root, 'src', 'config.ts'), 'utf8');

const TEMPLATE = /^\$\{user_config\.([a-z0-9_]+)\}$/;
const envMap = manifest.server.mcp_config.env;

/** Every ZAPCRM_* variable config.ts reads through readVar / readZapcrmOnly. */
function variablesReadByConfig(): Set<string> {
  const names = new Set<string>();
  for (const m of configSource.matchAll(
    /(?:readVar|readZapcrmOnly)\(\s*env,\s*'([A-Z_]+)'\s*\)/g
  )) {
    names.add(`ZAPCRM_${m[1]}`);
  }
  return names;
}

/** The variable each user_config field feeds, per the manifest's env block. */
function variableOfField(field: string): string | undefined {
  return Object.entries(envMap).find(
    ([, value]) => TEMPLATE.exec(value)?.[1] === field
  )?.[0];
}

/**
 * The environment a host builds: a filled field becomes its value; a
 * field left blank stays as the unresolved `${user_config.x}` template
 * (what a host that skips an optional field may hand over).
 */
function hostEnv(filled: Record<string, string>): Env {
  const env: Env = {};
  for (const [name, template] of Object.entries(envMap)) {
    const field = TEMPLATE.exec(template)?.[1] ?? '';
    env[name] = field in filled ? filled[field] : template;
  }
  return env;
}

/** The defaults a host applies to a fresh install. */
function defaultsOf(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [field, spec] of Object.entries(manifest.user_config)) {
    if (spec.default !== undefined) out[field] = String(spec.default);
  }
  return out;
}

describe('manifest.json × config.ts', () => {
  it('every env entry points at a user_config field that exists', () => {
    for (const [name, template] of Object.entries(envMap)) {
      const field = TEMPLATE.exec(template)?.[1];
      expect(
        field,
        `${name} must be a \${user_config.x} template`
      ).toBeDefined();
      expect(
        manifest.user_config,
        `${name} points at a missing field`
      ).toHaveProperty(field!);
    }
  });

  it('every user_config field feeds exactly one variable', () => {
    for (const field of Object.keys(manifest.user_config)) {
      const feeding = Object.values(envMap).filter(
        (t) => TEMPLATE.exec(t)?.[1] === field
      );
      expect(feeding, `field "${field}"`).toHaveLength(1);
    }
  });

  it('every variable of the manifest is one that config.ts really reads', () => {
    const read = variablesReadByConfig();
    for (const name of Object.keys(envMap)) {
      expect(read, `${name} is not read by src/config.ts`).toContain(name);
    }
  });

  it('exposes the platform toolset: URL, key and the writes switch', () => {
    expect(variableOfField('base_url')).toBe('ZAPCRM_BASE_URL');
    expect(variableOfField('platform_key')).toBe('ZAPCRM_PLATFORM_KEY');
    expect(variableOfField('platform_enable_writes')).toBe(
      'ZAPCRM_PLATFORM_ENABLE_WRITES'
    );
  });

  it('keeps package.json, server.json and manifest.json on one version', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const server = JSON.parse(readFileSync(join(root, 'server.json'), 'utf8'));
    expect(manifest.version).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
  });
});

describe('manifest.json — safe defaults', () => {
  it('marks every key as sensitive, never with a default value', () => {
    const keyFields = Object.keys(manifest.user_config).filter((field) =>
      /_KEY$/.test(variableOfField(field) ?? '')
    );
    expect(keyFields).toEqual(
      expect.arrayContaining(['api_key', 'platform_key'])
    );
    for (const field of keyFields) {
      const spec = manifest.user_config[field];
      expect(spec.sensitive, `${field} must be sensitive`).toBe(true);
      expect(spec).not.toHaveProperty('default');
    }
  });

  it('declares no default on any field that holds a credential or a URL', () => {
    for (const field of ['api_key', 'platform_key', 'base_url']) {
      expect(manifest.user_config[field]).not.toHaveProperty('default');
    }
  });

  it('turns every ENABLE_* switch off by default, writes included', () => {
    const switches = Object.entries(envMap).filter(([name]) =>
      /ENABLE_/.test(name)
    );
    expect(switches.map(([name]) => name)).toContain(
      'ZAPCRM_PLATFORM_ENABLE_WRITES'
    );
    for (const [name, template] of switches) {
      const field = TEMPLATE.exec(template)![1];
      const spec = manifest.user_config[field];
      expect(spec.type, `${name}`).toBe('boolean');
      expect(spec.default, `${name} must default to false`).toBe(false);
      expect(spec.required ?? false, `${name} must not be required`).toBe(
        false
      );
    }
  });

  it('a fresh install with only the URL and a platform key is read-only', () => {
    const config = loadConfig(
      hostEnv({
        ...defaultsOf(),
        base_url: 'https://crm.exemplo.com.br',
        platform_key: 'zapcrm_platform_exemplo',
      })
    );
    expect(config.platform?.enableWrites).toBe(false);
    expect(config.optIns).toEqual({
      writes: false,
      config: false,
      deletes: false,
      broadcasts: false,
    });
  });

  it('a fresh install with only an account key has no platform toolset', () => {
    const config = loadConfig(
      hostEnv({
        ...defaultsOf(),
        base_url: 'https://crm.exemplo.com.br',
        api_key: 'wacrm_live_exemplo',
      })
    );
    expect(config.platform).toBeUndefined();
  });

  it('turning the platform switch on is what registers platform writes', () => {
    const config = loadConfig(
      hostEnv({
        ...defaultsOf(),
        base_url: 'https://crm.exemplo.com.br',
        platform_key: 'zapcrm_platform_exemplo',
        platform_enable_writes: 'true',
      })
    );
    expect(config.platform?.enableWrites).toBe(true);
    // The account opt-ins stay off: the platform switch does not turn them on.
    expect(config.optIns.writes).toBe(false);
  });

  it('the platform key still requires https once the host fills the URL', () => {
    expect(() =>
      loadConfig(
        hostEnv({
          ...defaultsOf(),
          base_url: 'http://crm.exemplo.com.br',
          platform_key: 'zapcrm_platform_exemplo',
        })
      )
    ).toThrow(/https/);
  });
});

describe('manifest.json — help text', () => {
  const platformScopes = [
    'platform:read',
    'platform:accounts:write',
    'platform:assistant:read',
    'platform:assistant:content',
    'platform:assistant:config',
  ];
  const text = (field: string): string =>
    `${manifest.user_config[field].title} ${manifest.user_config[field].description}`;
  const everything = JSON.stringify(manifest);

  it('names the five current platform scopes on the platform key', () => {
    for (const scope of platformScopes) {
      expect(text('platform_key'), scope).toContain(scope);
    }
  });

  it('never cites the retired platform:assistant:write scope', () => {
    expect(everything).not.toContain('platform:assistant:write');
  });

  it('says in PT-BR and in English that platform writes want a separate entry', () => {
    const writes = text('platform_enable_writes');
    expect(writes).toMatch(/entrada separada/i);
    expect(writes).toMatch(/separate entry/i);
    expect(writes).toMatch(/backup/i);
  });

  it('says confirm is a cooperation lock, not a security barrier', () => {
    const writes = text('platform_enable_writes');
    expect(writes).toMatch(/trava de cooperação/i);
    expect(writes).toMatch(/not a security barrier/i);
  });

  it('asks for https on the platform key and tells the two entries apart', () => {
    expect(text('platform_key')).toMatch(/https/);
    expect(manifest.long_description).toMatch(/plataforma/i);
    expect(manifest.long_description).toMatch(/platform/i);
  });

  it('says the platform toolset is not picked through "Conjuntos de ferramentas"', () => {
    expect(text('toolsets')).toMatch(/plataforma|platform/i);
  });
});
