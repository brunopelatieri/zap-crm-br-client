// ============================================================
// GET /api/v1/automations/schema — JSON Schema of the automation bodies,
// of each trigger_config and each step_config, with a valid example per
// type and the activation rules (scope: automations:read). SPEC 090 §4.6:
// written by hand in src/lib/automations/schema.ts, kept in step with the
// validator by tests.
// ============================================================

import { automationsApiKey } from '@/lib/api/v1/automations';
import { ok } from '@/lib/api/v1/respond';
import { automationsSchemaDocument } from '@/lib/automations/schema';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    await automationsApiKey(request, 'automations:read');
    return ok(automationsSchemaDocument());
  } catch (err) {
    return toApiV1Response(err);
  }
}
