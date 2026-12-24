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

describe('datas não são telefone', () => {
  it('as datas ISO dos diagnósticos chegam inteiras ao modelo', () => {
    const result = {
      subscription: {
        trial_ends_at: '2026-12-22T13:05:00.000Z',
        current_period_end: '2027-01-05T03:00:00+00:00',
        grace_until: '2027-01-08',
      },
      broadcasts: [{ created_at: '2026-12-22T13:05:00.123456+00:00' }],
      failures: [{ error: 'agendado para 2026-12-22 13:05:00, sem envio' }],
    };
    expect(maskToolResult(result)).toEqual(result);
  });

  it('a data não protege o número que vem ao lado', () => {
    const out = maskAssistantText(
      'em 2026-12-22 11 98765-4321 e 11987654321 em 2026-12-23T10:00:00Z'
    );
    expect(out).toBe(
      'em 2026-12-22 [telefone] e [telefone] em 2026-12-23T10:00:00Z'
    );
  });

  it.each([
    'ligue 2026-13-45',
    'ligue 2026-12-2298765',
    'ligue 20261222',
    'ligue 11 2012-10-15',
    'ligue 3219-2026-12-22',
    'ligue (11) 2012-10-15',
    'ligue +55 (11) 2012-10-15',
    'ligue 11  2012-10-15',
    'ligue 11 - 2012-10-15',
    'ligue +55-11 - 2012-10-15',
    'ligue 5511 - 2012-10-15',
    'em 2026-12-22 10:00:00.987654321',
  ])('só data de verdade passa: %s', (text) => {
    expect(maskAssistantText(text)).toContain('[telefone]');
  });

  it.each([
    '1. 2026-12-22: falha',
    '10. 2026-12-22: falha',
    'de 2026-12-22 - 2026-12-23',
    'às 13:05 - 2026-12-22',
    'erro 131049 (2026-12-22)',
    'erro 131049 - 2026-12-22',
  ])('data ao lado de outro número curto continua: %s', (text) => {
    expect(maskAssistantText(text)).toBe(text);
  });

  it('a data dentro de um e-mail não deixa o começo dele aparecer', () => {
    expect(maskAssistantText('ana.2026-12-22@acme.com')).toBe('[e-mail]');
  });
});

describe('código de erro seguido de quantidade', () => {
  it.each([
    'Código 131049 (38 casos)',
    '1. 131049 (38 casos): a Meta limitou o envio.',
    '- 131026 (1.200 mensagens)',
    'o 132000 (12)',
    'erro 131049 38 vezes',
    'código da Meta 131049 - 120 mensagens',
    'Erros: 131049 (38 casos) e 131026 (41 casos)',
    'error 80007 (1200 sends)',
    'erro 132000 38 vezes',
    'erro 131049 1200 vezes',
    'erro 132001 - 2026-12-22',
  ])('fica como está: %s', (text) => {
    expect(maskAssistantText(text)).toBe(text);
  });

  it.each([
    '(13) 3219-4567',
    '13 3219-4567',
    '133219 4567',
    '133219-4567',
    '55 133219 (4567)',
    '+55 133219 (45 casos)',
    '133219 (4567) 8901',
    '131049 (11 98765-4321)',
    'erro 11 98765-4321',
    'código 13 3219-4567',
    'erro 133219-4567',
    'erro 133219 4567',
    'código: 133219.4567',
    'code #133219  4567',
    'erro 133219 - 4567',
    '(11) 98765-4321',
    '+55 (11) 98765-4321',
    '987654 (32 casos)',
  ])('telefone continua oculto: %s', (text) => {
    const out = maskAssistantText(`fale: ${text}`);
    expect(out).toContain('[telefone]');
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
