import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// O seed do assistente por plano é SQL (supabase/setup/), fora do alcance do
// vitest. Estes testes leem os arquivos e travam as decisões da revisão de
// 2026-12-22: o Grátis fica FORA do seed (cadastro anônimo; no `vn`
// `self_service_enabled = true` e `default_plan_code = 'free'`) e o seed não
// sobrescreve valor existente sem aviso nem perde o valor anterior.

const ROOT = path.resolve(__dirname, '../../../..');
const read = (rel: string): string | null => {
  const p = path.join(ROOT, rel);
  return existsSync(p) ? readFileSync(p, 'utf-8') : null;
};

const SEED = read('supabase/setup/plans-seed-assistente.sql');
const VERIFY = read('scripts/verify-seed-assistente.sql');
const SEED_DOC = read('docs/seed-assistente-planos.md');
const ROTEIRO = read('docs/roteiro-configuracao-assistente.md');

/** Planos-alvo (linhas `('code', n)` não comentadas do bloco VALUES). */
function targets(sql: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const line of sql.split('\n')) {
    const m = /^\s*\('([a-z_]+)',\s*(\d+)\)/.exec(line);
    if (m) out.push([m[1], Number(m[2])]);
  }
  return out;
}

describe('seed do assistente por plano', () => {
  it.skipIf(!SEED || !VERIFY)(
    'não inclui o plano Grátis (free) nem no seed nem no ensaio',
    () => {
      const seed = targets(SEED!);
      const verify = targets(VERIFY!);
      expect(seed.length).toBeGreaterThan(0);
      expect(seed.map(([c]) => c)).not.toContain('free');
      expect(verify.map(([c]) => c)).not.toContain('free');
    }
  );

  it.skipIf(!SEED || !VERIFY)('a lista do seed é idêntica à do ensaio', () => {
    expect(targets(VERIFY!)).toEqual(targets(SEED!));
  });

  it.skipIf(!SEED)(
    'avisa no cabeçalho que liberar o Grátis libera cadastros anônimos',
    () => {
      const header = SEED!.split('\nDO $$')[0];
      expect(header).toMatch(/Gr[aá]tis/);
      expect(header).toMatch(/cadastros? an[oô]nimos?/i);
      expect(header).toMatch(/teto|or[cç]amento/i);
    }
  );

  it.skipIf(!SEED)('mantém a trava, a foto e o FOR UPDATE', () => {
    expect(SEED!).toContain('v_confirmo_etapa_9 boolean := false');
    expect(SEED!).toContain('SEED_ASSISTENTE_BLOQUEADO');
    expect(SEED!).toContain('FOR UPDATE');
    expect(SEED!).toContain('v_fotos');
  });

  it.skipIf(!SEED)(
    'aborta quando o plano já tem valor diferente, salvo flag explícita (padrão false)',
    () => {
      expect(SEED!).toMatch(/v_sobrescrever\s+boolean\s*:=\s*false/);
      expect(SEED!).toMatch(
        /SEED_ASSISTENTE_ABORTADO plano %: j[aá] (tem|possui)[^']*diferente/i
      );
    }
  );

  it.skipIf(!SEED)(
    'registra o valor anterior na auditoria e a reversão o restaura',
    () => {
      expect(SEED!).toMatch(/'previous'/);
      // A reversão lê o valor anterior da auditoria em vez de só apagar a chave.
      expect(SEED!).toMatch(/payload\s*->\s*'previous'/);
    }
  );
});

describe('docs do seed do assistente', () => {
  it.skipIf(!SEED_DOC)(
    'seed-assistente-planos.md não lista o Grátis como alvo e traz o aviso',
    () => {
      expect(SEED_DOC!).not.toMatch(/Gr[aá]tis 20/);
      expect(SEED_DOC!).toMatch(/cadastros? an[oô]nimos?/i);
    }
  );

  it.skipIf(!ROTEIRO)('etapa 9 do roteiro deixa o Grátis fora do seed', () => {
    expect(ROTEIRO!).not.toMatch(/Gr[aá]tis \*\*20\*\*/);
    const etapa9 = ROTEIRO!.split('## 9.')[1].split('## 10.')[0];
    expect(etapa9).toMatch(/Gr[aá]tis[^\n]*fora do seed/i);
  });
});
