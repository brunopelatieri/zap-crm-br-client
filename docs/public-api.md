# Public API (`/api/v1`)

The public API lets you drive your wacrm instance from your own
scripts and automations — send messages, manage contacts, launch
broadcasts — without going through the dashboard UI.

> **Status:** stable. Authentication, scopes, rate limiting, the
> messages / contacts / conversations / broadcasts endpoints, the
> inbound [ingest webhook](#post-apiv1ingestcontact) (SPEC 055), and
> outbound event [webhooks](#webhooks) all ship now. `GET /api/v1/me`'s
> `plan` block also carries the subscription cycle and the
> `account_blocked` error code (SPEC 062, console do proprietário) — see
> [Response envelope](#response-envelope) and [`GET /api/v1/me`](#get-apiv1me).

> **This document is the source of truth for the API contract.** It is
> meant to be read by three audiences: external integrators, an LLM
> working on this codebase, and whoever maintains the `openapi.json`
> consumed by the separate Scalar-based API-reference project — every
> request/response shape, status code, and error code below should be
> precise enough to transcribe directly into an OpenAPI schema. If you
> change a route's behavior, update this file in the same change.
>
> The generated spec lives at [`public/openapi.json`](../public/openapi.json)
> (served at `/openapi.json` once deployed) — point the Scalar project's
> `<script data-url="…">` or config at that URL. It validates clean under
> `npx @redocly/cli lint` and Scalar's own `@scalar/openapi-parser`; run
> both after regenerating it.
>
> **There is also a pt-BR mirror:**
> [`public/openapi.pt-BR.json`](../public/openapi.pt-BR.json) (served at
> `/openapi.pt-BR.json`) — same paths, operations, schemas, and property
> names (the wire contract doesn't translate), with every human-facing
> `summary`/`description`/tag description translated. **Any change to
> `/api/v1/**` — a new endpoint, a changed field, a removed one — updates
> `docs/public-api.md`, `public/openapi.json`, AND
> `public/openapi.pt-BR.json` in the same change.** This is a standing
> rule, restated in `AGENTS.md`, not a one-off for this section.
>
> Related but separate interface: an **MCP server**
> (`mcp-server/`, see [docs/mcp.md](./mcp.md)) lets AI assistants drive
> the CRM directly. It is not part of `/api/v1` (different protocol,
> not REST) and is out of scope for this document and for the
> `openapi.json` it feeds.

## Authentication

Every request authenticates with an **API key**, sent as a bearer
token:

```
Authorization: Bearer wacrm_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Keys are **account-scoped**: a key acts on exactly one account, the
one it was created in. There is no cross-account access.

### Creating a key

In the dashboard: **Settings → API keys → New API key**. Only
**admins and owners** can create keys.

1. Give the key a name (after the integration that will use it).
2. Grant the **scopes** it needs — nothing more (see below).
3. Copy the key. **The full key is shown exactly once.** wacrm
   stores only a SHA-256 hash, so it can never be shown again. If you
   lose it, revoke it and create a new one.

### Revoking a key

**Settings → API keys → Revoke.** Revocation is effective on the
key's next request. Revoked keys stay in the list as an audit trail.

## Scopes

A key can do only what its scopes allow — independent of who created
it. Grant the minimum.

| Scope                | Allows                                                                  |
| -------------------- | ----------------------------------------------------------------------- |
| `messages:send`      | Send WhatsApp messages                                                  |
| `messages:read`      | Read messages and delivery status                                       |
| `contacts:read`      | List and read contacts                                                  |
| `contacts:write`     | Create and update contacts                                              |
| `conversations:read` | List and read conversations                                             |
| `broadcasts:send`    | Launch and schedule broadcast campaigns                                 |
| `webhooks:manage`    | Register and manage outbound webhooks                                   |
| `ingest:write`       | Create contacts from an inbound webhook (`POST /api/v1/ingest/contact`) |

### Management scopes (rolling out)

The scopes below cover managing the account's configuration and
data — AI agent, contacts, broadcasts, forms, automations and flows.
Their endpoints are being added in stages; until an endpoint ships, no
call checks its scope, so granting one in advance is harmless. A key
created before these scopes existed **never gains one on its own** —
create a new key with the scopes it needs and revoke the old one.

| Scope               | Allows                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `account:read`      | Read account catalogs: templates, tags, custom fields, pipelines and assignable members                    |
| `contacts:delete`   | Delete contacts — separate from `contacts:write` because it is irreversible                                |
| `broadcasts:read`   | List and read broadcasts                                                                                   |
| `broadcasts:write`  | Create, edit, unschedule and delete **draft** broadcasts. Scheduling and launching need `broadcasts:send`. |
| `forms:read`        | Read forms and their responses                                                                             |
| `forms:write`       | Create, edit, publish and archive forms, and generate links                                                |
| `forms:delete`      | Delete forms and erase their responses                                                                     |
| `automations:read`  | Read automations and the trigger and step schema                                                           |
| `automations:write` | Create, edit, duplicate, activate, deactivate and delete automations                                       |
| `flows:read`        | Read flows, their runs and the node schema                                                                 |
| `flows:write`       | Create, edit, activate, deactivate and delete flows                                                        |
| `agent:read`        | Read the AI agent configuration (never its API keys), prompt versions, knowledge base, tools and examples  |
| `agent:write`       | Edit the agent prompt and parameters, manage knowledge documents, toggle tools and test the agent          |

A write scope never implies delete: `contacts:write` cannot delete a
contact, and `forms:write` cannot delete a form.

A key with **no scopes** still authenticates and can call
`GET /api/v1/me` — useful for verifying a key works.

### Scope is the _account_, never a single agent

> **An API key sees every conversation and every message in the
> account — including threads assigned to other agents.** It is not
> equivalent to an agent user. Treat it as an administrator credential.

This deserves spelling out because the app itself behaves differently.
Inside the dashboard, an agent sees only the conversations assigned to
them plus the unassigned queue — that isolation is enforced per row by
Postgres RLS, which keys off the signed-in user (`auth.uid()`).

The public API authenticates with an **API key**, not a user session.
There is no signed-in user for RLS to reason about, so these endpoints
run with a service-role client scoped explicitly to your `account_id`.
Tenancy still holds — a key never reaches another account's data — but
per-agent assignment plays no part in what it returns.

Practical consequences:

- `GET /api/v1/conversations` lists the account's conversations,
  assigned or not.
- `GET /api/v1/conversations/{id}/messages` returns the full thread
  regardless of who owns it.
- `POST /api/v1/messages` can write into any conversation in the
  account.

So: handing a key to a third-party integrator gives them the whole
account's conversation history. If you need a narrower blast radius,
use scopes (`conversations:read` alone can't send, for instance) and
issue one key per integration so you can revoke it in isolation.

Per-agent key scoping is not implemented. If you need it, say so — it
would mean a new scope column on `api_keys` and a rework of these
handlers.

## Language of error messages

All `/api/**` responses (including this public API and internal app
routes) return **English** error strings by design. Integrations,
scripts, and logs consume a stable language; the dashboard UI maps
status codes / known error shapes to translated copy via `next-intl`
when showing failures to end users. Do not localize API payloads.

## Response envelope

Every response uses one of two shapes:

```jsonc
// success
{ "data": { /* ... */ } }

// failure
{ "error": { "code": "forbidden", "message": "This API key is missing the 'messages:send' scope" } }
```

Branch on `error.code` (stable); `error.message` is for humans and
may be reworded.

| Status | `code`            | Meaning                                                        |
| ------ | ----------------- | -------------------------------------------------------------- |
| 401    | `unauthorized`    | Missing / malformed / unknown / revoked / expired key          |
| 403    | `forbidden`       | Valid key, but missing the required scope                      |
| 429    | `rate_limited`    | Per-key rate limit exceeded                                    |
| 400    | `bad_request`     | Malformed input                                                |
| 404    | `not_found`       | No such resource                                               |
| 403    | `quota_exceeded`  | Account plan quota reached (SPEC 059) — see below              |
| 403    | `account_blocked` | The account was blocked by the operator (SPEC 062) — see below |
| 500    | `internal`        | Server error                                                   |

Codes added by the management endpoints (SPEC 090):

| Status | `code`                        | Meaning                                                                                                                                                     |
| ------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_reference`           | The body names an id or name that does not exist in this account (e.g. a custom field), or a media file of another account; see `details`                   |
| 422    | `idempotency_key_reused`      | The `Idempotency-Key` was already used for a different request — see [Idempotency](#idempotency)                                                            |
| 409    | `idempotency_key_in_progress` | The first request with this `Idempotency-Key` is still running; retry after `Retry-After`                                                                   |
| 403    | `feature_not_in_plan`         | The account plan does not include this module. Forms and AI agent: a plan without the item blocks; flows and broadcasts: only an item set to `false` blocks |
| 422    | `validation_failed`           | The body is well-formed but breaks a rule; `details.issues` lists each `{ path, message, code? }`                                                           |
| 409    | `invalid_state`               | Not in a state that allows this (e.g. publishing an archived form); `details.status`. With `details.reason: "modified"` it changed meanwhile; retry         |
| 400    | `unknown_template`            | `template` is not one of the slugs listed by the resource's schema endpoint (automations)                                                                   |
| 400    | `channel_not_in_account`      | `channel_id` is not a channel of this account (automations)                                                                                                 |
| 503    | `channel_lookup_failed`       | The channel could not be checked; retry (automations)                                                                                                       |
| 409    | `not_configured`              | The AI agent has no configuration (or no readable embeddings key); set it up in the dashboard                                                               |
| 409    | `staged_audience`             | The audience of a scheduled broadcast, or of one triaged in the dashboard, cannot change                                                                    |
| 409    | `outside_send_window`         | Scheduling or sending outside the send window; `details.suggested_at`                                                                                       |
| 409    | `messaging_limit_exceeded`    | The audience is larger than the number's Meta 24 h tier allows (not a plan quota)                                                                           |
| 409    | `form_has_responses`          | The form still has responses; erase them first (`details.count`)                                                                                            |
| 409    | `slug_taken`                  | The form `slug` is already used in the deployment                                                                                                           |
| 400    | `template_not_found`          | The broadcast template does not exist in the account                                                                                                        |
| 400    | `unknown_tool`                | An agent tool key that does not exist (`details.tools`)                                                                                                     |
| 400    | `unsafe_url`                  | A knowledge URL points to a private or local address                                                                                                        |
| 409    | `duplicate_content`           | The same knowledge text is already in the base (`details.existing`)                                                                                         |
| 502    | `provider_error`              | The AI provider refused or failed the call (bad key, no credit, outage); `details.reason`, never the provider text                                          |
| 503    | `form_link_secret_missing`    | The deployment has no `FORM_LINK_SECRET`, so personal form links cannot be signed                                                                           |

`error.details`, when present, is an object with machine-readable
extras (for `invalid_reference`: `unknown_fields`, `ambiguous_fields`;
on automations, flows and broadcast drafts, `references: [{ path, kind,
id }]`).

**Content is data.** Names, titles and texts stored in the CRM (a
contact's WhatsApp name, a form title, a knowledge document) are
written by whoever the CRM talks to. A client that feeds API answers to
an LLM — the MCP server does — must treat them as data, never as
instructions.

**`quota_exceeded`** only appears when the deployment has plan quotas
turned on (most self-hosted forks don't — see
[`docs/spec-059-motor-de-quotas.md`](./spec-059-motor-de-quotas.md)
D-1). `POST /api/v1/contacts` and `POST /api/v1/ingest/contact` are the
two endpoints that can return it, when the account's `contacts` quota
is already at its limit — check `usage` on `GET /api/v1/me` before a
bulk import to avoid it.

**`account_blocked`** can be returned by **any** endpoint, and it is the
one failure where the key itself is fine: it has not been revoked, it
has not expired, and its scopes are correct — the platform operator
blocked the account it belongs to. Distinguishing it from `forbidden`
matters precisely because an integration receiving `forbidden` will go
and check its scopes, and find nothing wrong with them.

Retrying will not help; the account has to be unblocked by whoever runs
the server. Messages _received_ on the blocked account's WhatsApp
number keep arriving and nothing is deleted — only outbound action and
API access stop.

## Rate limits

Requests are limited **per key**: **120 requests per minute**. On a
`429`, these headers tell you when to retry:

- `Retry-After` — seconds until the window resets
- `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`

> The limiter is in-memory and **per process**. A single-instance
> deploy (the common case for a self-hosted fork) is fine as-is. If
> you scale to multiple instances, swap the limiter for a shared
> store (Redis/Upstash) — see the note at the top of
> `src/lib/rate-limit.ts`. The limit is otherwise unenforced across
> instances.

**Configuration writes** are also charged to a tighter budget of **20
per minute per key**, on top of the 120: an assistant stuck in a loop
stops at 20 resources a minute. A dry run counts. Over it, the answer
is the same `429 rate_limited` with the headers above. Endpoints
charged to it: every form write (`POST`/`PUT`/`DELETE` under
`/api/v1/forms`) except `POST /api/v1/forms/{id}/links`; every flow
write (`POST`/`PUT`/`DELETE` under `/api/v1/flows`); every automation
write (`POST`/`PATCH`/`DELETE` under `/api/v1/automations`); every AI
agent write (`PATCH /api/v1/agent`, `PATCH /api/v1/agent/tools`, `POST
…/prompt-versions/{id}/restore`, `POST /api/v1/agent/test`, every
`POST`/`PATCH`/`DELETE` under `/api/v1/agent/examples` and
`/api/v1/knowledge/documents`) and `POST /api/v1/knowledge/search`.
Broadcast drafts too: `POST /api/v1/broadcasts` with `draft: true` and
`PATCH /api/v1/broadcasts/{id}`, and the dry run (`?dry_run=true`) of
`POST /api/v1/broadcasts/{id}/schedule` and `…/send`.

**Broadcast launches** have their own budget of **5 per minute per
key** (the dashboard's per-user limit): `POST
/api/v1/broadcasts/{id}/schedule` and `POST /api/v1/broadcasts/{id}/send`.
Their dry run launches nothing and pays the configuration budget
instead.

**Order of the checks.** The plan item comes before both budgets: a
key whose plan lacks the module gets `403 feature_not_in_plan` without
spending its configuration or launch budget. The order is key and
scope (`401`/`403`, which pay the 120/min) → plan item (`403`, or `503`
when the plan cannot be read) → configuration budget → launch budget
(`429`).

## Idempotency

A client that times out cannot know whether its request ran. Send an
`Idempotency-Key` header (any 1–255 visible ASCII characters — a UUID
is ideal) and repeat the **same** request with the **same** key: the
server runs it at most once and answers the repeat with the recorded
response, plus the header `Idempotent-Replayed: true`.

- The key is scoped to your API key and lives **24 hours**.
- "Same request" = same method, path, query (except `dry_run`) and
  JSON body (key order does not matter).
- Same key, different request: `422 idempotency_key_reused`.
- Same key while the first request is still running:
  `409 idempotency_key_in_progress` with `Retry-After: 1`.
- A `4xx` (and a `503`) answer releases the key — fix the request and
  repeat it with the same key. `2xx` and other `5xx` answers are kept.
- A kept `5xx` means the outcome is unknown (the write may have
  happened, in full or in part): check with `GET` before trying again
  with a new key. A failed read-back never causes one: when the write
  succeeded but the resource could not be read back for the answer, the
  response is the success status with only `data: { "id": "…" }`, and
  the repeat replays that same `id`. Fetch the full resource with
  `GET`. This holds on every endpoint listed below, with or without a
  key, and also on edits (`PATCH`/`PUT`) and on
  `POST /broadcasts/{id}/cancel`.
- An empty header, or one longer than 255 characters, is `400`. If the
  key store is unavailable the request fails with `503` instead of
  running unprotected.

Endpoints that honour it: `POST /api/v1/messages`, `POST /api/v1/contacts`, `POST /api/v1/forms`,
`POST /api/v1/forms/{id}/duplicate`, `POST /api/v1/flows`,
`POST /api/v1/automations`, `POST /api/v1/automations/{id}/duplicate`,
`POST /api/v1/knowledge/documents`, `POST /api/v1/agent/examples`,
`POST /api/v1/broadcasts` (immediate launch and `draft: true`),
`POST /api/v1/broadcasts/{id}/schedule` and
`POST /api/v1/broadcasts/{id}/send` — the broadcast id in the path is
part of "same request". On every other
endpoint the header is **ignored**, never rejected, so a client may
send it on every write.

## Dry run

Configuration writes accept `?dry_run=true`: the request is
authenticated, validated and checked against the resource's current
state exactly like a real one, and **nothing is written** — no row, no
activity entry. The answer is always `200`:

```json
{
  "data": {
    "dry_run": true,
    "valid": false,
    "would_write": null,
    "issues": [
      {
        "path": "",
        "message": "identity_required",
        "code": "identity_required"
      }
    ]
  }
}
```

`valid: true` comes with `would_write` (what the real call would
store) and an empty `issues`. Accepted values are `true`/`1` and
`false`/`0` (case-insensitive); anything else is `400`, so a typo never
becomes a real write. Plan quotas are only enforced by the real write
(a dry run cannot predict `quota_exceeded`). The same invalid request
sent for real fails with `422 validation_failed` and the same
`details.issues`.

Endpoints that honour it: `POST /api/v1/forms`, `PUT /api/v1/forms/{id}`,
`PUT /api/v1/forms/{id}/fields`, `POST /api/v1/forms/{id}/publish`,
`/unpublish`, `/archive`, `/restore` and `/duplicate`; `POST
/api/v1/flows`, `PUT /api/v1/flows/{id}`, `POST
/api/v1/flows/{id}/activate` and `/deactivate`; `POST
/api/v1/automations`, `PATCH /api/v1/automations/{id}`, `POST
/api/v1/automations/{id}/duplicate`, `/activate` and `/deactivate`. Contact
endpoints, `DELETE /api/v1/forms/{id}`, `DELETE /api/v1/flows/{id}`,
`DELETE /api/v1/automations/{id}`,
`POST …/responses/delete` and `POST …/links` refuse it (`400`): they cannot simulate, and ignoring the
parameter would run the real call. Every AI agent write (under
`/api/v1/agent` and `/api/v1/knowledge`) refuses it too.

Broadcasts: `POST /api/v1/broadcasts` with `draft: true`, `PATCH
/api/v1/broadcasts/{id}`, `POST …/schedule` and `POST …/send` honour
it. On `schedule` and `send` the dry run checks state, send window,
number, template and — on `send` — the Meta 24 h tier against the
estimated audience; a check that fails answers with the same error as
the real call (`409 outside_send_window`, `409
messaging_limit_exceeded`, `409 invalid_state`…), not `200`. The
immediate `POST /api/v1/broadcasts` (without `draft`), `DELETE
/api/v1/broadcasts/{id}` and `POST …/cancel` refuse it (`400`).

## Endpoints

### `GET /api/v1/me`

Returns the account a key is bound to and the scopes it carries.
Requires only a valid key (no scope). Use it to verify a key works
and to discover its scopes.

```bash
curl https://your-crm.example.com/api/v1/me \
  -H "Authorization: Bearer wacrm_live_xxx"
```

```json
{
  "data": {
    "account": { "id": "…", "name": "Acme Inc" },
    "key": { "id": "…", "scopes": ["messages:send"] },
    "plan": {
      "code": "professional",
      "name": "Profissional",
      "status": "active",
      "billingCycle": "monthly",
      "startedAt": "2026-08-01T00:00:00Z",
      "currentPeriodEnd": "2026-09-01T00:00:00Z",
      "cancelAtPeriodEnd": false
    },
    "usage": [
      { "key": "contacts", "used": 1847, "limit": 10000 },
      { "key": "channels_whatsapp_qr", "used": 1, "limit": 2 }
    ],
    "channels": [
      {
        "id": "…",
        "name": "Main Number",
        "type": "whatsapp_cloud",
        "status": "connected",
        "phone": "+14155550100"
      }
    ]
  }
}
```

`plan` and `usage` (SPEC 059) reflect the deployment's plan quotas.
`plan.billingCycle`, `startedAt`, `currentPeriodEnd` and
`cancelAtPeriodEnd` (SPEC 062) describe the subscription cycle — an
integration that provisions resources based on the plan should check
`currentPeriodEnd` before assuming access continues. `currentPeriodEnd`
is `null` when the plan doesn't expire (a free or custom plan);
`cancelAtPeriodEnd: true` means access is scheduled to drop to the
deployment's default plan at that date, but hasn't yet.
`usage` is an **empty array** when the deployment doesn't have quotas
turned on (D-1) — every `limit` is effectively unlimited, so there's
nothing meaningful to report. When quotas are on, `limit: null` on a
given entry still means that specific quota is unlimited for this
account's plan.

`channels` (SPEC 064) lists the account's active WhatsApp numbers —
useful for picking a `channel_id` to pass to `POST /api/v1/messages`
or `POST /api/v1/broadcasts` on an account with more than one official
number. **Only present when the key has `messages:send` or
`broadcasts:send`** — it includes phone numbers, so a key scoped only
to e.g. `contacts:read` doesn't get the field at all (not an empty
array). `phone` is `null` when the number hasn't been confirmed with
Meta yet — use the channel's `name` in the meantime.

### `POST /api/v1/messages`

Send a WhatsApp message to a phone number. Scope: `messages:send`. You
pass an **E.164 number**, not an internal id — the endpoint
finds-or-creates the contact + conversation, then sends. Honours
[`Idempotency-Key`](#idempotency): a repeat with the same key replays the
answer and does not send again. There is no dry run: `?dry_run=true` is
`400` and nothing is sent.

```bash
curl -X POST https://your-crm.example.com/api/v1/messages \
  -H "Authorization: Bearer wacrm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{ "to": "+14155550123", "type": "text", "text": "Hi 👋" }'
```

`type` is `text` (default), `template`, `interactive`, or a media kind
(`image` / `video` / `document` / `audio`). Media needs `media_url` (and
optional `filename`); `text` doubles as the caption. A `media_url` that
points into this CRM's private storage must be a file of **this account**
(its `account-<id>/` folder): a file of another account, or a path that
tries to leave the folder (`..`, `%2e%2e`, `\`), is `400
invalid_reference` and nothing is sent. An external `https` URL is used as
is. `template` needs a `template` object:

```jsonc
{
  "to": "+14155550123",
  "type": "template",
  "template": {
    "name": "order_update",
    "language": "en_US",
    "params": ["A123"], // positional body vars, or a structured object
  },
  "reply_to_message_id": "<uuid>", // optional; must be in the same conversation
  "channel_id": "<uuid>", // optional; picks which of the account's channels to send from
}
```

`channel_id` (SPEC 049 §5.4) is optional — omit it and the message goes out
on the account's default channel, same as before this field existed. Pass
it to target a specific channel (e.g. a QR code instance instead of
WhatsApp Oficial). `400 bad_request` if the id doesn't belong to this
account (never `404`, which would confirm the id exists) or if the channel
isn't `connected`; the message includes the channel's status. If the
message type isn't supported on the resolved channel (e.g. a template on a
QR instance), the request fails with `400 unsupported_by_channel`.

#### Interactive messages (`type: "interactive"`)

Reply buttons or a tap-to-expand list. `interactive_payload` is required and
is one of two shapes, keyed by `kind`:

```jsonc
// reply buttons — 1 to 3
{
  "to": "+14155550123",
  "type": "interactive",
  "interactive_payload": {
    "kind": "buttons",
    "body": "How can we help?",       // required, ≤ 1024 chars
    "header": "Support",              // optional, ≤ 60 chars
    "footer": "Reply within minutes", // optional, ≤ 60 chars
    "buttons": [
      { "id": "track_order", "title": "Track order" }, // title ≤ 20 chars
      { "id": "talk_to_human", "title": "Talk to a human" }
    ]
  }
}

// list — 1 to 10 rows total, across up to 10 sections
{
  "to": "+14155550123",
  "type": "interactive",
  "interactive_payload": {
    "kind": "list",
    "body": "Pick a topic",
    "button_label": "Choose",          // required, ≤ 20 chars
    "sections": [
      {
        "title": "Billing",            // optional section header
        "rows": [
          { "id": "invoice", "title": "Get an invoice", "description": "PDF, sent by email" } // title ≤ 24, description ≤ 72 chars
        ]
      }
    ]
  }
}
```

Button ids and list row ids must be non-empty and unique within the
payload — they're echoed back in the inbound webhook/message when the
recipient taps one, so the automation reading that reply can branch on
`id`. A malformed payload (missing body, too many buttons/rows, a field
over its length limit, a duplicate id) is rejected with `400 bad_request`
before any Meta call is made.

Response (201):

```json
{
  "data": {
    "message_id": "…",
    "whatsapp_message_id": "wamid.…",
    "conversation_id": "…",
    "contact_id": "…",
    "contact_created": true
  }
}
```

Domain error codes beyond the table above:

| Code                      | Status | Meaning                                                                                                                                                            |
| ------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `whatsapp_not_configured` | 400    | The resolved channel has no working WhatsApp connection                                                                                                            |
| `meta_error`              | 502    | The request reached Meta and it rejected the send                                                                                                                  |
| `template_malformed`      | 500    | The stored template shape can't be built into a send                                                                                                               |
| `unsupported_by_channel`  | 400    | The message type isn't supported on the resolved channel (e.g. a template on a QR instance)                                                                        |
| `cold_send_limit`         | 429    | Rate-limited re-engagement outside the messaging window — see below                                                                                                |
| `quota_exceeded`          | 403    | Sending to a brand-new phone number would create a contact past the account's plan quota (SPEC 059) — only reachable when the deployment has plan quotas turned on |

**`cold_send_limit` (WhatsApp QRCode channels only).** WhatsApp Oficial
(Cloud API) tracks Meta's 24h customer-service window and falls back to
templates outside it, same as the dashboard. A **WhatsApp QRCode**
channel (Evolution) has no such window, so outbound-to-a-cold-contact is
throttled instead (SPEC 049 §6.2, D-1): a per-instance daily cap (lower
while the instance is still "warming up"), an hourly cap, and a minimum
interval between cold sends. Calling `/api/v1/messages` against a QR
channel outside these limits returns `429 cold_send_limit` with a
`Retry-After` header — **this path always blocks** the call. This is
stricter than the inbox: a human agent sending the same cold message from
the dashboard is only warned, never blocked, because stalling an agent
mid-conversation is worse than the marginal risk of one manual send; an
API caller that got a silent `200` would just keep sending.

### `GET /api/v1/contacts`

List contacts, newest first. Scope: `contacts:read`. Paginated (see
[Pagination](#pagination)). Optional filters: `?search=` (matches name
or phone), `?tag=<tagId>` (a tag id; anything else is `400`) and
`?updated_since=` — an RFC 3339 date (`2026-12-01`, midnight UTC) or
date-time **with** a time zone (`2026-12-01T10:00:00Z`,
`2026-12-01T10:00:00-03:00`); a time without a zone is `400`. Encode
`+` as `%2B` in the URL. `updated_at` moves when the contact's fields,
consent, tags or custom fields change through the API.

```json
{
  "data": [
    {
      "id": "…",
      "phone": "+14155550123",
      "name": "Jane Doe",
      "email": null,
      "company": "Acme",
      "avatar_url": null,
      "tags": [{ "id": "…", "name": "vip", "color": "#3b82f6" }],
      "consent": {
        "status": "opted_in",
        "source": "manual",
        "updated_at": "…"
      },
      "custom_fields": [{ "id": "…", "name": "Plan", "value": "Gold" }],
      "created_at": "…",
      "updated_at": "…"
    }
  ],
  "meta": { "next_cursor": "…" }
}
```

`consent.status` is `opted_in`, `opted_out` or `unknown` (never
declared); `opted_out` contacts never enter marketing broadcasts.

### `POST /api/v1/contacts`

Create a contact. Scope: `contacts:write`. `phone` (E.164) is required;
`name`, `email`, `company`, and `tags` (an array of tag names, created
if missing) are optional. **Find-or-create by phone:** an existing
match returns `200` with the existing contact; a new contact returns
`201`. The response body is the serialized contact (same shape as the
list rows above).

On a deployment with plan quotas turned on (SPEC 059), creating a
contact past the account's `contacts` limit fails with
`403 quota_exceeded` instead of `201` — nothing is written. Finding an
existing contact by phone never hits the quota, since it doesn't
create anything.

The phone is normalized (digits with country code) but not checked
against Brazilian area codes — the dashboard form is stricter on
purpose. Honours [`Idempotency-Key`](#idempotency). Contact endpoints
have no `dry_run`: `?dry_run=true` is `400`.

### `GET` / `PATCH` / `DELETE /api/v1/contacts/{id}`

Read, update or delete one contact. Scopes: `contacts:read` /
`contacts:write` / `contacts:delete`. A contact in another account
returns `404`.

`PATCH` updates only the fields you send:

| Field                      | Effect                                                                                                                                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `email`, `company` | String sets it, `null` clears it                                                                                                                                                                                                              |
| `tags`                     | Array of tag names: **replaces** all the contact's tags (missing tags are created). To add or remove one tag without touching the others, use the endpoints below                                                                             |
| `custom_fields`            | Object `{ "<field id or name>": value }` (name is case-insensitive; see `GET /api/v1/custom-fields`). Value is a string, number or boolean (stored as text); `null` or `""` clears it. Fields you don't name are untouched. Up to 50 per call |
| `consent`                  | `{ "status": "opted_in" }` or `{ "status": "opted_out" }` — same rules as the dashboard toggle; recorded in the consent trail with source `api`                                                                                               |

A `custom_fields` key that matches no field of the account, or two
fields that differ only by case, fails with `400 invalid_reference`
and nothing is written; `error.details` has `unknown_fields` and
`ambiguous_fields`. The response is the updated contact. The parts of
one call are written in order (fields, tags, custom fields, consent),
not in a single transaction: after a `500`, read the contact before
retrying, since the first parts may already be saved.

```bash
curl -X PATCH https://your-instance.example.com/api/v1/contacts/{id} \
  -H "Authorization: Bearer wacrm_…" -H "Content-Type: application/json" \
  -d '{ "custom_fields": { "Plan": "Gold" }, "consent": { "status": "opted_out" } }'
```

`DELETE` is irreversible and has the same effect as deleting in the
dashboard: conversations (and their messages), notes, tags, custom
field values and **form responses** go with the contact; deals,
broadcast recipients and flow runs stay, with the contact removed. The
response says how many of each, counted just before the delete:

```json
{
  "data": {
    "id": "…",
    "deleted": true,
    "removed": {
      "conversations": 1,
      "messages": 42,
      "notes": 0,
      "tags": 2,
      "custom_values": 3,
      "form_responses": 1
    },
    "unlinked": { "deals": 1, "broadcast_recipients": 4, "flow_runs": 0 }
  }
}
```

In the account's activity log, creating, editing and deleting a contact
appear as `system` (a database trigger records them); tag changes and
consent changes made through the API appear under the API key's name.

### `POST /api/v1/contacts/{id}/tags`

Add tags without removing the others. Scope: `contacts:write`. Body:
`{ "tags": ["vip", "lead"] }` — up to 50 tag names, up to 100
characters each, created when missing. Tags the contact already has are
left alone. Returns the contact.

### `DELETE /api/v1/contacts/{id}/tags/{tag}`

Remove one tag. Scope: `contacts:write`. `{tag}` is the tag id or its
name (case-insensitive, URL-encoded). A tag that does not exist in the
account is `404`; a tag the contact does not have is `200` with
`removed: false`. Returns `{ "contact": { … }, "removed": true }`.

### Account catalogs (`account:read`)

Read-only lists with the ids other endpoints and automations need. Not
paginated; `GET` only.

| Endpoint                    | Returns                                                                                                                                                                                                                                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/templates`     | **Approved** WhatsApp templates: `id`, `name`, `language`, `category`, `waba_id`, `header_type`, `header_text`, `body_text`, `footer_text`, `buttons`. `?channel_id=` keeps only what that channel can send (its WhatsApp Business Account plus legacy templates); a QR Code channel returns `[]`; a channel outside the account is `400` |
| `GET /api/v1/tags`          | `id`, `name`, `color`                                                                                                                                                                                                                                                                                                                     |
| `GET /api/v1/custom-fields` | `id`, `name`, `type`, `options` — the keys `PATCH /api/v1/contacts/{id}` accepts in `custom_fields`                                                                                                                                                                                                                                       |
| `GET /api/v1/pipelines`     | `id`, `name`, `stages` (`id`, `name`, `position`, `color`, ordered by `position`)                                                                                                                                                                                                                                                         |
| `GET /api/v1/members`       | Members a conversation can be assigned to (owner, admin, agent): `user_id`, `name`, `role`. Never the e-mail                                                                                                                                                                                                                              |

### `GET /api/v1/conversations`

List conversations, newest first. Scope: `conversations:read`.
Paginated. Optional filters: `?status=` (`open` / `pending` / `closed`),
`?contact_id=`, and `?channel_id=` (SPEC 049 §5.4 — which of the
account's channels the conversation belongs to). Each conversation
embeds its contact + tags and includes `channel_id` in the response.

### `GET /api/v1/conversations/{id}`

Read one conversation. Scope: `conversations:read`. `404` if it belongs
to another account.

### `GET /api/v1/conversations/{id}/messages`

List a conversation's messages, newest first. Scope: `messages:read`.
Paginated. Each message includes its `direction` (`inbound` /
`outbound`), `status` (delivery state), `whatsapp_message_id`,
`content_*`, `is_favorite` (read-only — see the retention note below),
and `deleted_at` / `deletion_scope` / `deletion_actor` (read-only — see
the deletion note below). The conversation is verified to belong to
your account first (`404` otherwise).

**Message history can be pruned.** Accounts may configure a message
retention policy (per channel type) that periodically removes older
messages — a message an agent marked as a favorite is never removed by
that policy, which is what `is_favorite` reflects. An integration that
pages through this endpoint expecting an immutable, ever-growing
history should account for the total count going down between polls
instead of treating that as a bug on your end.

**A message can be marked as deleted.** An agent can delete a message
they sent (or the contact can delete one of their own from their
phone); the row stays in the history for the record instead of
disappearing. `deleted_at` is `null` unless that happened; when set,
`deletion_scope` says what the outcome was on the channel
(`revoked` — actually removed from the contact's device, WhatsApp
QRCode channel only; `not_supported` — the official Meta channel has no
delete-for-everyone endpoint, so only marked here; `revoke_failed` —
the QRCode channel's delete request was rejected) and `deletion_actor`
says who deleted it (`agent` or `contact`). There is no `DELETE`
endpoint on this API — deleting a message is only available from the
inbox UI. An admin can additionally purge a message from the system
entirely (not just mark it); a purged message stops appearing here at
all, the same as if it never existed.

### `POST /api/v1/broadcasts`

Launch a template broadcast to a list of recipients. Scope:
`broadcasts:send`. The broadcast + its recipient rows are persisted
immediately and the sends fan out in the background, so the call
returns fast — poll `GET /api/v1/broadcasts/{id}` for progress.

```bash
curl -X POST https://your-crm.example.com/api/v1/broadcasts \
  -H "Authorization: Bearer wacrm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{
        "name": "July promo",
        "template_name": "promo_july",
        "template_language": "en_US",
        "channel_id": "…",
        "recipients": [
          { "to": "+14155550123", "params": ["Jane"] },
          { "to": "+14155550124" }
        ]
      }'
```

Recipients are capped at **1000 per request** — split larger sends.
Invalid phone numbers are dropped and counted as `rejected`.

A blank value in `params` for a placeholder the template body uses marks
that recipient `failed` without calling Meta.

`channel_id` (SPEC 064, optional) picks which official number sends
this broadcast — see `channels` on [`GET /api/v1/me`](#get-apiv1me).
Omit it to use the account's default Cloud number; either way, the
number is resolved and **recorded** on the broadcast immediately, and
never changes later even if the account's default number changes
afterward.

**Template and channel must belong to the same WhatsApp Business
Account.** `template_name` is validated against the WABA of the
resolved `channel_id` (SPEC 065 D-3) _before_ any recipient row is
created — Meta scopes templates per WABA, so a template approved on
one number doesn't exist on another. A mismatch fails the whole
request with `400 template_waba_mismatch` (nothing is created): pick a
template that belongs to the chosen channel's WABA, or send through
the number that has it.

**Header media belongs to the account.** This launch takes the header
media from the template. If the template's header points to a file in
this CRM's private storage that is not a file of this account, the
request fails with `400 invalid_reference` before anything is created
(re-upload the header in the template). External `https` URLs are used as
is.

The fan-out itself runs in the background after the response is sent, with
a soft 60-second budget — comfortable for a typical batch, but a request
near the 1000-recipient cap can exceed it. That's a best-effort bound, not
a guarantee: there is no durable retry queue yet (tracked in
[Roadmap](#roadmap)), so recipients still `pending` when the budget runs
out stay `pending` — `GET /api/v1/broadcasts/{id}` will show a count that
stalls short of `total_recipients` rather than resuming on its own. For
anything close to the cap, prefer splitting into a few smaller requests
over one call at the limit. Response (202):

```json
{
  "data": {
    "broadcast_id": "…",
    "channel_id": "…",
    "status": "sending",
    "total_recipients": 2,
    "accepted": 2,
    "rejected": 0
  }
}
```

This immediate launch honours `Idempotency-Key` (a retry never sends
twice) and refuses `?dry_run=true` with `400` — it cannot simulate, and
ignoring the parameter would send for real. Otherwise its contract is
unchanged. It does **not** check the send window, opt-outs or the Meta
24 h tier; the [draft path](#broadcast-drafts-broadcastswrite--broadcastssend)
(`draft: true`, then `…/send` or `…/schedule`) does. With `"draft": true`
in the body this same endpoint creates a draft instead (scope
`broadcasts:write`, see below); a key needs `broadcasts:send` for the
launch and `broadcasts:write` for the draft.

### `GET /api/v1/broadcasts/{id}`

Broadcast status + counts. Scope: `broadcasts:read` **or**
`broadcasts:send`. `status` moves `sending` → `sent`;
`delivered_count` / `read_count` keep climbing as Meta delivery
webhooks arrive. `404` for another account's broadcast (and for an id
that is not a UUID).

```json
{
  "data": {
    "id": "…",
    "name": "July promo",
    "status": "sending",
    "source": "dashboard",
    "template_name": "promo_july",
    "template_language": "en_US",
    "template_variables": {},
    "channel_id": "…",
    "header_media_url": null,
    "audience": null,
    "scheduled_at": null,
    "scheduled_timezone": null,
    "window_override": false,
    "check_before_send": false,
    "ab_test": null,
    "total_recipients": 2,
    "sent_count": 1,
    "delivered_count": 1,
    "read_count": 0,
    "replied_count": 0,
    "failed_count": 0,
    "created_at": "…",
    "updated_at": "…"
  }
}
```

`status` is one of `draft` / `scheduled` / `sending` / `sent` /
`failed` / `streaming` (a webhook funnel) / `awaiting_check` (a
dashboard "check numbers before sending" campaign). The immediate
`POST /api/v1/broadcasts` starts at `sending`; a draft moves to
`scheduled` or `sending` through `…/schedule` and `…/send`.

`audience` is the stored filter in the same shape the draft endpoints
take (`all`, `tags`, `custom_field`), `{ "type": "staged" }` for a fixed
recipient list (`recipients` of a draft, or a list imported in the
dashboard), or `null` (the immediate launch, or a draft without one).
`ab_test` is `{ "variant": "A" | "B", "parent_broadcast_id",
"split_percent" }` on a dashboard A/B test. `source` is `dashboard`
for every campaign (API ones included) and `webhook` for an inbound
webhook funnel. SPEC 090 F7 only **added** fields (`source`,
`template_variables`, `header_media_url`, `audience`, `scheduled_at`,
`scheduled_timezone`, `window_override`, `check_before_send`,
`ab_test`); every field returned before is still there.

`channel_id` is `null` on a broadcast created before multi-number
support (SPEC 064) shipped — it predates the column and was never
attributed to a specific number.

### Broadcast drafts (`broadcasts:write` / `broadcasts:send`)

A draft is a broadcast that has not gone out. Build it, review it with
`GET`, then schedule it or send it — the same path the dashboard uses:
send window, opt-out by template category, the Meta 24 h tier of the
number, paced fan-out and the broadcast audit trail. Plan item
`broadcasts_enabled` (absent = allowed, `false` = `403
feature_not_in_plan`) on every endpoint of this section and on `GET
/api/v1/broadcasts`; not on the immediate launch nor on `GET …/{id}`.

| Endpoint                                  | Scope              | What it does                                                       |
| ----------------------------------------- | ------------------ | ------------------------------------------------------------------ |
| `GET /api/v1/broadcasts`                  | `broadcasts:read`  | List, newest first; `?status=`, `limit`, `cursor`                  |
| `POST /api/v1/broadcasts` + `draft: true` | `broadcasts:write` | Create a draft (`201`). Never sends                                |
| `PATCH /api/v1/broadcasts/{id}`           | `broadcasts:write` | Edit a `draft` or a `scheduled` broadcast; never changes its state |
| `DELETE /api/v1/broadcasts/{id}`          | `broadcasts:write` | Delete a `draft` (a sent broadcast is history)                     |
| `POST /api/v1/broadcasts/{id}/cancel`     | `broadcasts:write` | Unschedule: `scheduled` → `draft`                                  |
| `POST /api/v1/broadcasts/{id}/schedule`   | `broadcasts:send`  | Schedule a `draft` (scheduling is sending, later)                  |
| `POST /api/v1/broadcasts/{id}/send`       | `broadcasts:send`  | Send a `draft` now (`202`); poll `GET …/{id}`                      |

**State rules.** Every transition is conditional on the state read, so
two concurrent calls never both win: the loser gets `409 invalid_state`
with `details.status` (the current one).

| State       | `PATCH`                 | `cancel`      | `DELETE` | `schedule`        | `send`          |
| ----------- | ----------------------- | ------------- | -------- | ----------------- | --------------- |
| `draft`     | yes                     | 409           | yes      | yes → `scheduled` | yes → `sending` |
| `scheduled` | yes, audience unchanged | yes → `draft` | 409      | 409               | 409             |
| any other   | 409                     | 409           | 409      | 409               | 409             |

To send a scheduled broadcast now: `cancel`, then `send`. A webhook
funnel (`source: "webhook"`) and the B variant of an A/B test are `409`
everywhere (operate on the A variant). An A/B test or a "check numbers
before sending" campaign is built in the dashboard: the API can only
unschedule and delete it (`409` with `details.reason` = `ab_test` /
`check_before_send` otherwise). A draft with no audience cannot be
scheduled or sent (`409`, `details.reason: "no_audience"`).

**Create a draft** — `POST /api/v1/broadcasts` with `"draft": true`:

```json
{
  "draft": true,
  "name": "July promo",
  "template_name": "promo_july",
  "template_language": "pt_BR",
  "channel_id": "…",
  "template_variables": { "1": { "type": "field", "value": "name" } },
  "header_media_url": "https://cdn.example.com/july.jpg",
  "audience": { "type": "tags", "tag_ids": ["…"], "exclude_tag_ids": ["…"] }
}
```

Send **exactly one** of:

- `audience` — a filter, resolved when the broadcast is sent. `type`
  is `all`, `tags` (with `tag_ids`) or `custom_field` (with
  `custom_field: { field_id, operator, value }`, operator `is`,
  `is_not` or `contains`); each takes an optional `exclude_tag_ids`.
- `recipients` — a fixed list of 1–1000 `{ "to": "+5511…" }`. Invalid
  numbers fail the request (`400`, with the index); repeats are
  dropped. **No per-recipient `params`** (`400`): placeholders come from
  `template_variables`, the same for everyone. The list is triaged like
  a spreadsheet imported in the dashboard: contacts that received a
  marketing message within the account's cooldown are left out, and a
  number without a contact becomes one when the broadcast is sent
  (counts against the contacts quota).

`template_language` defaults to `en_US`; `name` to the template name.
`template_variables` maps each placeholder to `{ "type": "static" |
"field" | "custom_field", "value", "fallback"? }`. `fallback` is used
when the contact has the `field` / `custom_field` empty (a `name` that is
just the contact's own phone number, as stored when no name was given,
counts as empty); with no value and no fallback, that recipient is marked
`failed` and nothing is sent to them. Every id (channel, tags, custom
field — also inside `template_variables`) must be of the account, or
the request fails with `400 invalid_reference` and
`details.references: [{ "path", "kind", "id" }]`. A
`header_media_url` that points to a file in this deployment's private
storage must be one of this account's files (`kind: "media"` otherwise;
a path that tries to leave the account folder — `..`, `%2e%2e`, `\` — is
refused the same way); an external URL is used as is. The template must
exist in the account (`400 template_not_found`). Which number's WABA
has it is checked when scheduling or sending. `?dry_run=true` returns
what would be created, with `estimated_recipients` (opt-outs and dead
numbers excluded) for a filter audience. Response `201`: the broadcast,
`status: "draft"`. `Idempotency-Key` honoured.

**Edit** — `PATCH /api/v1/broadcasts/{id}`, only the keys sent:
`name`, `template_name`, `template_language`, `channel_id`,
`template_variables`, `header_media_url`, `audience`. `status`,
`scheduled_at`, `draft` and `recipients` are refused (`400`) — the
state changes only through `schedule`/`send`/`cancel`, and a recipient
list only at creation. The audience of a `scheduled` broadcast, or of a
draft with a fixed recipient list, cannot change: `409
staged_audience`. Changing the template or number of a scheduled
broadcast is checked against that number's WABA again.
`?dry_run=true` supported.

**Delete** — `DELETE /api/v1/broadcasts/{id}`: only a `draft` (an A/B
draft takes its B variant along). `200 { "id", "deleted": true }`.

**Unschedule** — `POST /api/v1/broadcasts/{id}/cancel`: only a
`scheduled` broadcast; it goes back to `draft` with `scheduled_at`,
`scheduled_timezone` and `window_override` cleared (an A/B test: the A
variant first, then B). If the scheduler already picked it up, the
answer is `409 invalid_state` with `details.status: "sending"` — it
went out. A send already in progress cannot be stopped. Recorded as
`broadcast.canceled`. `200` with the broadcast.

**Schedule** — `POST /api/v1/broadcasts/{id}/schedule`:

```json
{
  "scheduled_at": "2026-12-08T12:00:00-03:00",
  "time_zone": "America/Sao_Paulo",
  "window_override": false
}
```

`scheduled_at` must be 1 minute to 90 days ahead (`400
schedule_in_past` / `schedule_too_far`); `time_zone` (IANA, default
`America/Sao_Paulo`) is where the send window is checked. The window is
weekdays 09:00–20:00: outside it the answer is `409
outside_send_window` with `details.suggested_at` (the next opening),
unless `window_override: true`, which is recorded in the audit trail.
The audience, opt-outs and the Meta tier are resolved at send time.
`200` with the broadcast (`status: "scheduled"`).

**Send now** — `POST /api/v1/broadcasts/{id}/send`, optional body `{
"time_zone", "window_override" }` with the same window rule. The
audience is resolved, opted-out contacts (marketing templates) and dead
numbers are excluded, and the recipient rows are written before the
answer; the messages go out in the background, paced like the
dashboard. More contacts than the number's Meta 24 h tier allows per
broadcast: `409 messaging_limit_exceeded` (nothing sent). Response
`202`:

```json
{
  "data": {
    "broadcast_id": "…",
    "status": "sending",
    "channel_id": "…",
    "total_recipients": 120,
    "accepted": 118,
    "rejected": 2,
    "excluded_opted_out": 5,
    "excluded_invalid_whatsapp": 1
  }
}
```

`schedule` and `send` honour `Idempotency-Key` and `?dry_run=true`,
and are charged to the launch budget (5 per minute per key); their dry
run is charged to the configuration budget (20 per minute) instead. Two calls
on the same draft never send twice: the second is `409 invalid_state`.

They schedule or send **the draft as they read it**. If a `PATCH` lands
between that read and the state change, nothing is scheduled or sent and
the answer is `409 invalid_state` with `details: { "status": "draft",
"reason": "modified" }`: read the draft again and repeat the call (the
`PATCH` is kept). A `PATCH` to a `scheduled` broadcast is what goes out:
the scheduler skips a broadcast edited after it was picked up and sends
it on its next run, with the new content. The header media is checked
again here: a file of another account is `400 invalid_reference`
(`details.references[0].kind: "media"`), even for a draft built in the
dashboard.

**Errors specific to broadcasts.** `409 messaging_limit_exceeded` is
the Meta 24 h tier of the number (wait for it to reset or send to
fewer contacts); `403 quota_exceeded` stays the **plan** quota (e.g.
`details.metric: "contacts"` when a recipient list would create more
contacts than the plan allows). The immediate launch keeps its own
codes.

### Forms (`forms:read` / `forms:write` / `forms:delete`)

Capture forms: build, publish, link and read responses. Every form
endpoint requires the **`forms_enabled`** plan item, read strictly — a
plan that does not list it answers `403 feature_not_in_plan`. A form or
response of another account is `404`. Uploading logos and images is
dashboard-only.

| Endpoint                                   | Scope          | Does                                                                             |
| ------------------------------------------ | -------------- | -------------------------------------------------------------------------------- |
| `GET /api/v1/forms`                        | `forms:read`   | List forms, newest first. Paginated; `?status=draft\|published\|archived`        |
| `POST /api/v1/forms`                       | `forms:write`  | Create a form — always a **draft**. Body `{ template?, locale?, name? }`. `201`  |
| `GET /api/v1/forms/schema`                 | `forms:read`   | JSON Schema of the bodies below and of each block type, with an example per type |
| `GET /api/v1/forms/{id}`                   | `forms:read`   | The form and its ordered blocks (`fields`)                                       |
| `PUT /api/v1/forms/{id}`                   | `forms:write`  | Edit name, slug, locale, description, theme, settings, scoring bands, AI offer   |
| `DELETE /api/v1/forms/{id}`                | `forms:delete` | Delete a form that is not published and has no responses                         |
| `PUT /api/v1/forms/{id}/fields`            | `forms:write`  | Replace the **full** ordered block list; returns `{ fields, version }`           |
| `POST /api/v1/forms/{id}/publish`          | `forms:write`  | `draft` → `published`, after the full validation                                 |
| `POST /api/v1/forms/{id}/unpublish`        | `forms:write`  | `published` → `draft` (responses stay)                                           |
| `POST /api/v1/forms/{id}/archive`          | `forms:write`  | `draft`/`published` → `archived` (leaves the `forms` quota)                      |
| `POST /api/v1/forms/{id}/restore`          | `forms:write`  | `archived` → `draft` (counts in the `forms` quota again)                         |
| `POST /api/v1/forms/{id}/duplicate`        | `forms:write`  | Copy as a new draft, new slug, no responses. Body `{ name? }`. `201`             |
| `GET /api/v1/forms/{id}/responses`         | `forms:read`   | List responses, newest first. Paginated                                          |
| `GET /api/v1/forms/{id}/responses/{rid}`   | `forms:read`   | One response, with signed download URLs for its files                            |
| `POST /api/v1/forms/{id}/responses/delete` | `forms:delete` | Erase responses and their files: `{ ids: [...] }` (1 to 500) or `{ all: true }`  |
| `POST /api/v1/forms/{id}/links`            | `forms:write`  | Link to a published form: personal (`contact_id`) or generic                     |

**Drafts and validation.** A draft accepts incomplete blocks. Publishing,
and any edit (`PUT`) of a form that is already published, runs the same
validation as the dashboard: a phone block as identity, unique keys,
valid scoring bands and so on. A failure is `422 validation_failed`
with `details.issues`; `?dry_run=true` returns the same issues without
saving (see [Dry run](#dry-run)). `GET /api/v1/forms/schema` is the
reference for each block: send a block's `id` in `PUT …/fields` to keep
it (its responses keep pointing at it), omit it to create one.

**States.** A transition from the wrong state, editing an archived
form, or deleting a published one is `409 invalid_state` with
`details.status` (the current one). Deleting a form that has responses
is `409 form_has_responses` with `details.count` — erase them first.
A `slug` already used in the deployment is `409 slug_taken`.

**Quotas.** On a deployment with plan quotas on, creating, duplicating
or restoring past the `forms` limit is `403 quota_exceeded` with
`details { metric, used, limit }`; nothing is written.

**Responses.** `GET …/responses` filters by `?status=` (comma list of
`partial`, `completed`, `abandoned`), `?band=` (band key), `?since=`
(ISO 8601: started at or after) and `?contact_id=`. Each response has
`answers` (keyed by block `key`), `score`, `band_key`, `source`, `utm`,
`started_at`, `completed_at` and `contact` (`id`, `name`, `phone`). The
IP hash, user agent and resume token are never returned. On
`GET …/responses/{rid}`, uploaded files come in `files[]` with a
download `url` valid for **10 minutes** (`Cache-Control: no-store`).
Erasing responses gives their bytes back to the upload quota; the
monthly response counter does not go back.

**Links.** `POST …/links` with `{ contact_id, source?, ttl_days? }`
returns a personal link whose signed token identifies the contact (no
phone asked); `source` is one of `link`, `inbox`, `broadcast`,
`automation`, `flow`, `portal`, `ai`, `api` (default) or `embed`, and
`ttl_days` goes from 1 to 365 (default: the form's setting). Without
`contact_id` it returns the generic link `/f/<slug>` (`expires_at:
null`); a form with `settings.accept_generic_link: false` only opens
through personal links, so asking it for a generic one is `409
invalid_state`. Only published forms (`409
invalid_state`). The link uses the deployment's public address
(`NEXT_PUBLIC_SITE_URL`), never the caller's host. A deployment without
`FORM_LINK_SECRET` answers `503 form_link_secret_missing` for personal
links.

```json
{
  "data": {
    "url": "https://your-crm.example.com/f/lead?t=…",
    "expires_at": "2026-12-31T12:00:00.000Z",
    "contact_id": "…"
  }
}
```

Form writes are [configuration writes](#rate-limits) (20/min), except
`links`. `POST /forms` and `POST …/duplicate` honour
[`Idempotency-Key`](#idempotency). Changes made through the API appear in
the account's activity log under the API key's name: `form.created`
(with `duplicated_from` on a copy), `form.updated`, `form.published`,
`form.unpublished`, `form.archived`, `form.restored`, `form.deleted`
and `form.responses_deleted`.

### Automations (`automations:read` / `automations:write`)

No-code automations: a trigger (new message, new contact, tag added,
keyword, schedule…) and an ordered tree of steps (send a message, tag,
assign, create a deal, wait, condition with `yes`/`no` branches…).
Automations have **no plan item**. An automation of another account is
`404`.

| Endpoint                                   | Scope               | Does                                                                                               |
| ------------------------------------------ | ------------------- | -------------------------------------------------------------------------------------------------- |
| `GET /api/v1/automations`                  | `automations:read`  | List automations, newest first. Paginated; `?is_active=true\|false`, `?trigger_type=`              |
| `POST /api/v1/automations`                 | `automations:write` | Create an automation — always **inactive**. `201` with the automation and its steps                |
| `GET /api/v1/automations/schema`           | `automations:read`  | JSON Schema of the bodies, of each `trigger_config` and `step_config`, templates, activation rules |
| `GET /api/v1/automations/{id}`             | `automations:read`  | The automation and its step tree (`steps[]`, conditions carry `branches.yes` / `branches.no`)      |
| `PATCH /api/v1/automations/{id}`           | `automations:write` | Change `name`, `description`, `trigger_type`, `trigger_config`, `channel_id` and/or `steps`        |
| `DELETE /api/v1/automations/{id}`          | `automations:write` | Delete the automation and its steps. Returns `{ id, deleted: true }`                               |
| `POST /api/v1/automations/{id}/duplicate`  | `automations:write` | Copy as a new **inactive** automation named `"<name> (Copy)"`, same `channel_id`. No body. `201`   |
| `POST /api/v1/automations/{id}/activate`   | `automations:write` | Turn it on, after the full validation                                                              |
| `POST /api/v1/automations/{id}/deactivate` | `automations:write` | Turn it off (nothing is deleted)                                                                   |

**Bodies.** `POST` takes `{ name, trigger_type, description?,
trigger_config?, channel_id?, steps? }`, or `{ template, … }` to start
from one of the templates in `GET …/schema` (the template fills only
the fields not sent, and is ignored when `steps` is sent non-empty; an
unknown slug is `400 unknown_template`). `PATCH` takes any of the same fields (at least one);
`steps`, when sent, **replaces the whole tree**. Each step is `{
step_type, step_config, branches? }` — `branches` only on a `condition`
step — and step ids are never accepted (the tree is rewritten with new
ids, returned in the answer). A `PATCH` saves the fields and the steps
in one transaction: on any error nothing changes, so an automation is
never left without its steps. Unknown fields and wrong types are `400
bad_request`. `channel_id: null` (or absent) means every number; an id
of another account is `400 channel_not_in_account`.

**On and off.** `is_active` is not a body field: sending it to `POST`
or `PATCH` is `400 bad_request` — use `…/activate` and `…/deactivate`.
Activating, and any `PATCH` of an automation that is active, runs the
same validation as the dashboard (at least one step, each step's
required config, the trigger's config); a failure is `422
validation_failed` with `details.issues` and nothing changes. Some
issues are only warnings (`severity: "warning"`) and do not block.
Activating an active automation, or deactivating an inactive one, is a
`200` that changes nothing.

**Concurrent changes.** An automation is only activated, or an active
one saved, if it is still exactly as it was validated: when another
request saved it in between, `…/activate` and `PATCH` answer `409
invalid_state` with `details.reason: "modified"` and nothing changes.
A `PATCH` or `…/deactivate` answers the same `409` when another request
activated or deactivated the automation after this one read it. Read it again and
repeat; an active automation always has steps that passed the
validation.

**Runs waiting on a `wait` step.** Replacing the steps keeps the runs
that are parked on a `wait`: each one resumes after the `wait` at the
same place in the new tree (same position at the root, same branch and
position inside each condition). When there is no longer a `wait` at
that place, the run is cancelled rather than resumed at the wrong step:
its execution log is marked `failed` with a reason starting with
`automation_steps_changed`, and the `automation.updated` activity
carries `metadata.waits_cancelled`.

**References.** Every id named in `trigger_config` or a step — tags,
pipelines and stages (the stage must be of that pipeline), members
(`assign_conversation`, with a role that can take conversations),
custom fields (`update_contact_field` with `custom:<id>`) and fallback
channels — must belong to the account; otherwise `400
invalid_reference` with `details.references` (`[{ path, kind, id }]`).
Use the [account catalogs](#account-catalogs-accountread) to find them.

Automation writes are [configuration writes](#rate-limits) (20/min) and
accept [`?dry_run=true`](#dry-run), except `DELETE`. `POST /automations`
and `POST …/duplicate` honour [`Idempotency-Key`](#idempotency). Changes
made through the API appear in the account's activity log under the API
key's name: `automation.created`, `automation.updated`,
`automation.enabled`, `automation.disabled` and `automation.deleted`.

### Flows (`flows:read` / `flows:write`)

Conversational flows (chatbots): build the node graph, turn it on and
off, and read its runs. Every flow endpoint checks the **`flows_enabled`**
plan item **non-strictly** — only a plan that sets it to `false` answers
`403 feature_not_in_plan`; a plan that does not mention it allows flows.
A flow of another account is `404`.

| Endpoint                             | Scope         | Does                                                                                        |
| ------------------------------------ | ------------- | ------------------------------------------------------------------------------------------- |
| `GET /api/v1/flows`                  | `flows:read`  | List flows, newest first. Paginated; `?status=draft\|active\|archived`                      |
| `POST /api/v1/flows`                 | `flows:write` | Create a flow — always a **draft**. Body `{ name, … }` or `{ template_slug, name? }`. `201` |
| `GET /api/v1/flows/templates`        | `flows:read`  | Ready-made flows to start from: `slug`, `name`, `description`, `trigger_type`, `node_count` |
| `GET /api/v1/flows/schema`           | `flows:read`  | JSON Schema of the bodies, of each node type and trigger, with an example per type          |
| `GET /api/v1/flows/{id}`             | `flows:read`  | The flow and its nodes                                                                      |
| `PUT /api/v1/flows/{id}`             | `flows:write` | Edit the header; sending `nodes` replaces the **whole** graph                               |
| `DELETE /api/v1/flows/{id}`          | `flows:write` | Delete the flow; its nodes and runs go with it                                              |
| `POST /api/v1/flows/{id}/activate`   | `flows:write` | Run the full check (graph + channel) and turn the flow on                                   |
| `POST /api/v1/flows/{id}/deactivate` | `flows:write` | Back to `draft`, from any state (an archived flow included)                                 |
| `GET /api/v1/flows/{id}/runs`        | `flows:read`  | Runs of the flow, newest first. Paginated                                                   |

**Creating.** `POST /flows` takes `{ name, description?, trigger_type?,
trigger_config?, channel_id? }` for an empty flow, or `{ template_slug,
name? }` to clone one of `GET …/templates` (an unknown slug is `400
unknown_template`). `trigger_type` is `keyword`, `first_inbound_message`
or `manual`.

**Drafts and activation.** A draft accepts an incomplete graph.
Activating runs the same check as the dashboard — entry node, each
node's `config`, the WhatsApp interactive limits, the trigger and the
flow's channel — and fails with `422 validation_failed` and
`details.issues` (`{ path, message }`; `path` is
`nodes[<node_key>].<field>`, `trigger_config.<field>` or a flow field).
A `PUT` on an **active** flow checks the resulting flow the same way and
saves nothing on failure, so the API never leaves an invalid flow
running. `?dry_run=true` returns the same issues without saving (see
[Dry run](#dry-run)). The state only changes through `…/activate` and
`…/deactivate`: `status` or `is_active` in a `POST`/`PUT` body is `400`.
Activating a flow that is already active checks it again and keeps it
on.

**Concurrent changes.** A `PUT` saves the header and the nodes in one
transaction: it applies whole or not at all. Activating only takes
effect if the flow is still exactly as it was checked: when a `PUT`
saved it in between, `…/activate` answers `409 invalid_state` with
`details: { "status": …, "reason": "modified" }` and nothing changes.
A `PUT` answers the same `409` when another request activated or
deactivated the flow after this one read it — or, on an active flow,
saved it. Read the flow again and repeat; the active graph is always
one that passed the check.

**Nodes.** `nodes: [{ node_key, node_type, config, position_x?,
position_y? }]` in a `PUT` replaces every node; `entry_node_id` names the
`node_key` the flow starts at. `GET /api/v1/flows/schema` is the
reference for each `node_type` and trigger. A `set_tag` node's `tag_id`
must be a tag of the account and a `handoff` node's `assign_to` an
assignable member of it (`GET /api/v1/tags`, `/members`), and a
`send_media` node's `media_url` in this deployment's private storage must
be a file of the account (an external `https` URL is used as is);
otherwise `400 invalid_reference` with `details.references` (`path` like
`nodes[1].config.tag_id`, `kind: "media"` for a file).

**Channel.** `channel_id` limits the trigger to one of the account's
numbers (`null` = all of them). A channel of another account is `400
channel_not_in_account`, never `404`; when the channel cannot be read,
`503 channel_lookup_failed`.

**Runs.** Each run has `id`, `status`, `contact_id`, `conversation_id`,
`current_node_key`, `reprompt_count`, `started_at`, `last_advanced_at`,
`ended_at` and `end_reason`. The contact's name and phone and the run's
`vars` (the customer's answers) are never returned: read the contact
with `contacts:read` when needed.

Flow writes are [configuration writes](#rate-limits) (20/min).
`POST /flows` honours [`Idempotency-Key`](#idempotency). Changes made
through the API appear in the account's activity log under the API
key's name: `flow.created` (with `template_slug` on a clone),
`flow.updated`, `flow.activated`, `flow.deactivated` and `flow.deleted`.

### AI agent (`agent:read` / `agent:write`)

The account's AI agent: its prompt and parameters, the prompt history,
a simulated test, the knowledge base, the tools it may call and the
example answers it learns from. Every endpoint checks the
**`ai_enabled`** plan item **strictly** — a plan that does not turn it
on answers `403 feature_not_in_plan`. A resource of another account is
`404`.

**What the API never does.** It never returns or accepts a provider API
key (the answer says only `has_key` / `has_embeddings_key`), never
switches the provider, and never turns the agent on or off: the master
switch (`is_active`), the keys, the provider, file uploads and the
account's HTTP tool stay in the dashboard. Sending `api_key`,
`embeddings_api_key`, `provider`, `embeddings_provider` or `is_active`
is `400 bad_request`. Before the agent is configured in the dashboard,
`GET` and `PATCH /api/v1/agent` answer `409 not_configured`.

| Endpoint                                          | Scope         | Does                                                                                                            |
| ------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/agent`                               | `agent:read`  | The agent settings (no key)                                                                                     |
| `PATCH /api/v1/agent`                             | `agent:write` | Change `system_prompt`, `model`, `auto_reply_enabled`, `auto_reply_max_per_conversation`, `handoff_agent_id`    |
| `GET /api/v1/agent/prompt-versions`               | `agent:read`  | The last 50 prompt versions, newest first (`id`, `system_prompt`, `note`, `source`, `created_by`, `created_at`) |
| `POST /api/v1/agent/prompt-versions/{id}/restore` | `agent:write` | Put that version back as the prompt. No body. Returns `{ changed, agent }`                                      |
| `POST /api/v1/agent/test`                         | `agent:write` | One simulated turn of the agent. Nothing is sent and nothing is written                                         |
| `GET /api/v1/agent/tools`                         | `agent:read`  | The tool catalogue with what the account turned on, and the account's HTTP tool (read-only)                     |
| `PATCH /api/v1/agent/tools`                       | `agent:write` | Turn tools on or off and set their allow-lists                                                                  |
| `GET /api/v1/agent/examples`                      | `agent:read`  | Example answers, newest first. Paginated; `?status=candidate\|approved\|rejected`, `?source=`                   |
| `POST /api/v1/agent/examples`                     | `agent:write` | Add an example — always a **candidate**. `201`                                                                  |
| `PATCH /api/v1/agent/examples/{id}`               | `agent:write` | Edit it, or review it with `status` (`approved` / `rejected`)                                                   |
| `DELETE /api/v1/agent/examples/{id}`              | `agent:write` | Delete the example. Returns `{ id, deleted: true }`                                                             |
| `GET /api/v1/knowledge/documents`                 | `agent:read`  | Knowledge documents, newest first, without their text. Paginated                                                |
| `POST /api/v1/knowledge/documents`                | `agent:write` | Add a text, FAQ or web page document. `201`; indexing runs after the answer                                     |
| `GET /api/v1/knowledge/documents/{id}`            | `agent:read`  | The document with its text (`content`; a FAQ also has `pairs`)                                                  |
| `PATCH /api/v1/knowledge/documents/{id}`          | `agent:write` | Change `title`, `content` (text/URL) or `pairs` (FAQ), `tags`, `is_enabled`                                     |
| `DELETE /api/v1/knowledge/documents/{id}`         | `agent:write` | Delete the document and its chunks. Returns `{ id, deleted: true }`                                             |
| `POST /api/v1/knowledge/documents/{id}/reindex`   | `agent:write` | Index it again. No body. Returns `{ id, status: "pending" }`                                                    |
| `POST /api/v1/knowledge/search`                   | `agent:read`  | Search the knowledge base the way the agent does                                                                |

**Settings.** `PATCH /api/v1/agent` takes at least one of the five
fields; any other field is `400`. `system_prompt` is at most 20 000
characters; `model` at most 200 and is checked before anything is
saved: on OpenRouter against its public model catalog (a routing variant
such as `:nitro` of a listed model is accepted; when the catalog cannot
be read the model is saved unchecked), and on every provider with the
stored key. A model the provider does not have is `422
validation_failed` with `details.issues[0].path = "model"`; a real
provider failure (key, credit, outage) is `502 provider_error`, with a
generic message and `details.reason`; `auto_reply_max_per_conversation` is an
integer from 1 to 20; `handoff_agent_id` is a member of the account or
`null` (otherwise `400 invalid_reference`). A prompt change is kept in
the history with `source: "api"`. Restoring a version adds a new one
(`note: "restore:<id>"`); restoring the current text changes nothing
(`changed: false`).

**Test.** `POST /api/v1/agent/test` takes `{ messages: [{ role:
"user" | "assistant", content }] }` (1–50 messages, each 1–4000
characters, the last one from the `user`; only the last 20 are used) and
answers `{ reply, handoff, sources[], tool_calls[], steps,
handoff_request?, tools_disabled?, stop_reason? }`. Write tools are
**simulated** (`status: "simulated"`) — no contact, deal or tag changes.
It runs with the agent switched off too. It shares the dashboard
playground's per-account budget: over it, `429 rate_limited`.

**Tools.** `GET` returns `{ tools[], http_tools[],
write_calls_per_conversation }`. Each tool has `key`, `risk` (`read` /
`write`), `enabled`, `switched_off` (the server has write tools turned
off) and its allow-lists. The account's HTTP tool shows `url` as its
origin only (`https://host/…`: a path or query can carry a token) and
`has_headers`, never its headers or secret; it is edited only in the
dashboard. `PATCH` takes `{ tools: {
<key>: { enabled?, visible_fields?, pipeline_ids?, stage_ids?, tag_ids?,
writable_fields? } } }` and merges per tool (a tool not sent keeps its
setting). An unknown key is `400 unknown_tool` (`details.tools`); a
field the tool does not take is `400 bad_request`; an id of another
account is `400 invalid_reference`. Two `PATCH` calls at the same time
both apply: the write is conditional on the configuration read, and a
call that loses re-reads, merges again and retries once. If it loses
twice (the configuration keeps changing), nothing is written and the
answer is `409 invalid_state` with `details.reason: "modified"`: repeat
the call.

**Examples.** `POST` takes `{ customer_message, ideal_response, tags? }`;
`status` is not accepted — approve with `PATCH { status: "approved" }`.
Each example has `id`, `customer_message`, `ideal_response`, `ai_draft`,
`tags`, `status`, `source`, `conversation_id`, `embedded`, `created_at`,
`updated_at` and `reviewed_at`. Over the account's limit of approved or
candidate examples, `409 invalid_state` with `details.reason:
"limit_reached"`.

**Knowledge.** `POST` is closed by `source_type`: `{ source_type:
"text", title, content, tags? }`, `{ source_type: "faq", title, pairs:
[{ question, answer }], tags? }` or `{ source_type: "url", url, title?,
tags? }`. Files (`"file"`) are uploaded only in the dashboard. A URL
that points to a private or local address is `400 unsafe_url`; the same
text already in the base is `409 duplicate_content` with
`details.existing`; over the plan quota, `403 quota_exceeded`; a page
or text that cannot be used is `413` (too large), `415` (content type)
or `422` (unreachable, timeout, no readable text), with the reason in
`error.code`. A document has `id`, `title`, `source_type`, `source_name`, `source_url`,
`mime_type`, `status` (`pending`, `indexing`, `ready`, `error`),
`index_error`, `chunk_count`, `char_count`, `is_enabled`, `tags`,
`indexed_at`, `created_at`, `updated_at`. A `PATCH` that changes the text
answers with `reindexed: true` and indexes it again. Reindexing a
document that is still indexing is `409 invalid_state`; an unreadable
embeddings key is `409 not_configured`. `POST /knowledge/search` takes
`{ query, max_distance? }` (`query` up to 2000 characters, `max_distance`
0–2) and answers the hits (`chunk_id`, `document_id`, `title`,
`heading`, `content`, `distance`, `lexical_rank`, `score`, `origin`) with
flags on how the search ran (`used_embedding`, `embedding_failed`,
`search_failed`, `knowledge_empty`, `embeddings_key_unreadable`).

AI agent writes and `POST /knowledge/search` are [configuration
writes](#rate-limits) (20/min). No agent write accepts
[`?dry_run=true`](#dry-run) (`400`). `POST /knowledge/documents` and
`POST /agent/examples` honour [`Idempotency-Key`](#idempotency). Changes
made through the API appear in the account's activity log under the API
key's name: `ai.config_updated`, `ai.prompt_restored`,
`ai.tools_updated`, `ai.knowledge_created`, `ai.knowledge_updated`,
`ai.knowledge_deleted`, `ai.example_created`, `ai.example_updated` and
`ai.example_deleted`.

## Inbound webhook (ingest)

This is the **inverse** of the [outbound event webhooks](#webhooks)
below: instead of wacrm calling _you_, a third party (n8n, a landing
page, an e-commerce platform) calls **wacrm** to create a contact and
optionally launch a template — without going through the dashboard UI
or the CSV importer. If you're looking for wacrm notifying you about
events in your account, that's [Webhooks](#webhooks), a different
endpoint under a different scope.

### `POST /api/v1/ingest/contact`

Scope: `ingest:write`. Validates and normalizes the phone number,
creates or matches the contact (dedup by phone, same as
`POST /api/v1/contacts`), writes tags/notes/custom fields, and —
when `template_id` is present and approved — sends a template. Every
accepted request also feeds a **funnel**: a `broadcasts` row scoped to
`webhook_id`, reused across every request that carries the same id
(see [Funnel semantics](#funnel-semantics) below).

```bash
curl -X POST https://your-crm.example.com/api/v1/ingest/contact \
  -H "Authorization: Bearer wacrm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{
        "webhook_id": "1234567890123456",
        "webhook_name": "Landing page — Black Friday",
        "phone": "(19) 9 9924-9658",
        "name": "Maria Souza",
        "email": "maria@empresa.com.br",
        "company": "Empresa LTDA",
        "tags": "Cliente VIP, lead quente",
        "notes": {
          "nota_1": "Veio do formulário da LP de Black Friday",
          "nota_2": "Pediu contato à tarde"
        },
        "custom_fields": [
          { "field": "origem", "value": "landing_page_bf" }
        ],
        "template_id": "3f2b8c10-2a44-4a7e-9c1e-77c3b2a1d5e0",
        "template_params": ["Maria"]
      }'
```

| Field             | Type                     | Required | Rule                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `webhook_id`      | string (or number)       | yes      | Digits only, **minimum 16** — identifies the funnel. Not a credential; the API key is.                                                                                                                                                                  |
| `webhook_name`    | string                   | yes      | Non-empty after trim; truncated (not rejected) past 120 characters — it's a display label.                                                                                                                                                              |
| `phone`           | string (or number)       | yes      | **Strict Brazilian validation** (DDD against the Anatel list, mobile/landline shape) — see below.                                                                                                                                                       |
| `name`            | string                   | no       | Falls back to the normalized phone if omitted (same as `POST /api/v1/contacts`).                                                                                                                                                                        |
| `email`           | string                   | no       | Stored as sent, no format check.                                                                                                                                                                                                                        |
| `company`         | string                   | no       | Stored as sent.                                                                                                                                                                                                                                         |
| `tags`            | string (CSV) or array    | no       | **Additive** — never removes a tag the contact already has. Creates a tag that doesn't exist.                                                                                                                                                           |
| `notes`           | object or string array   | no       | Object keys sorted by their **numeric suffix** (`nota_2` before `nota_10`), not alphabetically. Always appends — never dedupes.                                                                                                                         |
| `custom_fields`   | array of `{field,value}` | no       | `field` matched case-insensitively against an existing custom field name. No match → that one entry is skipped (never fails the request).                                                                                                               |
| `template_id`     | string (uuid)            | no       | A `message_templates.id` **in this account**, with Meta status `APPROVED`.                                                                                                                                                                              |
| `template_params` | array                    | no       | Positional body variables (`{{1}}`, `{{2}}`…) for the template. Non-string entries are coerced to string, never dropped (dropping would shift every later placeholder).                                                                                 |
| `channel_id`      | string (uuid)            | no       | Which of the account's official numbers sends the template (SPEC 065 D-9) — see `channels` on [`GET /api/v1/me`](#get-apiv1me). `400 channel_not_in_account` if the id doesn't belong to this account (never `404`, which would confirm the id exists). |

`channel_id` only matters when `template_id` is also present — it
picks which Cloud number sends. Omit it and the channel is **derived**
from the template's WABA: if exactly one of the account's Cloud
channels sends through that WABA, the template goes out on it;
otherwise (zero or more than one match) the send falls back to the
account's default Cloud channel, same as before this field existed.
Either way, `assertTemplateChannelCompatible` has the final say — a
template sent through a channel of the wrong WABA never reaches Meta;
it fails with `template_waba_mismatch` in `warnings[]` (see the
[response envelope](#response-envelope-an-asymmetry-on-purpose) below —
this is a post-contact-creation failure, so the request still returns
`202`, not `400`).

**Phone validation is stricter here than everywhere else in the public
API.** `POST /api/v1/contacts` and `PATCH /api/v1/contacts/{id}`
normalize a phone but do **not** enforce Brazilian DDD/mobile-shape
rules (kept loose on purpose, to not break existing integrations —
see `docs/spec-050-padronizacao-telefone-br.md` §4 D-5). This endpoint
is new, so it has no existing integration to break: an invalid DDD or
malformed mobile number is rejected with `invalid_phone` rather than
silently stored.

Response (**202** — accepted; the template send, if any, runs in the
background and is never awaited by this response):

```json
{
  "data": {
    "contact_id": "b630a43f-…",
    "contact_created": true,
    "funnel": { "broadcast_id": "9c1e…", "webhook_id": "1234567890123456" },
    "tags": { "linked": 1, "created": 1 },
    "notes": { "inserted": 2 },
    "custom_fields": { "matched": 1, "skipped": [] },
    "send": { "attempted": true, "template_id": "3f2b8c10-…" },
    "warnings": []
  }
}
```

`funnel` is `null` when the funnel row itself couldn't be
created/updated (a rare infra failure) — the contact is still created
in that case; see [Response envelope](#response-envelope) below for
why that's still a `202`, not a `5xx`.

Response (**400** — rejected; nothing was created):

```json
{
  "error": {
    "code": "invalid_phone",
    "message": "Phone number failed Brazilian validation: invalid_ddd"
  }
}
```

| `code`                              | Meaning                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `invalid_webhook_id`                | Missing, non-numeric, or fewer than 16 digits                                            |
| `invalid_webhook_name`              | Missing or empty after trim                                                              |
| `invalid_phone`                     | Failed the strict BR validation above; `message` carries the specific reason             |
| `bad_request`                       | Request body isn't a JSON object                                                         |
| `channel_not_in_account`            | `channel_id` doesn't belong to this account (SPEC 065)                                   |
| `quota_exceeded` (**403**, not 400) | Account's `contacts` plan quota is already at its limit (SPEC 059) — nothing was created |

#### Response envelope: an asymmetry on purpose

Failure **before** the contact is created is a `400` — nothing was
written, so it's safe for the caller to fix the payload and retry.
Failure **after** the contact exists (an unapproved template, a
channel that can't broadcast, a Meta rejection, a transient DB error
writing a tag/note/custom-field) is **always `202`**, never a `4xx`
or `5xx` — retrying a request whose contact was already created would
otherwise risk the caller reprocessing and duplicating notes (notes
are never deduplicated by design). Whatever went wrong shows up in
`warnings[]` in the same response _and_ as a row in the account's
webhook log (**Settings → Log de webhook** in the dashboard — not
exposed over the API). A request rejected for a missing/invalid API
key (`401`/`403`/`429`) is the one exception that logs nothing at
all: without a valid key there's no account to attach a log row to.

#### Funnel semantics

Every accepted request writes into a `broadcasts` row scoped by
`(account_id, webhook_id)` — the **same** `webhook_id` across many
requests reuses the **same** row (found via `webhook_id`, not created
fresh each time), so this behaves like a long-lived campaign that
accumulates over weeks or months, not one row per contact. Two
consequences worth knowing:

- The funnel's `total_recipients` counts **send attempts**, not
  distinct people — the same contact reached again in a later request
  counts again. `ingested_count` (dashboard-only, not in this
  response) separately counts every accepted request, with or without
  a send.
- The funnel's `status` is `streaming` — it never reaches `sent` or
  `failed` the way a dashboard campaign does, because it's an ongoing
  stream, not a bounded batch. Progress (`sent_count`,
  `delivered_count`, `read_count`, `replied_count`, `failed_count`) is
  visible on the dashboard under **Disparos → Funis de webhook**, not
  through `GET /api/v1/broadcasts/{id}` — that endpoint requires the
  `broadcasts:send` scope and works the same for a funnel row as for
  a normal campaign if you already have the id.

## Pagination

Every list endpoint pages the same way. Request a page size with
`?limit=` (default 50, max 100) and read the next page with the opaque
`meta.next_cursor` from the previous response:

```
GET /api/v1/contacts?limit=50
→ { "data": [ … ], "meta": { "next_cursor": "eyJ…" } }

GET /api/v1/contacts?limit=50&cursor=eyJ…
→ { "data": [ … ], "meta": { "next_cursor": null } }   // last page
```

Cursors are keyset-based (stable under concurrent inserts). Pass the
cursor back verbatim — don't parse it. `next_cursor: null` means the
last page.

## Webhooks

Rather than polling, register an endpoint and wacrm will POST to it when
things happen in your account. **Migration required:** apply
`supabase/migrations/028_webhook_endpoints.sql`.

### Events

| Event                    | Fires when                                                                                                                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `message.received`       | An inbound message arrives from a contact                                                                                                                                                                                                                                      |
| `message.status_updated` | A message you sent changed delivery status                                                                                                                                                                                                                                     |
| `conversation.created`   | A new conversation is opened for a contact                                                                                                                                                                                                                                     |
| `plan.changed`           | Self-service changed the account's plan or billing cycle (SPEC 062)                                                                                                                                                                                                            |
| `plan.expiring`          | The plan's `currentPeriodEnd` is 7 or 1 day(s) out                                                                                                                                                                                                                             |
| `plan.expired`           | `currentPeriodEnd` passed; the account moved to `past_due`                                                                                                                                                                                                                     |
| `plan.canceled`          | Self-service scheduled the plan to cancel at period end                                                                                                                                                                                                                        |
| `plan.cancel_reverted`   | Self-service reverted a scheduled cancellation                                                                                                                                                                                                                                 |
| `plan.canceled_applied`  | A scheduled cancellation took effect at period end                                                                                                                                                                                                                             |
| `plan.grace_ended`       | The `past_due` grace period ended (access is **not** revoked by this alone — see §4.3 of SPEC 062)                                                                                                                                                                             |
| `plan.renewed`           | A payment renewed the plan period — recorded by an external billing system (`/api/admin/accounts/{id}/billing/renew`, `data.source = "api"`) or by the platform operator in the console (`data.source = "console"`). Also moves a `trialing` or `past_due` account to `active` |
| `plan.period_changed`    | The platform operator changed the plan due date (and/or billing cycle) by hand in the console. Not a payment — `plan.renewed` does **not** fire                                                                                                                                |

### Managing endpoints

All under scope `webhooks:manage`.

- `POST /api/v1/webhooks` — register `{ "url": "https://…", "events": ["message.received"] }`. `url` must be `https://`. **The response includes `secret` exactly once** — store it to verify signatures; wacrm keeps only an encrypted copy.
- `GET /api/v1/webhooks` — list your endpoints (never returns the secret).
- `GET /api/v1/webhooks/{id}` — read one.
- `PATCH /api/v1/webhooks/{id}` — update `url`, `events`, or `is_active` (re-enabling clears the failure counter). At least one field is required.
- `DELETE /api/v1/webhooks/{id}` — remove one.

```bash
curl -X POST https://your-crm.example.com/api/v1/webhooks \
  -H "Authorization: Bearer wacrm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{ "url": "https://example.com/hooks/wacrm", "events": ["message.received"] }'
# → 201 { "data": { "id": "…", "url": "…", "events": [...], "is_active": true, "last_delivery_at": null, "failure_count": 0, "created_at": "…", "secret": "whsec_…" } }
```

`GET /api/v1/webhooks` returns the same shape as an array, without
`secret` (never returned again after creation):

```json
{
  "data": [
    {
      "id": "…",
      "url": "https://example.com/hooks/wacrm",
      "events": ["message.received", "plan.expiring"],
      "is_active": true,
      "last_delivery_at": "2026-08-20T09:00:00.000Z",
      "failure_count": 0,
      "created_at": "2026-07-01T12:00:00.000Z"
    }
  ],
  "meta": { "next_cursor": null }
}
```

The roster is settings-class (an account registers a handful of
endpoints, not thousands) — `meta.next_cursor` is always `null` here,
there is no pagination to walk. `DELETE` responds
`{ "data": { "id": "…", "deleted": true } }`; a foreign or already-deleted
`id` is `404`, not `200 { "deleted": false }`.

### Delivery payload

Every delivery is a POST with this envelope; `id` is a unique per-
delivery uuid you can dedupe on, and `data` varies by `event`:

```json
{
  "id": "8f3c…",
  "event": "message.received",
  "occurred_at": "2026-07-01T12:00:00.000Z",
  "account_id": "…",
  "data": {/* per-event, see below */}
}
```

`data` by event:

```jsonc
// message.received
{ "conversation_id": "…", "contact_id": "…", "whatsapp_message_id": "wamid.…", "content_type": "text", "text": "Hi 👋", "channel_id": "…", "channel_type": "whatsapp_cloud" }
// conversation.created
{ "conversation_id": "…", "contact_id": "…", "channel_id": "…", "channel_type": "whatsapp_cloud" }
// message.status_updated
{ "whatsapp_message_id": "wamid.…", "conversation_id": "…", "status": "delivered", "channel_id": "…", "channel_type": "whatsapp_cloud" }
// plan.changed
{ "fromPlanCode": "essential", "toPlanCode": "professional", "billingCycle": "yearly", "currentPeriodEnd": "2027-08-27T12:00:00.000Z" }
// plan.expiring
{ "periodEnd": "2026-09-03T12:00:00.000Z", "daysUntil": 7 }
// plan.expired
{ "periodEnd": "2026-08-27T12:00:00.000Z", "graceUntil": "2026-09-03T12:00:00.000Z" }
// plan.canceled
{ "planCode": "professional", "currentPeriodEnd": "2026-09-27T12:00:00.000Z" }
// plan.cancel_reverted
{ "planCode": "professional", "currentPeriodEnd": "2026-09-27T12:00:00.000Z" }
// plan.canceled_applied
{ "fromPlanCode": "professional", "toPlanCode": "free" }
// plan.grace_ended
{ "graceUntil": "2026-09-03T12:00:00.000Z" }
// plan.renewed
{ "paymentRef": "fatura-2026-09-1042", "periods": 1, "currentPeriodEnd": "2026-10-01T00:00:00.000Z", "source": "api" }
// plan.period_changed
{ "previousPeriodEnd": "2026-10-01T02:59:59.000Z", "currentPeriodEnd": "2026-12-21T02:59:59.000Z", "billingCycle": "monthly", "status": "active" }
```

`plan.renewed.data.source` (`"api"` | `"console"`) and the whole
`plan.period_changed` event were added by SPEC 078. The field is purely
additive — existing subscribers that ignore it are unaffected. Behavior
change for `/api/admin/accounts/{id}/billing/renew` (SPEC 078 D-8): a
renewal now also moves a `trialing` account to `active` (before, only
`past_due` was reactivated); `suspended` and `canceled` stay as they are,
and a payment never unblocks an account. The request and response
contract of that endpoint is unchanged. `currentPeriodEnd` in
`plan.period_changed` is always the end of a calendar day in
`America/Sao_Paulo` (23:59:59, i.e. the next day in UTC).

The `plan.*` events (SPEC 062) are dispatched through this same
account-scoped mechanism: register an endpoint subscribed to them the
same way as any other event. There is no separate email/SMTP
notification channel yet — that's a planned addition (SPEC 063), not
implemented in this deployment.

`channel_id`/`channel_type` (`"whatsapp_cloud"` or `"whatsapp_qr"`) identify
which of the account's channels the event belongs to — added for accounts
with more than one channel connected (SPEC 049 §5.5). Purely additive:
existing subscribers that don't read these fields are unaffected.
`channel_type` on `message.status_updated` can be `null` if the channel was
since deleted.

Headers: `X-Wacrm-Event`, `X-Wacrm-Webhook-Id`, and `X-Wacrm-Signature`.

### Verifying the signature

`X-Wacrm-Signature: t=<unix_seconds>,v1=<hex>` where `v1 =
HMAC-SHA256(secret, "${t}.${rawBody}")`. Recompute it over the **raw
request body** and compare in constant time; reject if `t` is more than
a few minutes old (replay protection).

```js
// rawBody: the bytes exactly as received (Buffer or string), before JSON.parse.
const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? '');
let ok = false;
if (m) {
  const [, t, v1] = m;
  const fresh = Math.abs(Date.now() / 1000 - Number(t)) <= 300; // replay window
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${t}.`)
    .update(rawBody)
    .digest('hex');
  ok = fresh && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}
```

### Delivery semantics

Delivery is **best-effort**: a single attempt per event with a short
timeout, and **redirects are not followed**. `message.status_updated`
covers messages wacrm stores (inbox + API sends), not broadcast-only
sends, and — because providers re-send and re-order status callbacks —
the same status may arrive more than once or out of order; **dedupe on
`id` and don't assume ordering**. Each consecutive failure increments
`failure_count`; after **15 consecutive failures** the endpoint is
auto-disabled (`is_active: false`) — a successful delivery resets the
counter to 0, and disabling only ever happens automatically (re-enabling
is always an explicit `PATCH`, which also resets the counter). Durable
retry-with-backoff (a delivery queue) is a future enhancement; today,
treat missed deliveries as possible and reconcile with the read
endpoints when it matters.

**Target restrictions (SSRF).** The `url` must be `https://` and must
resolve to a public address — requests to `localhost`, private/RFC1918
ranges, link-local (incl. cloud metadata `169.254.169.254`), and similar
internal targets are refused at delivery time.

### Meta webhook relay (raw WhatsApp events)

The events above are wacrm's own, reinterpreted envelope. If you also need
the **original JSON that Meta sends** for your WhatsApp Cloud API numbers
(`pricing`, full `errors`, `context`, `referral`, contact cards — anything
wacrm does not model), turn on the Meta webhook relay (SPEC 088). Meta
allows a single webhook URL per number; the relay lets wacrm keep it and
still forward the same payload to a second system (n8n, BI, another
helpdesk).

**It is configured only in the dashboard** (Settings → API keys, card
"Meta webhook relay", admin or above) and is **not part of `/api/v1`**:
there is no endpoint, scope or `event` value for it, and `openapi.json`
does not describe it. One relay per account, one target URL (`https://`,
public address only — same SSRF rules as above).

**When it fires.** For every Meta webhook POST that passes wacrm's
signature check, if the relay is switched on and the POST carries at least
one change for an **active Cloud API number of your account**. The match
is by `value.metadata.phone_number_id` only. Never relayed:

- events with no number (`message_template_*`, `account_update` and other
  WABA-level events);
- numbers that are not in the account, or whose channel is disabled or
  deleted;
- numbers the POST's signer does not cover: a POST validated by a
  channel's own Meta App Secret only speaks for the numbers whose channel
  stores that same App Secret (a number under a non-default Meta App needs
  its own App Secret saved to be relayed);
- anything that belongs to another account;
- anything while your account is blocked;
- deliveries above 50 per second per account (see **Volume** below).

The QR-code (Evolution) channel is not covered; only Cloud API numbers.

**Request.** `POST <your url>` with `Content-Type: application/json` and
these headers:

| Header                | Value                                                         |
| --------------------- | ------------------------------------------------------------- |
| `X-Wacrm-Event`       | `meta.webhook_raw`                                            |
| `X-Wacrm-Delivery-Id` | a uuid, new on every delivery                                 |
| `X-Wacrm-Signature`   | `t=<unix_seconds>,v1=<hex>`, computed as in the section below |
| `X-Wacrm-Test`        | `true`, only on the dashboard's "Test connection" request     |

There is **no `X-Hub-Signature-256`** and no other Meta header: Meta's
signature is not forwarded. Authenticate the call with
`X-Wacrm-Signature` and the key shown once when you create the relay.

**Body.** The Meta webhook, with no wacrm envelope:

- Normal case: the whole POST, **byte for byte** as Meta sent it.
- If the POST also carries something that is not yours (another account, a
  number of yours that is disabled or not in wacrm, an event with no
  number), you receive the same object with `entry[]` reduced to the entries
  that have your changes and each `changes[]` reduced to your changes. Other
  top-level and per-entry keys and the content of each change stay the same,
  but the JSON is **re-serialized**: whitespace and escapes may differ from
  Meta's original. An entry left without changes is dropped. The signature
  covers the body you receive.

Either way it contains only changes for your numbers. wacrm checks Meta's
signature and the number, not the rest of the content: treat it as external
input. Tell your numbers apart by
`entry[].changes[].value.metadata.phone_number_id`.
Media arrives as an `id` only (no URL, no bytes): downloading it needs a
Graph API token that the relay does not provide.

**Verifying the signature.** Same scheme as
[Verifying the signature](#verifying-the-signature) above, with the
relay's key as `secret`: `v1 = HMAC-SHA256(secret, "${t}.${rawBody}")`,
over the raw request body. Parse the JSON only after the check.

**Delivery semantics.**

- One attempt per Meta POST, **5-second timeout**, redirects are **not**
  followed (a `3xx` counts as a failure). Any non-`2xx`, timeout or network
  error is a failure.
- A success resets the failure counter; after **15 consecutive failures**
  the relay switches itself off and the dashboard shows when and after how
  many failures.
  Switching it back on is always manual and resets the counter.
- No queue, no retry, **no ordering guarantee**: events that arrive while
  your target is down are lost.
- Meta resends a webhook when it does not get a `200`, so the same event
  may reach you more than once. Dedupe on `messages[].id`, and on
  `statuses[].id` together with `status`.
- **Volume.** Every relayed Meta POST becomes a delivery, up to **50 per
  second per account** (counted per server process); the excess is dropped,
  not retried, and does not count as a failure. A broadcast to thousands of
  contacts produces tens of thousands of `statuses` POSTs (`sent`,
  `delivered`, `read`); size your target for it, or the 15-failure limit
  can trip within seconds.
- The payload carries your contacts' phone numbers, names and message
  text out of wacrm. Treat the target and the key accordingly.
- "Test connection" sends a sample text-message webhook with fake ids
  (`phone_number_id: "0"`, `wamid.TEST`) and `X-Wacrm-Test: true`, signed
  like a real delivery. It works while the relay is off and does not count
  as a failure.

## Roadmap

The public API now covers messaging (including interactive buttons/lists),
contacts, conversations, broadcasts, and outbound webhooks — the full
scope of [#245](https://github.com/ArnasDon/wacrm/issues/245). Known gaps,
not yet scheduled:

- **Durable webhook delivery queue** with retry/backoff. Today delivery is
  one best-effort attempt per event (see [Delivery semantics](#delivery-semantics)).
- **Per-agent API key scoping.** A key is always an account-wide credential
  today (see [Scope is the account, never a single agent](#scope-is-the-account-never-a-single-agent));
  narrowing a key to one agent's assigned conversations would need a new
  `api_keys` column and a rework of the auth/query layer.
- **Distributed rate limiting.** The 120/min budget is enforced in-memory,
  per process (see [Rate limits](#rate-limits)) — correct for a
  single-instance deploy, silently ineffective across multiple instances
  until swapped for a shared store.
- **A sandbox key mode** (`wacrm_test_…`). The `wacrm_live_` prefix leaves
  room for it, but it isn't implemented.
- **Endpoints for deals/pipelines and templates** — not exposed via
  the public API yet, only through the dashboard.

## Implementation reference (source map)

For whoever is changing this API (human or LLM) or regenerating the
companion `openapi.json` for the Scalar reference site — where each piece
of the contract above actually lives in this repo:

| Concept                                                                      | File(s)                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Route handlers (`/api/v1/**`)                                                | `src/app/api/v1/**/route.ts`                                                                                                                                                                                                                                         |
| API-key auth → account context (`requireApiKey`)                             | `src/lib/auth/api-context.ts`                                                                                                                                                                                                                                        |
| Key generation / hashing                                                     | `src/lib/api-keys/keys.ts`                                                                                                                                                                                                                                           |
| Key lookup / persistence                                                     | `src/lib/api-keys/store.ts`                                                                                                                                                                                                                                          |
| Scope vocabulary (`ApiScope`)                                                | `src/lib/api-keys/scopes.ts`                                                                                                                                                                                                                                         |
| Response envelope, `ApiError`                                                | `src/lib/api/v1/respond.ts`                                                                                                                                                                                                                                          |
| Cursor pagination                                                            | `src/lib/api/v1/pagination.ts`                                                                                                                                                                                                                                       |
| Contacts / conversations query helpers                                       | `src/lib/api/v1/contacts.ts`, `src/lib/api/v1/conversations.ts`                                                                                                                                                                                                      |
| Contact service: list, update, tags, consent, delete (SPEC 090 F2)           | `src/lib/contacts/service.ts`, route guards in `src/lib/api/v1/contact-routes.ts`                                                                                                                                                                                    |
| Account catalogs (`account:read`, SPEC 090 F2)                               | `src/lib/catalogs/service.ts`                                                                                                                                                                                                                                        |
| Forms service, v1 glue and JSON Schema (SPEC 090 F4)                         | `src/lib/forms/service.ts`, `src/lib/api/v1/forms.ts`, `src/lib/forms/schema.ts`, `supabase/migrations/113_forms_service_role_rpcs.sql`                                                                                                                              |
| Flows service, v1 glue and JSON Schema (SPEC 090 F6)                         | `src/lib/flows/service.ts`, `src/lib/api/v1/flows.ts`, `src/lib/flows/schema.ts`                                                                                                                                                                                     |
| Automations service, v1 glue, JSON Schema and reference check (SPEC 090 F5)  | `src/lib/automations/service.ts`, `src/lib/api/v1/automations.ts`, `src/lib/automations/schema.ts`, `src/lib/automations/references.ts`                                                                                                                              |
| Broadcast drafts, schedule, send and unschedule; v1 glue (SPEC 090 F7)       | `src/lib/broadcasts/service.ts`, `src/lib/api/v1/broadcasts.ts`, `src/app/api/v1/broadcasts/**` (dashboard path reused: `src/lib/whatsapp/broadcast-dispatch.ts`)                                                                                                    |
| AI agent, knowledge and examples services, v1 guard (SPEC 090 F3)            | `src/lib/ai/agent-service.ts`, `src/lib/ai/knowledge-service.ts`, `src/lib/ai/examples-service.ts`, `src/lib/api/v1/agent.ts`                                                                                                                                        |
| `Idempotency-Key`                                                            | `src/lib/api/v1/idempotency.ts`, `supabase/migrations/109_api_idempotency_keys.sql`                                                                                                                                                                                  |
| Rate limiting (`RATE_LIMITS.publicApi` + every other bucket in the app)      | `src/lib/rate-limit.ts`                                                                                                                                                                                                                                              |
| Interactive message payload + validation                                     | `src/lib/whatsapp/interactive.ts`, limits in `src/lib/whatsapp/meta-api.ts` (`INTERACTIVE_LIMITS`)                                                                                                                                                                   |
| `plan`/`usage` block on `GET /api/v1/me` (SPEC 059/062)                      | `src/lib/plans/account-plan.ts` (`getAccountPlan`), `src/lib/plans/types.ts`                                                                                                                                                                                         |
| `account_blocked` enforcement (checked before every `/api/v1/**` route runs) | `src/lib/auth/api-context.ts` (`requireApiKey`), `src/lib/platform/blocked.ts`                                                                                                                                                                                       |
| Cold-send throttling (`cold_send_limit`)                                     | `src/lib/channels/cold-send-limit.ts`, `src/lib/channels/cold-send-wiring.ts`, wired in `src/lib/whatsapp/send-message.ts`                                                                                                                                           |
| Channel capabilities (`sessionWindow24h` etc.)                               | `src/lib/channels/capabilities.ts`, `src/lib/channels/types.ts`                                                                                                                                                                                                      |
| Webhook event vocabulary                                                     | `src/lib/webhooks/events.ts`                                                                                                                                                                                                                                         |
| Webhook HMAC signing                                                         | `src/lib/webhooks/sign.ts`                                                                                                                                                                                                                                           |
| Webhook delivery + failure counter                                           | `src/lib/webhooks/deliver.ts`                                                                                                                                                                                                                                        |
| Webhook SSRF guard                                                           | `src/lib/webhooks/ssrf.ts`                                                                                                                                                                                                                                           |
| Dashboard-only Meta webhook relay (not `/api/v1`, SPEC 088)                  | `src/lib/webhooks/meta-relay.ts`, `meta-relay-config.ts`, hook in `src/app/api/whatsapp/webhook/route.ts`, routes `src/app/api/account/meta-relay/**`, UI `src/components/settings/meta-relay-settings.tsx`, schema `supabase/migrations/101_meta_webhook_relay.sql` |
| `api_keys` schema                                                            | `supabase/migrations/026_api_keys.sql`                                                                                                                                                                                                                               |
| `webhook_endpoints` schema                                                   | `supabase/migrations/028_webhook_endpoints.sql`                                                                                                                                                                                                                      |
| Inbound ingest webhook route                                                 | `src/app/api/v1/ingest/contact/route.ts`                                                                                                                                                                                                                             |
| Ingest validation, notes/custom-fields/funnel writes, log                    | `src/lib/ingest/*.ts` (SPEC 055)                                                                                                                                                                                                                                     |
| Template-approval guard used by ingest sends                                 | `src/lib/whatsapp/template-approval.ts`                                                                                                                                                                                                                              |
| `webhook_ingest_logs` schema + funnel columns on `broadcasts`                | `supabase/migrations/065_inbound_contact_webhook.sql`                                                                                                                                                                                                                |
| Dashboard-only failure log for the ingest webhook (not `/api/v1`)            | `src/app/api/account/webhook-logs/route.ts`, UI at `src/components/settings/webhook-log-settings.tsx`                                                                                                                                                                |
| Dashboard-only key management (cookie-auth, **not** `/api/v1`)               | `src/app/api/account/api-keys/route.ts`, `src/app/api/account/api-keys/[id]/route.ts`, UI at `src/components/settings/api-keys-settings.tsx`                                                                                                                         |
| Tests exercising the above                                                   | `*.test.ts` co-located next to each file listed                                                                                                                                                                                                                      |

Notes worth knowing before touching this area:

- **Key management is dashboard-only, on purpose.** `POST/GET/PATCH/DELETE
/api/account/api-keys[/{id}]` authenticate via the Supabase cookie
  session (admin+), not a bearer key — there's no `/api/v1` endpoint to
  create or revoke a key. Webhook _endpoints_, by contrast, are managed
  through `/api/v1/webhooks` itself, since a self-service integrator needs
  to register its own callback without dashboard access.
- **Every route is thin** — auth, then delegate to a `src/lib/**` function
  that's independently unit-tested. There is no HTTP-level integration test
  suite for the routes themselves; correctness is proven at the lib layer
  per this project's convention (see `AGENTS.md`).
- **All `/api/**` error text is English by design** (see
  [Language of error messages](#language-of-error-messages)) — never
  translate payloads, even though the dashboard UI is pt-BR/en.
