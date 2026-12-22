// POST /api/platform/v1/assistant/test — platform:assistant:config
// Ping do provedor SEM gravar, com a chave e o provedor GRAVADOS. Corpo
// opcional `{ model? }`; chave e provedor são recusados (400). Gasta alguns
// tokens da chave da plataforma, então passa pelo balde extra por chave.
// A `testAssistantProvider` do console.

import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
  readJson,
} from '@/lib/platform/api-v1';
import {
  logRefusedWrite,
  parseV1ProviderTest,
} from '@/lib/platform/assistant/admin/api-v1-service';
import { testAssistantProvider } from '@/lib/platform/assistant/admin/config-service';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';

export const POST = platformRoute(
  'platform:assistant:config',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parseV1ProviderTest(await readJson(request));
    if (!input.ok) {
      logRefusedWrite(key.actor, 'POST /assistant/test', input);
      return fromConsoleResult(input);
    }
    return fromConsoleResult(
      await testAssistantProvider(apiAdminCtx(key), input.data)
    );
  }
);
