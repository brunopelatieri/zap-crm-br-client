import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import ptBR from '../../../messages/pt-BR.json';
import {
  API_SCOPES,
  SCOPE_DESCRIPTIONS,
  SCOPE_GROUPS,
  hasScope,
  isApiScope,
  normalizeScopes,
  splitScope,
} from './scopes';

describe('API_SCOPES', () => {
  it('keeps the original eight scopes unchanged', () => {
    expect(API_SCOPES.slice(0, 8)).toEqual([
      'messages:send',
      'messages:read',
      'contacts:read',
      'contacts:write',
      'conversations:read',
      'broadcasts:send',
      'webhooks:manage',
      'ingest:write',
    ]);
  });

  it('adds the thirteen SPEC 090 §4.1 management scopes', () => {
    expect(API_SCOPES.slice(8)).toEqual([
      'account:read',
      'contacts:delete',
      'broadcasts:read',
      'broadcasts:write',
      'forms:read',
      'forms:write',
      'forms:delete',
      'automations:read',
      'automations:write',
      'flows:read',
      'flows:write',
      'agent:read',
      'agent:write',
    ]);
  });

  it('has no duplicates and every entry is <resource>:<action>', () => {
    expect(new Set(API_SCOPES).size).toBe(API_SCOPES.length);
    for (const s of API_SCOPES) expect(s).toMatch(/^[a-z]+:[a-z]+$/);
  });
});

describe('isApiScope', () => {
  it('accepts every declared scope', () => {
    for (const s of API_SCOPES) expect(isApiScope(s)).toBe(true);
  });

  it('rejects unknown strings and non-strings', () => {
    expect(isApiScope('messages:delete')).toBe(false);
    expect(isApiScope('')).toBe(false);
    expect(isApiScope(null)).toBe(false);
    expect(isApiScope(42)).toBe(false);
    // Near-misses of the new scopes must not slip through.
    expect(isApiScope('agents:write')).toBe(false);
    expect(isApiScope('flows:delete')).toBe(false);
    expect(isApiScope('Forms:read')).toBe(false);
  });
});

describe('normalizeScopes', () => {
  it('passes a valid list through, de-duplicated', () => {
    expect(
      normalizeScopes(['messages:send', 'messages:send', 'contacts:read'])
    ).toEqual(['messages:send', 'contacts:read']);
  });

  it('treats an empty array as valid (key with no scopes)', () => {
    expect(normalizeScopes([])).toEqual([]);
  });

  it('accepts the new management scopes', () => {
    expect(
      normalizeScopes(['contacts:delete', 'agent:write', 'contacts:delete'])
    ).toEqual(['contacts:delete', 'agent:write']);
  });

  it('returns null if any entry is not a known scope', () => {
    expect(normalizeScopes(['messages:send', 'bogus'])).toBeNull();
  });

  it('returns null for non-array input', () => {
    expect(normalizeScopes('messages:send')).toBeNull();
    expect(normalizeScopes(undefined)).toBeNull();
  });
});

describe('hasScope', () => {
  it('is true when the scope is present', () => {
    expect(hasScope(['messages:send', 'contacts:read'], 'contacts:read')).toBe(
      true
    );
  });

  it('is false when the scope is absent or the list is empty', () => {
    expect(hasScope(['messages:send'], 'contacts:read')).toBe(false);
    expect(hasScope([], 'messages:send')).toBe(false);
  });

  it('does not let a write scope imply delete (M-3)', () => {
    expect(hasScope(['contacts:write'], 'contacts:delete')).toBe(false);
    expect(hasScope(['forms:write'], 'forms:delete')).toBe(false);
  });

  it('does not let broadcasts:write imply launching', () => {
    expect(hasScope(['broadcasts:write'], 'broadcasts:send')).toBe(false);
  });

  it('a key minted with the original scopes gains no new one', () => {
    const legacy = [
      'messages:send',
      'messages:read',
      'contacts:read',
      'contacts:write',
      'conversations:read',
      'broadcasts:send',
      'webhooks:manage',
      'ingest:write',
    ];
    for (const s of API_SCOPES.slice(8)) {
      expect(hasScope(legacy, s)).toBe(false);
    }
  });
});

describe('SCOPE_DESCRIPTIONS', () => {
  it('has a description for every scope', () => {
    for (const s of API_SCOPES) {
      expect(SCOPE_DESCRIPTIONS[s]).toBeTruthy();
    }
  });
});

describe('SCOPE_GROUPS', () => {
  it('lists every scope exactly once', () => {
    const flat = SCOPE_GROUPS.flatMap((g) => g.scopes);
    expect(flat).toHaveLength(API_SCOPES.length);
    expect(new Set(flat)).toEqual(new Set(API_SCOPES));
  });

  it('puts each scope under its own resource', () => {
    for (const g of SCOPE_GROUPS) {
      for (const s of g.scopes) expect(splitScope(s).resource).toBe(g.resource);
    }
  });

  it('has no repeated resource', () => {
    const resources = SCOPE_GROUPS.map((g) => g.resource);
    expect(new Set(resources).size).toBe(resources.length);
  });
});

describe('splitScope', () => {
  it('splits resource and action', () => {
    expect(splitScope('automations:write')).toEqual({
      resource: 'automations',
      action: 'write',
    });
    expect(splitScope('webhooks:manage')).toEqual({
      resource: 'webhooks',
      action: 'manage',
    });
  });
});

describe('scope copy in the key-creation dialog', () => {
  // The dialog renders these keys dynamically, so typecheck and
  // i18n:check can't see a scope that was added without its copy.
  for (const [locale, dict] of [
    ['en', en],
    ['pt-BR', ptBR],
  ] as const) {
    it(`${locale} has a group label and a description for every scope`, () => {
      const apiKeys = dict.Settings.apiKeys as unknown as {
        scopeGroups: Record<string, string>;
        scopeDescriptions: Record<string, Record<string, string>>;
      };
      for (const g of SCOPE_GROUPS) {
        expect(apiKeys.scopeGroups[g.resource]).toBeTruthy();
        for (const s of g.scopes) {
          const { resource, action } = splitScope(s);
          expect(apiKeys.scopeDescriptions[resource]?.[action]).toBeTruthy();
        }
      }
    });
  }
});
