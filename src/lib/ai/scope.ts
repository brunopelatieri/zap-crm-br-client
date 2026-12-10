import type { SupabaseClient } from '@supabase/supabase-js';

import {
  loadPlatformAssistantConfig,
  toAgentConfig,
} from '@/lib/platform/assistant/config';

import { accountKnowledgeStore } from './account-store';
import { loadAiConfig } from './config';
import type { KnowledgeStore } from './knowledge-store';
import { platformKnowledgeStore } from './platform-store';
import type { AiConfig } from './types';

// ============================================================
// Escopo do agente (SPEC 091 A-2, §5.2).
//
//   { kind: 'account', accountId }  o agente de uma conta (SPEC 089), que
//                                   atende os clientes finais dela;
//   { kind: 'platform' }            o assistente do SaaS, que atende os
//                                   donos das contas (SPEC 091).
//
// Os dois escopos usam o mesmo motor e NUNCA o mesmo dado (A-1): config,
// base de conhecimento e uso de cada um moram em tabelas próprias. O escopo
// de plataforma não carrega `accountId` de propósito — nada nele pode filtrar
// (ou deixar de filtrar) por conta.
// ============================================================

export type AgentScope =
  { kind: 'account'; accountId: string } | { kind: 'platform' };

export function accountScope(accountId: string): AgentScope {
  return { kind: 'account', accountId };
}

export const PLATFORM_SCOPE: AgentScope = Object.freeze({
  kind: 'platform',
}) as AgentScope;

/**
 * A base de conhecimento do escopo. `db` é o mesmo cliente que o chamador
 * já usaria: service role no motor; na plataforma, SEMPRE service role (as
 * tabelas `platform_kb_*` não têm policy).
 */
export function knowledgeStoreFor(
  db: SupabaseClient,
  scope: AgentScope
): KnowledgeStore {
  switch (scope.kind) {
    case 'account':
      return accountKnowledgeStore(db, scope.accountId);
    case 'platform':
      return platformKnowledgeStore(db);
  }
}

/**
 * A configuração do agente do escopo, decifrada e no formato do motor.
 * `null` = o agente não está disponível (sem linha, sem chave ou desligado
 * com `requireActive`, o padrão). Mesma regra de erro dos dois carregadores:
 * lança só em falha de banco ou chave do chat ilegível.
 *
 * `db` DEVE ser o cliente de service role: as chaves cifradas não são
 * legíveis por `authenticated` (111 na conta; 115, sem policy, na plataforma).
 */
export async function resolveScopeConfig(
  db: SupabaseClient,
  scope: AgentScope,
  opts: { requireActive?: boolean } = {}
): Promise<AiConfig | null> {
  switch (scope.kind) {
    case 'account':
      return loadAiConfig(db, scope.accountId, opts);
    case 'platform': {
      const config = await loadPlatformAssistantConfig(db, opts);
      return config ? toAgentConfig(config) : null;
    }
  }
}
