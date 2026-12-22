import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

// SPEC 091 F4B-6: a matriz de `routes.test.ts` é escrita à mão, então uma
// rota (ou método) nova sem `platformRoute` não era pega. Este teste varre
// os `route.ts` de `/api/platform/v1/**` e exige que TODO método HTTP
// exportado seja `platformRoute(...)`, a única porta que roda
// `requirePlatformApiKey` antes de qualquer coisa. `HEAD` e
// `OPTIONS` não são exportados (F4B-9: o `OPTIONS` automático do Next
// responde antes da autenticação; ver a decisão registrada na revisão).

const ROOT = join(process.cwd(), 'src', 'app', 'api', 'platform', 'v1');

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
// PUT existe em `accounts/{id}/plan` e `billing/period-end` (já guardado).
const ALLOWED_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routeFiles(full));
    else if (name === 'route.ts' || name === 'route.tsx') out.push(full);
  }
  return out;
}

/** Nome de cada método HTTP exportado e se a exportação é `platformRoute(...)`. */
export function exportedHandlers(
  src: string
): { method: string; guarded: boolean }[] {
  const out: { method: string; guarded: boolean }[] = [];
  const re = new RegExp(
    `export\\s+(?:async\\s+)?function\\s+(${METHODS.join('|')})\\b|` +
      `export\\s+(?:const|let|var)\\s+(${METHODS.join('|')})\\b\\s*(?::[^=]+)?=\\s*(platformRoute(?:<[^>]*>)?\\s*\\()?`,
    'g'
  );
  for (const m of src.matchAll(re)) {
    out.push({ method: (m[1] ?? m[2])!, guarded: !!m[3] });
  }
  // `export { GET, POST }` / `export { X as GET }`: nunca guardado.
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()!
        .trim();
      if (METHODS.includes(name)) out.push({ method: name, guarded: false });
    }
  }
  return out;
}

const posix = (p: string) => p.split(/[\\/]/).join('/');

describe('F4B-6: todo método exportado de /api/platform/v1 é platformRoute', () => {
  const files = routeFiles(ROOT);

  it('encontra as rotas (o teste não passa vazio)', () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
  });

  it.each(files.map((f) => [posix(relative(ROOT, f)), f]))(
    '%s',
    (_rel, file) => {
      const handlers = exportedHandlers(readFileSync(file, 'utf8'));
      expect(handlers.length).toBeGreaterThan(0);
      for (const h of handlers) {
        expect(ALLOWED_METHODS, `${h.method} não deve ser exportado`).toContain(
          h.method
        );
        expect(h.guarded, `${h.method} precisa ser platformRoute(...)`).toBe(
          true
        );
      }
    }
  );
});

describe('o detector de exportações', () => {
  it('reconhece platformRoute, com e sem tipo genérico', () => {
    expect(
      exportedHandlers(
        "export const GET = platformRoute('platform:read', async () => x);\n" +
          "export const PATCH = platformRoute<Params>(\n  'platform:assistant:content',\n  async () => x\n);"
      )
    ).toEqual([
      { method: 'GET', guarded: true },
      { method: 'PATCH', guarded: true },
    ]);
  });

  it('pega função solta, const sem platformRoute, reexportação e métodos extras', () => {
    expect(exportedHandlers('export async function POST(req) {}')).toEqual([
      { method: 'POST', guarded: false },
    ]);
    expect(exportedHandlers('export const GET = async (req) => x;')).toEqual([
      { method: 'GET', guarded: false },
    ]);
    expect(exportedHandlers('export { handler as PUT, GET };')).toEqual([
      { method: 'PUT', guarded: false },
      { method: 'GET', guarded: false },
    ]);
    expect(
      exportedHandlers(
        "export const OPTIONS = platformRoute('platform:read', h);"
      )
    ).toEqual([{ method: 'OPTIONS', guarded: true }]);
  });

  it('não confunde outras exportações com método HTTP', () => {
    expect(
      exportedHandlers(
        'export const maxDuration = 300;\nexport const dynamic = "force-dynamic";'
      )
    ).toEqual([]);
  });
});
