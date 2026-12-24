// ============================================================
// GET   /api/platform/v1/assistant — platform:assistant:read
// PATCH /api/platform/v1/assistant — platform:assistant:content e/ou :config
//   (por campo: `system_prompt`/`prompt_note` pedem `content`; `model`,
//   `daily_token_budget`, `deny_data_collection`, `is_active` e `features`
//   pedem `config`)
// (SPEC 091 §5.5, F4b)
//
//   GET    estado MASCARADO (`hasKey`, nunca a chave) e o prompt vivo.
//   PATCH  corpo: `system_prompt`, `prompt_note`, `provider`, `model`,
//          `daily_token_budget`, `deny_data_collection`,
//          `embeddings_provider`, `is_active`, `features`. A chave do provedor NUNCA
//          entra por aqui (400 `key_not_accepted`): só o console a troca.
//
//   As MESMAS funções do console (`config-service`, `prompt-service`), com
//   `actor = 'api:<prefixo da chave>'`: mesma auditoria. Contrato:
//   docs/platform-api.md.
// ============================================================

import { ok } from '@/lib/api/v1/respond';
import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
  readJson,
  requireKeyScope,
} from '@/lib/platform/api-v1';
import {
  applyV1ConfigPatch,
  getV1AssistantState,
  logRefusedWrite,
  parseV1ConfigPatch,
} from '@/lib/platform/assistant/admin/api-v1-service';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';

export const GET = platformRoute('platform:assistant:read', async (key) =>
  ok({ state: await getV1AssistantState(apiAdminCtx(key)) })
);

export const PATCH = platformRoute(
  ['platform:assistant:content', 'platform:assistant:config'],
  async (key, request) => {
    enforceAdminBucket(key);
    const patch = parseV1ConfigPatch(await readJson(request));
    if (!patch.ok) {
      logRefusedWrite(key.actor, 'PATCH /assistant', patch);
      return fromConsoleResult(patch);
    }
    // F4B-5: a rota entra com um dos dois escopos; cada parte do corpo pede
    // o do seu grupo, ANTES de gravar qualquer coisa.
    if (patch.data.prompt) requireKeyScope(key, 'platform:assistant:content');
    if (patch.data.config) requireKeyScope(key, 'platform:assistant:config');
    return fromConsoleResult(
      await applyV1ConfigPatch(apiAdminCtx(key), patch.data)
    );
  }
);
