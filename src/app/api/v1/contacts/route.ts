// ============================================================
// GET  /api/v1/contacts  — list contacts (scope: contacts:read)
// POST /api/v1/contacts  — create a contact  (scope: contacts:write)
//
// List is keyset-paginated (see src/lib/api/v1/pagination.ts) and
// supports `?search=` (name/phone), `?tag=<tagId>` and
// `?updated_since=<RFC 3339>` filters. Create is find-or-create by
// phone: an existing match returns 200, a new row 201 (the payload is
// the contact either way). Create honours
// `Idempotency-Key` (SPEC 090 §4.8). Rules live in
// src/lib/contacts/service.ts.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { okList, ok, badRequest } from '@/lib/api/v1/respond';
import { parseListParams } from '@/lib/api/v1/pagination';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { readJsonObject, rejectDryRun } from '@/lib/api/v1/contact-routes';
import {
  createContact,
  listContacts,
  parseUpdatedSince,
} from '@/lib/contacts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await requireApiKey(request, 'contacts:read');
    const { limit, cursor } = parseListParams(request);
    const url = new URL(request.url);
    const { items, nextCursor } = await listContacts(apiReadServiceCtx(key), {
      limit,
      cursor,
      search: url.searchParams.get('search'),
      tag: url.searchParams.get('tag'),
      updatedSince: parseUpdatedSince(url.searchParams.get('updated_since')),
    });
    return okList(items, nextCursor);
  } catch (err) {
    return toApiV1Response(err);
  }
}

const optionalString = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : undefined;

export async function POST(request: Request) {
  try {
    const key = await requireApiKey(request, 'contacts:write');
    rejectDryRun(request);
    const body = await readJsonObject(request);

    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    if (!phone) throw badRequest("'phone' is required");

    const ctx = await apiServiceCtx(key);
    return withIdempotency(key, request, body, async () => {
      try {
        const { contact, created } = await createContact(ctx, {
          phone,
          name: optionalString(body.name),
          email: optionalString(body.email),
          company: optionalString(body.company),
          tags: Array.isArray(body.tags)
            ? body.tags.filter((t): t is string => typeof t === 'string')
            : undefined,
        });
        return ok(contact, created ? 201 : 200);
      } catch (err) {
        return toApiV1Response(err);
      }
    });
  } catch (err) {
    return toApiV1Response(err);
  }
}
