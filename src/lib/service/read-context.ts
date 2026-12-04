// ============================================================
// `ServiceCtx` para rotas `/api/v1` SÓ DE LEITURA (SPEC 090 F2).
//
// `apiServiceCtx` resolve o dono da conta (`resolveAuditUserId`, uma
// consulta) para ser autor das linhas criadas. Leitura não cria linha
// nem grava atividade: pular a consulta poupa um ida e volta em toda
// listagem. `auditUserId` fica vazio — um serviço de leitura que o use
// é bug; a escrita sempre monta o ctx com `apiServiceCtx`.
// ============================================================

import type { ApiKeyContext } from '@/lib/auth/api-context';

import type { ServiceCtx } from './types';

export function apiReadServiceCtx(
  key: Pick<ApiKeyContext, 'supabase' | 'accountId' | 'keyId' | 'keyName'>
): ServiceCtx {
  return {
    db: key.supabase,
    accountId: key.accountId,
    actor: {
      kind: 'api',
      apiKeyId: key.keyId,
      apiKeyName: key.keyName,
      auditUserId: '',
    },
    dryRun: false,
  };
}
