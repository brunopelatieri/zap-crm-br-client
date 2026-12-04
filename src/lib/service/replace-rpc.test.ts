import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AUTOMATION_CHANGED_MESSAGE,
  FLOW_CHANGED_MESSAGE,
  isMissingRpc,
  replaceRpcError,
} from './replace-rpc';

// Tradução dos erros das RPCs da migração 114 (SPEC 090 Q-12/Q-13/Q-24).

afterEach(() => vi.restoreAllMocks());

describe('replaceRpcError', () => {
  it('42501 da RPC (pai de outra conta ou inexistente) → 404 not_found', () => {
    const err = replaceRpcError(
      { code: '42501', message: 'Flow not found or not accessible' },
      'Flow',
      'flow save'
    );
    expect(err).toMatchObject({
      code: 'not_found',
      status: 404,
      message: 'Flow not found',
    });
  });

  it('42501 "permission denied" (grant errado) → 500, nunca 404', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = replaceRpcError(
      {
        code: '42501',
        message:
          'permission denied for function automation_steps_replace_for_account',
      },
      'Automation',
      'automation update failed'
    );
    expect(err).toMatchObject({ code: 'internal', status: 500 });
  });

  it('55000 (mudou desde a leitura) → 409 invalid_state, reason modified', () => {
    const err = replaceRpcError(
      { code: '55000', message: 'Flow changed since it was read' },
      'Flow',
      'flow save'
    );
    expect(err).toMatchObject({
      code: 'invalid_state',
      status: 409,
      message: FLOW_CHANGED_MESSAGE,
      details: { reason: 'modified' },
    });
  });

  it('55000 de automação (Q-24) → 409 com a mensagem de automação', () => {
    const err = replaceRpcError(
      { code: '55000', message: 'Automation changed since it was read' },
      'Automation',
      'automation update failed'
    );
    expect(err).toMatchObject({
      code: 'invalid_state',
      status: 409,
      message: AUTOMATION_CHANGED_MESSAGE,
      details: { reason: 'modified' },
    });
  });

  it('22023 (parâmetro malformado) → 400 com a mensagem da RPC', () => {
    const err = replaceRpcError(
      { code: '22023', message: 'is_active must be a boolean' },
      'Automation',
      'automation update failed'
    );
    expect(err).toMatchObject({
      code: 'bad_request',
      status: 400,
      message: 'is_active must be a boolean',
    });
  });

  it.each(['PGRST202', '42883'])(
    '%s (a 114 não foi aplicada) → 503 e log que aponta a migração',
    (code) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const err = replaceRpcError(
        { code, message: 'Could not find the function' },
        'Flow',
        'flow save'
      );
      expect(err).toMatchObject({ code: 'internal', status: 503 });
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('migration 114 not applied')
      );
    }
  );

  it('quota dos gatilhos → quota_exceeded', () => {
    expect(() =>
      replaceRpcError(
        { code: 'P0001', message: 'QUOTA_EXCEEDED:automations:5:5' },
        'Automation',
        'automation update failed'
      )
    ).toThrow(expect.objectContaining({ code: 'quota_exceeded' }));
  });

  it('resto (restrição da tabela) → 500 genérico, sem texto do banco', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = replaceRpcError(
      {
        code: '23505',
        message: 'Key (flow_id, node_key)=(…, menu) already exists',
      },
      'Flow',
      'flow save'
    );
    expect(err).toMatchObject({
      code: 'internal',
      status: 500,
      message: 'Internal server error',
    });
    expect(String(log.mock.calls[0])).not.toContain('menu');
  });
});

describe('isMissingRpc', () => {
  it('só PGRST202 e 42883', () => {
    expect(isMissingRpc({ code: 'PGRST202' })).toBe(true);
    expect(isMissingRpc({ code: '42883' })).toBe(true);
    expect(isMissingRpc({ code: '42501' })).toBe(false);
    expect(isMissingRpc(null)).toBe(false);
  });
});
