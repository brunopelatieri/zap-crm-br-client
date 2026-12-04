// ============================================================
// GET /api/v1/flows/schema — JSON Schema of the flow bodies, of each node
// type and of each trigger type (scope: flows:read). SPEC 090 §4.6:
// written by hand in src/lib/flows/schema.ts, kept in step with the
// activation validator by tests.
// ============================================================

import { flowsApiKey } from '@/lib/api/v1/flows';
import { ok } from '@/lib/api/v1/respond';
import { flowsSchemaDocument } from '@/lib/flows/schema';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    await flowsApiKey(request, 'flows:read');
    return ok(flowsSchemaDocument());
  } catch (err) {
    return toApiV1Response(err);
  }
}
