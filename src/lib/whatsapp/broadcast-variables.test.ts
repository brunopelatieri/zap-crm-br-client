import { describe, it, expect } from 'vitest';

import { parseVariableMap } from '@/lib/broadcasts/parse-audience';
import { matchMetaError } from '@/lib/meta-errors';
import type { Contact } from '@/types';

import { emptyVariableError, resolveVariables } from './broadcast-variables';

const contact = { id: 'c1', phone: '5579999999999' } as Contact;

describe('resolveVariables — valor reserva', () => {
  it('usa a reserva quando o campo do contato está vazio ou em branco', () => {
    const map = {
      '1': { type: 'field' as const, value: 'name', fallback: 'cliente' },
    };
    expect(resolveVariables(map, contact)).toEqual(['cliente']);
    expect(resolveVariables(map, { ...contact, name: '   ' })).toEqual([
      'cliente',
    ]);
  });

  it('nome que é só o telefone do contato conta como vazio', () => {
    const map = {
      '1': { type: 'field' as const, value: 'name', fallback: 'cliente' },
      '2': { type: 'field' as const, value: 'phone' },
    };
    expect(
      resolveVariables(map, { ...contact, name: '+55 79 99999-9999' })
    ).toEqual(['cliente', contact.phone]);
    expect(
      resolveVariables(
        { '1': { type: 'field', value: 'name' } },
        { ...contact, name: contact.phone }
      )
    ).toEqual(['']);
  });

  it('prefere o dado do contato à reserva', () => {
    const map = {
      '1': { type: 'field' as const, value: 'name', fallback: 'cliente' },
    };
    expect(resolveVariables(map, { ...contact, name: 'Ana' })).toEqual(['Ana']);
  });

  it('vale também para campo personalizado', () => {
    const map = {
      '1': { type: 'custom_field' as const, value: 'f1', fallback: ' VIP' },
    };
    expect(resolveVariables(map, contact, new Map())).toEqual([' VIP']);
  });

  it('sem reserva devolve vazio', () => {
    const map = { '1': { type: 'field' as const, value: 'name' } };
    expect(resolveVariables(map, contact)).toEqual(['']);
  });
});

describe('parseVariableMap — valor reserva', () => {
  it('preserva a reserva e descarta a em branco', () => {
    expect(
      parseVariableMap({
        '1': { type: 'field', value: 'name', fallback: 'cliente' },
        '2': { type: 'field', value: 'name', fallback: '  ' },
      })
    ).toEqual({
      '1': { type: 'field', value: 'name', fallback: 'cliente' },
      '2': { type: 'field', value: 'name' },
    });
  });

  it('recusa reserva que não é texto', () => {
    expect(
      parseVariableMap({ '1': { type: 'field', value: 'name', fallback: 3 } })
    ).toBeNull();
  });
});

describe('emptyVariableError', () => {
  const template = { body_text: 'Olá,{{1}}, seu saldo é {{2}}' };

  it('aponta o primeiro placeholder em branco', () => {
    expect(emptyVariableError(['Ana', ' '], template)).toBe(
      'Not sent: template variable {{2}} is empty for this recipient.'
    );
  });

  it('ignora parâmetros que o corpo não usa', () => {
    expect(emptyVariableError(['Ana', '10', ''], template)).toBeNull();
  });

  it('sem a linha do template confere todos', () => {
    expect(emptyVariableError([''], null)).toContain('{{1}}');
    expect(emptyVariableError([], null)).toBeNull();
  });

  it('params que não é lista vira recusa, sem lançar', () => {
    for (const params of ['Maria', { '1': 'Maria' }, 3]) {
      expect(emptyVariableError(params, template)).toContain(
        'must be an array'
      );
    }
  });

  it('a mensagem é reconhecida pela tradução da tela', () => {
    expect(matchMetaError(emptyVariableError([''], null))?.code).toBe(
      'empty_variable'
    );
  });
});
