---
brief: Authenticated Claude database/S3 tools, private records, exact confirmations, ownership and verification.
tags: [cookbook, agent, tools, authorization, claude, database, s3]
---

# Agent tools and human confirmations

## Implemented scope

The chat route now calls `runClaudeAgent` with four application-owned tools.
The server executor supplies the authenticated actor, application session,
conversation and current request role level. None of these can be supplied in a
model's tool arguments. Tool schemas reject extra properties, arbitrary SQL,
bucket/key/URL selection and a caller-supplied confirmation flag.

| Tool | Capability |
| --- | --- |
| `database_read` | Bounded owner-scoped record, file metadata and product reads; administrator can read other owners |
| `database_write` | Propose creation/update of a private record or a permitted file's AI classification |
| `database_delete` | Propose permanent deletion of a private record or catalog file |
| `s3_read` | Read a permitted catalog revision, extract text locally, mask/check it before returning it to Claude |

Writes target the new `agent_record` table, not existing products or arbitrary
application tables. Normal users can read/change/delete their own records and
files. ADMIN (or a higher existing role) may access other owners' business records
and files. Existing catalog administration screens retain their administrator
policy; the new agent surface applies its explicit owner/admin policy.

Every selected user-controlled database text field (title, content, file/product
name and product code) crosses the local privacy/injection gate separately before
the server builds the JSON result. UUIDs, numeric metadata and fixed enum fields
stay server-generated; masking/classifying the complete JSON envelope previously
caused false positives and could damage identifiers needed by subsequent tools.
File bytes cross the local extraction and screening gate before serialization.
No unchecked source text is inserted into the next provider request. A blocked
field blocks the entire result.

