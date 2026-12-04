// GET /api/v1/flows/templates — the template gallery (scope: flows:read)
// SPEC 090 F6. Static list (slug, name, description, icon, trigger_type,
// node_count), not paginated. Clone one with POST /api/v1/flows
// `{ template_slug }`.
import { flowsApiKey } from '@/lib/api/v1/flows';
import { ok } from '@/lib/api/v1/respond';
import { flowTemplateSummaries } from '@/lib/flows/service';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    await flowsApiKey(request, 'flows:read');
    return ok(flowTemplateSummaries());
  } catch (err) {
    return toApiV1Response(err);
  }
}
