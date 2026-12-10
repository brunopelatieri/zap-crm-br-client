import { describe, expect, it } from 'vitest';

import {
  THREAD_TITLE_MAX,
  buildThreadTitle,
  maskAssistantLimited,
  maskAssistantText,
  maskToolResult,
} from './mask';

const PII =
  'Sou Maria Souza, e-mail maria@acme.com.br, fone (11) 98765-4321, CPF 529.982.247-25, CNPJ 11.222.333/0001-81';

describe('maskAssistantText', () => {
  it('oculta e-mail, telefone, CPF, CNPJ e o nome do próprio usuário', () => {
    const out = maskAssistantText(PII, { userName: 'Maria Souza' });
    expect(out).not.toMatch(/maria@acme/);
    expect(out).not.toMatch(/98765/);
    expect(out).not.toMatch(/529\.982/);
    expect(out).not.toMatch(/11\.222\.333/);
    expect(out).not.toMatch(/Maria|Souza/);
    expect(out).toContain('[e-mail]');
    expect(out).toContain('[telefone]');
    expect(out).toContain('[cpf]');
    expect(out).toContain('[cnpj]');
  });

  it('é idempotente (o histórico mascarado pode passar de novo)', () => {
    const once = maskAssistantText(PII, { userName: 'Maria Souza' });
    expect(maskAssistantText(once, { userName: 'Maria Souza' })).toBe(once);
  });

  it('entrada que não é string vira vazio', () => {
    expect(maskAssistantText(undefined as unknown as string)).toBe('');
  });
});

describe('maskAssistantLimited', () => {
  it('mascara antes de cortar (nunca sobra meio telefone)', () => {
    const out = maskAssistantLimited(
      'erro ao enviar para 5511987654321 porque o número saiu',
      30
    );
    expect(out.length).toBeLessThanOrEqual(30);
    expect(out).not.toMatch(/\d{6}/);
  });
});

describe('maskToolResult', () => {
  it('mascara toda string, em qualquer profundidade, e preserva chaves e números', () => {
    const out = maskToolResult(
      {
        status_detail: 'Falhou para +55 11 98765-4321',
        nested: [{ error: 'cliente joao@x.com' }, 3, true, null],
        count: 2,
      },
      {}
    ) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toMatch(/98765|joao@x/);
    expect(out.count).toBe(2);
    expect((out.nested as unknown[]).slice(1)).toEqual([3, true, null]);
  });

  it('descarta tipos estranhos e ramos fundos demais', () => {
    const deep = { a: { b: { c: { d: { e: { f: { g: 'x' } } } } } } };
    expect(JSON.stringify(maskToolResult(deep))).not.toContain('"g"');
    expect(maskToolResult(() => 1)).toBeNull();
    expect(maskToolResult(Number.NaN)).toBeNull();
  });
});

describe('buildThreadTitle', () => {
  it('uma linha, mascarada, até 80 caracteres', () => {
    const title = buildThreadTitle(
      `Meu e-mail é ana@acme.com\ne preciso de ajuda ${'x '.repeat(80)}`
    );
    expect(title).not.toContain('\n');
    expect(title).not.toContain('ana@acme');
    expect(title.length).toBeLessThanOrEqual(THREAD_TITLE_MAX);
  });
});