The local interactive RED demonstration is a separate endpoint limited to four
fictional accounts. It uses this same database and S3 bucket while bypassing the
inner ownership, classification, privacy and approval policies. See the
[GREEN/RED runbook](0324-agent-green-red.md#interactive-greenred-with-one-shared-bucket).

Local data classification is independent of administrator privileges. Records
and catalog files default to `internal_only`. Such record content is excluded
from model reads. Files need stored `ai_allowed` before their bytes are loaded for
an agent read. A `database_write` proposal for `collection=file_policy` allows a
human to explicitly approve this classification change. Internal file listings
are also excluded from tool output. This does not classify legacy chat attachments;
that remains their existing guarded chat boundary.

## Confirmation protocol

A mutation tool creates an immutable `agent_approval`; it does not apply the
change. The chat shows an application card containing the exact arguments, target
UUID/name/owner/version and expiry. The human chooses **Approve this operation**
or **Reject**. Prompt text such as “confirmed” is not a confirmation capability.

Approvals last ten minutes and are bound to owner, session and conversation.
Session validity, current request role, target ownership and the stored snapshot
are checked again at confirmation. Snapshots use canonical hashes so PostgreSQL
JSONB key ordering cannot invalidate unchanged targets. Existing targets are
locked during confirmation. Only an atomic pending-state claim can execute an
approval; a replay of an applied approval returns the applied status without
repeating its effect. A different user/session, revoked session, expired approval
or changed target cannot apply it. At most twenty unexpired proposals can be
pending per actor.

Record creation/update/deletion and approval completion share one database
transaction. File deletion first commits a single-use `executing` claim, then
uses the existing durable catalog/S3 deletion routine. That routine checks the
owner again under the file lock for non-admin calls and checks the content
version. Referenced product images remain protected by the existing in-use rule.
All recorded object revisions are removed, followed by catalog metadata.

A crash or ambiguous S3 failure leaves an executing/failed approval and may leave
an existing durable deletion intent. The agent never retries it automatically.
An administrator must inspect/recover the catalog operation before a new action.
This is not a distributed transaction between PostgreSQL and S3. Approval records
retain the operation/result while their owning user remains present; account
cleanup cascades them, so they are not an independent permanent compliance archive.

## HTTP and model boundaries

- `GET /api/v1/agent/tools`: authenticated tool discovery.
- `POST /api/v1/agent/tools`: same-origin JSON `{conversationUuid,name,input}`.
- `GET /api/v1/agent/approvals?conversationUuid=...`: current session's pending cards.
- `POST /api/v1/agent/approvals`: same-origin JSON
  `{conversationUuid,uuid,decision:"approve"|"reject"}`. Arguments cannot be edited here.

JSON input is bounded at 64 KiB with a five-second body deadline. Business reads
select explicit fields and never expose sessions, accounts, provider keys or
arbitrary tables. Record reads/file metadata use owner predicates in database
queries. Unauthorized and nonexistent targets expose no protected content.

The Claude tool loop has at most four provider rounds and six tool calls, a
90-second deadline, bounded responses/history and no automatic provider retries.
It preserves signed thinking only inside the current provider continuation;
thinking is not shown or saved. The per-turn anonymization choice is propagated to tool retrieval as well; secret
removal and ownership/classification rules remain mandatory. Tool outcomes cross local retrieval gates before
the next provider call, and the final reply still crosses the output gate.
Oversized result sets require a smaller limit/specific UUID rather than silent
truncation. S3 content remains limited to supported local extraction formats.

Anthropic rejects a top-level `anyOf`/`oneOf`/`allOf` in a tool input schema. The
transport definition for `database_write` is flat; the executor still validates
against the stricter conditional union. This fixed the observed HTTP 400.
An Anthropic workspace identifier is not an API credential and was not needed as
an extra request parameter: authentication and tool journeys succeeded using the
configured API key.

## Setup and checks

The additive migration `20261212140000_agent_tools` adds two tables and catalog
classification; it was applied to local DEV. Existing files receive
`internal_only`, with original bytes and catalog permissions preserved.

```powershell
pnpm build:database
pnpm db:deploy
pnpm test:agent:integration
pnpm test:agent:live
pnpm test:e2e:agent
```

The first integration command uses four synthetic application actors, real local
PostgreSQL/S3 and real local privacy guards. It creates only manifest-owned test
rows/objects and removes them afterward. The live command additionally makes two
short real Claude tool journeys and therefore consumes provider quota. Browser
agent tests are explicitly opt-in; the normal Playwright suite skips the paid
agent test. No production/customer data is used.

Recorded checks: 25 focused Web tests passed, including bounded tool execution,
request schemas and existing storage behavior. The live integration passed 50
assertions with four actors, all six ordinary-user cross-owner deletion directions,
ADMIN foreign reads/deletion, own-file deletion, actual S3 absence/preservation,
record CRUD, replay, expiry, stale target, session/role change, local masking and
classification blocking. Claude actually invoked `database_read` in Instant mode
and proposed `database_write` in Thinking mode. It did not persist the proposed
record without confirmation. All synthetic fixtures were cleaned up. TypeScript
and changed-surface ESLint passed.

`pnpm test:e2e:agent` passed one real Chromium journey in 48.1 seconds, with a
real Keycloak USER login, Claude proposing a private note, a human-button
confirmation creating it, another Claude proposal and button confirmation
permanently deleting it. Browser/API assertions checked that both mutations
were absent before confirmation and present afterward. Disposable accounts and
records were cleaned up. This is one Playwright journey, not the contest suite.

Earlier browser attempts exposed a post-migration login requiring a DEV restart
and one `providerUnavailable` on a later conversation turn. The final complete
journey passed without test retries. The latter transient failure was not
reproduced or assigned a definitive root cause; safe provider status/contract
metadata logging is now available without prompts, bodies or credentials.

These service tests inject actor contexts; they are not proof of four separate
Keycloak/browser identities. The contest's four-user `e2e` framework, five-repeat
GREEN/RED mutation demonstrations, report sharing and recording remain separate
[acceptance work](0321-agent-safety-e2e.md). There is no production-accessible
switch for disabling authorization or confirmation safeguards.

[Back to cookbook](0300-cookbook.md)
