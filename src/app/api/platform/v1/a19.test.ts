import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

// SPEC 091 A-19 (ratificada): excluir conta, usuário ou membro NUNCA entra
// na API de plataforma. Este teste varre os `route.ts` de
// `/api/platform/v1/**` e falha se algum exportar `DELETE`, ou se surgir
// uma árvore `users/` ou `members/` com escrita. Se este teste quebrar,
// a correção é remover a rota, não ajustar o teste.
//
// ÚNICA exceção (SPEC 091 F4b): `DELETE` de DOCUMENTO da base do assistente,
// em `assistant/knowledge/documents/[id]/route.ts`. Apaga só o documento e
// seus trechos; não alcança conta, usuário nem membro. Qualquer outro
// `DELETE` continua proibido, e a exceção é exatamente esse arquivo.

const ROOT = join(process.cwd(), 'src', 'app', 'api', 'platform', 'v1');

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routeFiles(full));
    else if (name === 'route.ts' || name === 'route.tsx') out.push(full);
  }
  return out;
}

/** Caminho (relativo, com `/`) da única rota que pode exportar `DELETE`. */
const DELETE_ALLOWED = 'assistant/knowledge/documents/[id]/route.ts';

const posix = (rel: string) => rel.split(/[\\/]/).join('/');

const DELETE_EXPORT =
  /export\s+(?:async\s+)?(?:function\s+DELETE\b|(?:const|let|var)\s+DELETE\b)|export\s*\{[^}]*\bDELETE\b[^}]*\}/;

describe('A-19: nenhuma exclusão na API de plataforma', () => {
  const files = routeFiles(ROOT);

  it('encontra as rotas (o teste não passa vazio)', () => {
    expect(files.length).toBeGreaterThanOrEqual(12);
  });

  it.each(
    files
      .filter((f) => posix(relative(ROOT, f)) !== DELETE_ALLOWED)
      .map((f) => [relative(ROOT, f), f])
  )('%s não exporta DELETE', (_rel, file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(DELETE_EXPORT);
  });

  it('o DELETE de documento existe e é o único (e mora sob assistant/knowledge/documents)', () => {
    const withDelete = files
      .filter((f) => DELETE_EXPORT.test(readFileSync(f, 'utf8')))
      .map((f) => posix(relative(ROOT, f)));
    expect(withDelete).toEqual([DELETE_ALLOWED]);
  });

  it('o DELETE de documento não referencia conta, usuário nem membro', () => {
    const src = readFileSync(join(ROOT, ...DELETE_ALLOWED.split('/')), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    expect(src).not.toMatch(/accounts?\b|auth\.admin|deleteUser|members?\b/i);
  });

  it('não existe rota de usuário nem de membro', () => {
    const offending = files
      .map((f) => relative(ROOT, f).split(/[\\/]/))
      .filter((parts) =>
        parts.some((p) => /^(users?|members?|profiles?)$/.test(p))
      );
    expect(offending).toEqual([]);
  });

  it('nenhum segmento de rota sugere exclusão', () => {
    const offending = files.filter((f) =>
      /[\\/](delete|remove|destroy|purge|erase)[\\/]/i.test(relative(ROOT, f))
    );
    expect(offending).toEqual([]);
  });

  it('o detector pega as formas de exportar DELETE', () => {
    expect('export async function DELETE(req) {}').toMatch(DELETE_EXPORT);
    expect("export const DELETE = platformRoute('x', h);").toMatch(
      DELETE_EXPORT
    );
    expect('export { handler as DELETE };').toMatch(DELETE_EXPORT);
    expect('export const GET = x; // no DELETE here').not.toMatch(
      DELETE_EXPORT
    );
  });
});
