// ============================================================
// GET /api/v1/forms/schema — JSON Schema of the form bodies and of each
// block type (scope: forms:read). SPEC 090 §4.6: written by hand in
// src/lib/forms/schema.ts, kept in step with the validator by tests.
// ============================================================

import { formsApiKey } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { formsSchemaDocument } from '@/lib/forms/schema';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    await formsApiKey(request, 'forms:read');
    return ok(formsSchemaDocument());
  } catch (err) {
    return toApiV1Response(err);
  }
}
