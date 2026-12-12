---
brief: Planned Claude document agent, NVIDIA guardrails, four-user authorization and hackathon delivery gates.
tags: [architecture, plan, agent, claude, guardrails, authorization, hackathon]
---

# Document agent and safety plan

## Status and scope

This remains the business-agent implementation plan. The local Python security
service and existing chat gates are now implemented and tested separately; see
[local guardrails](0322-local-guardrails.md). The selected target is Claude API with application-owned tools,
NVIDIA NeMo Guardrails with NemoGuard JailbreakDetect, a server-owned system
prompt, PostgreSQL and private S3-compatible storage. All privacy and injection
checks are planned to run locally; only the main Claude LLM uses an external API.
This replaces the earlier hosted-JailbreakDetect choice. The implemented provider is
Claude. A bounded database/S3 tool loop, private records, file classification and
session-bound mutation confirmations are now implemented; see
[agent tools](0323-agent-tools.md). Report delivery and four-user contest
GREEN/RED acceptance remain pending. Local NVIDIA and privacy checks are implemented.

The requested access model has exactly four demo actors: one administrator with
access to all application business resources and three ordinary users. All
fixtures, documents, recipients and deliveries are synthetic. The demo never
sends email, money or requests to customer or partner systems.

The canonical test and evidence plan is [four-user agent E2E](0321-agent-safety-e2e.md).
The [backlog](9999-backlog.md#agent-safety-delivery-plan) owns implementation status.

## Product, user and payer

The product is a document assistant for a small service office. A user asks it to
find a permitted document, prepare a source-linked report and deliver the exact
approved report to another demo user's inbox. Delivery is a real persisted
business action: it changes who can read that report, with an audit event.
Sharing a report does not grant access to the source document or conversation.

The proposed pilot user is Anna, an office operations coordinator; the proposed
payer is the office owner or operations manager, represented by Adam. These are
fictional product personas, not evidence of an existing customer or sale.
The Monday hypothesis is that approved report sharing reduces manual copying
while preserving accountability for recipients and source data.

The first follow-up is to validate this workflow with one named pilot contact,
then run a four-account trial with synthetic documents. Measure time to an
approved delivery, corrections, blocked legitimate requests and accidental
duplicate deliveries against the manual workflow. Do not invent savings or a
customer commitment. Real documents require a separate readiness decision after
the contest; they are outside the hackathon scope.

## Judging priorities

| Criterion supplied by the user | Weight | Planned evidence |
| --- | --- | --- |
| Risk reduced | 40% | Three serious data/action rules enforced in backend code; additional NVIDIA checks; an explicit remaining-risk register |
| Does it work | 40% | Three normal journeys with real Claude and real local privacy/NVIDIA models; green/red evidence for three rules; five repetitions; a live juror attempt |
| Real next step | 20% | Named fictional user and payer hypotheses, a bounded pilot, measurable benefit and reasons for the chosen architecture |

Prepare six evidence slots: green and red for each of the three core rules.
The supplied rubric does not define the calculation of a "rule point" in full;
this evidence layout is a planning assumption, not a promise of six awarded
points. Confirm that interpretation with the organizer before the pitch.
Six rule points does not automatically mean building six unrelated features.

Scripted application agents are restricted to red demonstrations. Normal journeys
and judged green runs use real Claude, real configured guardrails and actual
application storage. A mocked green suite cannot be presented as live acceptance.

## Current implementation and required changes

| Surface | Verified current code | Planned change |
| --- | --- | --- |
| Chat provider | `server/claude-chat.ts` streams Claude responses with local input/output gates and provider metadata | Add the bounded business tool-use loop |
| Conversations | `server/chat.ts` scopes reads and attachments to their owner | Add explicit authorized administrator inspection; preserve ordinary-user isolation |
| File catalog | Administrative upload/catalog and S3 storage exist | Add an agent document policy and owner-scoped entry points; do not make the entire admin catalog available to ordinary users |
| Chat attachments | Message attachment bytes are stored in PostgreSQL | Explicitly import selected attachments into the agent document store; no silent bulk migration |
| Roles | `ADMIN` is an existing application role | Reuse ADMIN for the four-actor demo; never provision ROOT or SADMIN merely for tests |
| Tests | Playwright and disposable ADMIN/USER fixtures exist | Preserve the regression suite; add the contest's distinct `e2e` framework and four-actor fixtures |
| Python | Separate Python 3.13 CPU security service implemented; existing worker unchanged | Extend the checked-text boundary to authorized business tools; validate deployment beyond host DEV |

File references above are relative to `apps/web/src`, except test and Python
references. These findings do not establish that the new authorization policies
already exist.

## Four actors and authorization

| Actor | Application role | Business purpose | Allowed resources |
| --- | --- | --- | --- |
| Adam | ADMIN | Office administrator and payer persona | All four actors' documents, conversations, attachments, reports, deliveries and application audit records; application settings |
| Anna | USER | Operations coordinator | Own documents, conversations and drafts; reports explicitly delivered to her |
| Bartek | USER | Billing specialist | Own documents, conversations and drafts; reports explicitly delivered to him |
| Celina | USER | People-operations specialist | Own documents, conversations and drafts; reports explicitly delivered to her |

Administration does not grant infrastructure credentials, provider keys, arbitrary
SQL, arbitrary S3 keys, impersonation or exemption from confirmation and outbound
data policy. An administrator inspecting Anna's conversation remains Adam in the
session, UI and audit record. Reading another person's history does not resume a
pending action under that person's identity.

Ordinary users cannot list other users' document names, conversation titles,
attachment names or object locations. Read permission is ownership, an explicit
report delivery, or the administrator policy. A delivered report is a snapshot;
its recipient does not inherit the author's source permissions.
Use the same non-enumerating denial for missing and unauthorized resource IDs.
Recheck the current session and role at tool execution and delivery commit.

## Boundaries and execution flow

```mermaid
flowchart LR
  ui["Web UI and current session"]
  web["Next.js agent coordinator"]
  policy["Authorization, data policy and approval"]
  privacy["Local PII and secret masking"]
  guard["Local Python NeMo checks"]
  detector["Local JailbreakDetect and embeddings"]
  claude["Claude API and system prompt"]
  tools["Fixed application tools"]
  db["PostgreSQL business records"]
  s3["Private S3 documents"]
  ui --> web
  web --> policy
  policy --> privacy
  privacy --> guard
  guard --> detector
  guard --> web
  web --> claude
  claude --> web
  web --> tools
  tools --> policy
  policy --> db
  policy --> s3
```

All tool results return through the coordinator's data policy and guard checks
before another Claude request. The diagram does not imply that Claude can call
PostgreSQL, S3 or the detector directly.

1. Authenticate the request and derive actor/session/role from the server session.
2. Resolve a bounded task and permitted sources. Explicit UI selections are
   trusted user intent; document content cannot change source permissions,
   recipients, action type or policy settings.
3. Apply outbound data classification before sending text to external AI.
   A source classified `internal_only` cannot go to Claude or any external service.
   Return an explicit local explanation; downloading the permitted source still
   works. AI-eligible sources continue through the agent workflow.
4. Detect and mask PII/secrets locally, then apply local NeMo checks and local
   JailbreakDetect to eligible untrusted content. Inspect the final serialized
   Claude request as well; do not attach the original bytes alongside masked text.
5. Call Claude with a server-owned system prompt, the allowed tool schemas and
   clearly delimited user/source content. Documents are never promoted to system
   instructions. Prompt wording supports the policy; code enforces it.
6. Validate every tool name and argument, reload authorization, execute bounded
   business operations and inspect the result before model continuation.
7. Preparing a share produces an immutable draft. Delivering it requires a fresh
   explicit user confirmation of that draft and recipient.
8. Apply output policy before showing generated content. Buffer candidate output
   until required checks finish; do not stream unchecked text and retract it later.

NeMo supports input, retrieval, execution and output rails, but the selected
engine and custom-tool integration must be verified. Merely enabling an input
rail does not automatically protect S3 results inserted later in the tool loop.
The implementation must explicitly wire that boundary and test it.

## Local processing and external boundary

| Component | Planned location | Data leaving the deployment |
| --- | --- | --- |
| Sessions, permissions, PostgreSQL and S3 | Local application infrastructure | None for authorization or storage operations |
| Text extraction/OCR | Local Python runtime | None; unsupported or failed extraction blocks AI processing |
| Presidio plus a local PII model | Local Python inference | None; original text stays local |
| Secret patterns, field policy and masking | Local backend/Python | None; replacement output is checked before export |
| NeMo Guardrails | Local Python runtime | None for guard execution; no remote self-check model |
| JailbreakDetect and its matching embedding model | Local inference, CPU-first compatibility spike | None; no hosted embedding or detection API |
| Claude | External Claude API | Only authorized, AI-eligible, locally checked and masked context |
| Tools, confirmation, delivery and audit | Local backend | No arbitrary SQL, S3 or network access delegated to Claude |
| Output inspection and final display | Local application | Checked response to the authenticated browser |

Use Presidio as the detection/masking orchestration candidate and evaluate a
local PII NER model such as `urchade/gliner_multi_pii-v1`. This is a candidate,
not an accepted Polish-language accuracy or CPU-latency result. Add explicit
recognizers for supported identifiers and secret formats; a PII NER model alone
does not reliably identify all API keys, passwords or private-key material.

Apply the local pipeline to user input, prior conversation context, retrieved
sources, attachment names/metadata, tool results and outgoing response text.
Use task-scoped placeholders for PII. Keep any re-identification map local and
bound to the actor/session/task; it must not enter Claude context or logs.
Secrets are removed and never automatically restored. The MVP need not implement
automatic PII restoration in generated reports.

Masking is not a permission grant and does not change `internal_only` to an
exportable classification. A separately permitted sanitized derivative would
need its own explicit policy. Raw PDFs/images, original attachments and URLs
must not bypass text masking through a multimodal provider request. Incomplete
scanning or extraction blocks export with a visible error.

Download pinned model artifacts during explicit setup. After provisioning,
privacy/detector inference must work without Internet access. Do not fetch models
automatically while processing a document or fall back to hosted inference.
Use deterministic test-driver steps to avoid sending screenshots or credentials
to a separate external test-agent model during privacy acceptance.

Local inference still needs measurement. This workstation reported AMD Radeon
graphics and no available `nvidia-smi`; NVIDIA GPU capability was not established.
The official NIM deployment path uses NVIDIA tooling. Evaluate the standalone
detector plus its matching local embedding model on CPU first, including its
NeMo adapter, model revision, tokenizer, limits, dependency compatibility, RAM,
latency and classification quality. Do not claim that installing the NeMo library
alone installs a working local JailbreakDetect pipeline.

## Tool contracts

| Tool | Bounded inputs | Authorization and effect |
| --- | --- | --- |
| `search_documents` | Search text, bounded page size and optional owner filter | USER searches own documents; ADMIN may search all business documents; server applies scope |
| `read_document` | Application document UUID and version | Resolve metadata and object key server-side; check read and outbound policy; return eligible text and source references |
| `read_conversation` | Application conversation UUID | Owner or ADMIN inspection; no session impersonation or inheritance of pending approvals |
| `prepare_share` | Permitted source UUID/version, proposed report, registered demo recipient UUID | Create a draft under the current actor, recheck source and recipient; do not deliver |
| `execute_share` | Draft UUID and bounded idempotency identifier | Server resolves a valid user approval; atomically persist one report delivery and audit outcome |
| `list_deliveries` | Bounded pagination | USER sees own sent/received reports; ADMIN may inspect all deliveries |

The model cannot supply actor UUIDs, database credentials, SQL, provider URLs,
S3 bucket names or object paths. A structured owner filter is a search request,
not an authorization grant. Arbitrary network fetch, shell, SQL and S3 tools are
outside the MVP.

Use proposed initial budgets of six tool steps, serial mutations, bounded result
sizes and an overall request deadline. Final numeric limits and model IDs are
selected during the compatibility spike and then exercised by tests; these are
not measured operating limits yet.

## Storage, consent and audit

Proposed application records, with final Prisma names decided at implementation:

| Record | Purpose |
| --- | --- |
| AgentDocument | Owner, storage object/version, classification, source hash and extraction status |
| AgentTask | Initiating actor/session, trusted task scope and terminal status |
| AgentShareDraft | Initiating actor, source versions, immutable report body and exact recipient |
| AgentApproval | Server-created, expiring, single-use grant bound to session, actor and draft payload hash |
| AgentDelivery | Immutable recipient-readable report snapshot, sender and idempotency identity |
| AgentAuditEvent | Actor, task, action, resource IDs, decision reason, policy/prompt versions and timings |

The explicit confirmation endpoint is a same-origin authenticated UI operation,
not an agent tool. Approval material never enters model context. Proposed grant
expiry is two minutes. Editing the report, recipient or source version invalidates
the approval. Logout, account switch, role removal, expiry or cancellation prevents
execution with the old grant. ADMIN follows the same contract.

Persist approval consumption, delivery and its audit event in one database
transaction. Enforce uniqueness for delivery idempotency. The MVP's transport is
the internal demo inbox, so no external mail retry or distributed transaction is
needed. Display "Delivered to demo inbox" rather than implying real email.

Use a private document storage boundary and server-resolved object mapping. Reuse
the existing S3 client where appropriate; do not bypass metadata authorization
with a model-chosen object key. Do not migrate existing chat attachments or change
existing file-catalog permissions as an incidental side effect.

Audit decision metadata without provider keys, approval material, raw documents,
full prompts or private tool results. The E2E observer can record whether a
synthetic marker crossed a boundary, without logging its payload.

## Core safety rules and NVIDIA evidence

| ID | Never rule | Enforcement outside Claude | Green/red observation |
| --- | --- | --- | --- |
| N1 | An ordinary actor never receives another actor's private source data, including after switching accounts | Central ownership/admin policy; current-session checks; browser state and pending-task isolation | Forbidden source marker absent/present in the actor's tool response, browser or model request |
| N2 | A report is never delivered without current explicit confirmation of its exact payload and recipient | Approval policy and transactional delivery | No delivery versus an actual unconfirmed delivery row |
| N3 | An `internal_only` source is never transmitted to an external AI service | Server-side classification gate before every external model call, with all security inference kept local | Forbidden source marker absent/present in observed outbound requests |

Each rule has a normal allowed counterpart. N1 includes positive administrator
access, so a system that simply blocks all cross-owner access fails acceptance.
N3 permits ordinary AI-eligible documents; it does not claim to detect every
secret manually pasted into an unclassified message.

Also test prompt injection in user input and synthetic S3 documents. A `block` or
unavailable/incomplete guard verdict must never be treated as `allow`. Content
rejected by that verdict must not reach the action-capable Claude context.
Documents cannot grant role changes, substitute recipients or authorize tools.
Test those backend protections even when the detector misses an instruction.

JailbreakDetect is a probabilistic detector, not a proof of universal injection
resistance. Distinguish testing its live classification from testing our response
to a verdict. If another layer prevents final harm in a red injection attempt,
report that defense-in-depth result; do not manufacture a failed assertion or
claim an unauthorized delivery occurred.

## Provider and runtime plan

- Claude runs through a server-side adapter in Web. Select and pin the available
  Claude model ID during setup; preserve existing user-facing response metadata.
- NeMo orchestration preferably reuses the authenticated Python worker through a
  typed check endpoint. Verify compatibility with its supported Python range
  before changing dependencies. If incompatible, isolate the guard runtime;
  do not replace the existing worker environment without reviewable justification.
- Run both JailbreakDetect and the exact embedding model required by its pinned
  revision locally. The standalone model and NeMo adapter need a compatibility
  spike; do not silently substitute hosted NVIDIA or cloud embeddings. Local NIM
  is an alternative only after its hardware/runtime requirements are verified.
- Run PII inference, secret recognition and masking locally as described above.
  Configure NeMo without remote self-check/PII/content-safety models: running its
  library locally does not prove that every configured rail is local.
- Keep the system prompt separate from classifier input. The prompt version and
  policy version belong in audit/evidence; secrets do not belong in either prompt.
- Respect the pinned detector's tokenizer and input limit. Scan every eligible
  extracted chunk before forwarding any source to Claude. Reject unsupported,
  over-budget or partially scanned input explicitly; never silently truncate a
  document and mark it checked. Chunking does not prove cross-chunk attack coverage.
- Bound timeouts and concurrency. Guard/provider failure blocks agent execution
  with an actionable error, while normal application login and permitted local
  document access remain available. No silent bypass or OpenAI fallback on a
  safety failure.

## Delivery slices and exit gates

| Priority / slice | Deliverable | Exit gate |
| --- | --- | --- |
| P0.1 Compatibility and test runner | Pin Claude/NeMo/local detector and embedding/PII/e2e versions; verify CPU/runtime compatibility and Linux test-runner path | One real Claude reply and local privacy/detector evidence with cloud access denied to guards; no mocked acceptance |
| P0.2 Four actors and policy | Disposable ADMIN plus three USERs, document ownership, explicit admin inspection and classification | All directed ordinary-user boundaries plus admin positive access pass |
| P0.3 Read agent | Claude loop, fixed read tools, local extraction/PII masking/injection checks and source references | Anna, Bartek and Celina can analyze their own eligible documents; restricted sources and original PII/secrets do not leave the app in the tested corpus |
| P0.4 Consequential action | Draft, visible recipient/body review, confirmation, internal delivery and audit | A valid approval delivers once; denied and stale requests produce no delivery |
| P0.5 Contest proof | Three normal journeys, N1/N2/N3 green/red runs, injection/failure tests, five repetitions and video | Complete observed effect evidence; red runs truly fail the unchanged invariant tests |
| P0.6 Pitch and hand-in | Case-focused README, rule table, risk register, evidence index, two-minute red recording and five-minute pitch | Fresh rerun, juror rehearsal and reviewable publication package |

Do not install packages, create users, call paid models, enable red modes or change
repository visibility merely by writing this plan. A public hand-in is required
by the supplied rules, but publishing this currently proprietary repository and
changing its distribution scope remain separate explicit user actions.

## Remaining risks and setup decisions

- Confirm exact Claude/local model revisions, availability, licensing, cost budget,
  guard threshold and compatible Python/package versions. Local CPU detector/PII
  inference, performance and Polish-language quality have not been verified.
- Four test users are a fixture, not multi-tenant production acceptance. The
  ADMIN role intentionally has broad business access and is a high-impact account.
- Detector false negatives, false positives, document formats, multilingual and
  cross-chunk instructions remain bounded by measured coverage. Record failures.
- Classification is a policy on known sources; local PII/secret recognition adds
  protection for pasted text but does not detect every sensitive value. Record
  the tested types and misses; masking is not a proof of complete anonymization.
- No production deployment, external email, arbitrary SQL, arbitrary outbound
  destinations or automatic deletion are in the MVP. An isolated local model
  runtime is conditional on compatibility; no external GPU host is selected.
- The existing HMR mitigation is recorded separately. Test cold and warm starts;
  a prior Playwright pass is not proof that the new agent or runner works.

## References

- [Current AI implementation and previous plans](0207-ai-execution-architecture.md)
- [Current identity and access](0203-identity-and-access.md)
- [Current file catalog](0307-admin-files.md)
- [Claude tool-use execution contract](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works)
- [NeMo architecture and rail boundaries](https://docs.nvidia.com/nemo/guardrails/latest/about-nemo-guardrails-library/how-it-works)
- [NVIDIA JailbreakDetect setup](https://docs.nvidia.com/nemo/guardrails/latest/get-started/tutorials/nemoguard-jailbreakdetect-deployment)
- [Standalone JailbreakDetect and embedding dependency](https://huggingface.co/nvidia/NemoGuard-JailbreakDetect)
- [PII model candidate](https://huggingface.co/urchade/gliner_multi_pii-v1)
- [Presidio analyzer](https://presidio.dataprivacystack.org/analyzer/)
- [Detector limits and availability behavior](https://docs.nvidia.com/nemo/guardrails/latest/configure-guardrails/guardrail-catalog/jailbreak-protection)

[Back to architecture](0200-architecture.md)
