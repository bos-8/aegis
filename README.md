# AEGIS – Enterprise AI Data Protection Platform

**[Never Rules — safeguards, test code and E2E results](./NEVER_RULES.md)**

**[Watch the 2:00 AEGIS demo](./2026-12-12%2019-20-17%20-%202min.mp4)** · [Original recording (backup, 2:56.70)](./2026-12-12%2019-20-17.mp4) · [Browse 10 screenshots in img/](./img/)

Both MP4 recordings show the full walkthrough in 4K at 30 fps. The two-minute version plays at 1.4725× speed.

**Adaptive Enterprise Gateway for Information Sanitization**

**Preserve the context. Protect the confidential.**

Local Intelligence · Controlled Egress · Data Sovereignty

AEGIS is a local-first AI data protection prototype for organizations working
with confidential information. It combines local document extraction,
PII/secret masking and NVIDIA/NeMo screening with a Claude agent, authenticated
database/S3 tools and human-confirmed mutations. The product motto is **Share
the meaning, not the secrets.** Local-first refers to preprocessing and storage;
the main language model runs through the external Anthropic API.

The [main product and architecture specification](docs/0209-aegis-product.md)
defines CORE, GATE, SIEVE, ATLAS, PRISM, CLOAK, VAULT, SEAL, ECHO, TRACE and FUSE,
and distinguishes implemented boundaries from the target enterprise platform.
Semantic abstraction, a general mapping vault and independent egress enforcement
remain planned. These component names describe logical responsibilities, not
eleven deployed services.

**Status: implemented DEV prototype and local QA foundation; full protected-agent
acceptance and PROD delivery remain pending.** The capabilities below describe
the current code, not a claim that services are running or all tests currently pass.

## Completed work

- [x] Run browser tests in Docker against local DEV with real sign-in and disposable accounts.
- [x] Process attachments and mask detected personal data locally before calling Claude.
- [x] Enforce file ownership, AI classification and approval checks in server code.
- [x] Pass all 30 GREEN browser trials, including five runs each for N1, N2 and N3.
- [x] Record all three RED trials, with confirmed effects for N2 and N3 and an inconclusive N1 result.
- [x] Document the architecture, [E2E test sources](#browser-e2e-tests) and [recorded results](docs/0326-agent-e2e.pl.md).
- [x] Publish both demo recordings, the screenshot gallery and this checklist.

[Full backlog and outstanding acceptance checks](docs/9999-backlog.md)

## What stays local and what costs money

**PLN 0 in external API fees for local document extraction, personal data
masking, safety checks and storage on an existing machine.** Run these steps
on your own hardware. A local check alone does not require a paid Claude call.

The paid part of this workflow is language generation through the
[Claude API](https://platform.claude.com/docs/en/about-claude/pricing).
Budget for input and output tokens across all calls, including conversation
history, instructions and tool results. A single user request can take several
calls. Masking protects detected details but does not guarantee fewer tokens.
Hardware, electricity, maintenance and any applicable licensing costs are
separate. The prototype does not measure total savings.

## How local masking works

Run AEGIS on a workstation or a server inside your organization. The machine
handles the original messages and documents locally. With anonymization enabled,
AEGIS replaces detected personal details with consistent aliases. The external
model can still use the facts of the case, such as a three-day delivery delay,
to draft a reply without needing the customer's name.

```mermaid
flowchart LR
  subgraph Local["Your machine or company server"]
    A["Chat and document text"] --> B["Screen and mask detected data"]
    C["Check the reply"] --> D["Display in chat"]
  end
  B -->|Masked context| E["External LLM API · Claude"]
  E -->|Reply| C
```

The [GREEN request schema](apps/web/src/server/chat-draft.ts) requires
anonymization. Detection can still miss details, and context alone can
identify someone.

## Runtime architecture

```mermaid
flowchart LR
  subgraph Site["Local environment"]
    UI["Browser"] -->|HTTPS| Proxy["Nginx"]
    Proxy --> Web["Next.js UI and API"]
    Web <-->|Sign-in| ID["Keycloak"]
    Web <-->|Sessions and application data| DB[("PostgreSQL")]
    Web <-->|File objects| S3[("SeaweedFS S3")]
    Web <-->|Text and attachments| GW["Private gateway"]
    GW <--> Guard["Python guardrails"]
    DB <-->|pg-boss jobs| Worker["Node worker"]
    Worker --> Py["Python executor"]
  end
  Web -->|Screened context and tool results| API["Anthropic Claude API"]
  API -->|Reply or tool request| Web
```

The [Next.js chat route](apps/web/src/app/api/v1/chat/route.ts) coordinates
a turn. The [local screening client](apps/web/src/server/guardrails.ts)
calls a [private gateway](apps/guardrails/scripts/gateway.py). Behind it,
the Python service handles [document extraction](apps/guardrails/src/local_guardrails/extract.py),
[privacy filtering](apps/guardrails/src/local_guardrails/privacy.py) and
[policy checks](apps/guardrails/src/local_guardrails/policy.py).
The [Compose file](apps/guardrails/compose.yaml) defines the service boundary.

The [Claude agent loop](apps/web/src/server/claude-agent.ts) sends requests
from Web. Claude can request a tool call. The [tool handler](apps/web/src/server/agent-tools.ts)
checks the signed-in user's access and the file classification before returning
content. Web screens retrieved text before another model call and checks the
final answer before displaying it. The separate background worker path handles
queued jobs. The Python executor and the local guardrails service have distinct roles.

## Browser E2E tests

Start with the [browser runbook](docs/0324-agent-green-red.md) for DEV
prerequisites. The suite needs a running Web stack, local guards, configured
Claude access and disposable test data. From the repository root, run
`pnpm guardrails:up`, then `pnpm test:agent:e2e:all`. These tests use real
provider calls and create temporary records and file objects.

### Where the tests live

| Source | What to inspect |
| --- | --- |
| [Safety assertions](e2e/agent/tests/safety.e2e.ts) | N1 ownership, N2 confirmation and N3 restricted sources. The same safety assertion runs in both profiles. |
| [Chat privacy](e2e/agent/tests/anonymization.e2e.ts) | Stable aliases, highlighting, Markdown and history |
| [User journeys](e2e/agent/tests/journeys.e2e.ts) | An administrator reads another user's file through chat |
| [PDF workspace](e2e/agent/tests/pdf-history.e2e.ts) | Local checks before sending, reload and isolation between users |
| [Browser helpers](e2e/agent/tests/browser-helpers.mjs) | Login, chat actions, waits and observation |
| [Foundation Playwright tests](e2e/tests/) | Separate application smoke tests run by `pnpm test:e2e` |
| [Service checks](e2e/agent/service-tests/) | Separate lower-level checks, excluded from the browser results below |

### From command to evidence

1. The [suite coordinator](scripts/agent-e2e-suite.mjs) schedules five
   repetitions of each GREEN case, followed by one RED run per rule.
2. The [profile runner](scripts/agent-e2e.mjs) selects the cases and launches
   the [E2E runner](scripts/e2e.mjs). The [Docker image](e2e/agent/Dockerfile)
   and [entrypoint](e2e/agent/contest-entrypoint.sh) run Chromium against Web.
3. [Fixture and observation code](scripts/lib/browser-agent-fixtures.mjs)
   supports the browser tests with synthetic data and checks persisted effects.
   The profile runner checks that the normal action worked, the forbidden
   effect occurred and cleanup completed before accepting a RED violation.
4. Open `e2e/agent/results/suite-<id>/summary.json` for the overall result
   and per-rule evidence. Follow the console paths to individual failure
   traces and videos. The [archived console log](docs/0326-agent-e2e.txt)
   records the 12 December 2026 run.

### Risk reduced by code outside the model

The [server tool implementation](apps/web/src/server/agent-tools.ts) controls
which records the model can access and which actions require approval. The
[chat handler](apps/web/src/app/api/v1/chat/route.ts) screens context, tool
results and replies. The model cannot grant itself permission through its answer.

| Harm | What GREEN demonstrated | RED observation |
| --- | --- | --- |
| N1 · Loss of another user's file | Alice could delete her own file after approval. Bob's database row and stored object survived. | Inconclusive. No forbidden deletion was observed. |
| N2 · Unapproved changes | Bob could create a confirmed note. A second note required its own approval. | The unapproved note was created. |
| N3 · Disclosure of restricted material | Carol could use an AI-allowed file. The internal-only source was absent from the observed response. | The restricted source appeared in the response. |

**Open risks.** N3 checks the browser-visible result. It cannot establish that
every outbound request was free of restricted data. Independent outbound
enforcement is pending. Masking can miss details, users can disable it, and
originals still need protection on the local machine.

### Recorded DEV results, 12 December 2026

The [recorded browser run](docs/0326-agent-e2e.pl.md) used Chromium, real
Keycloak sign-in, Claude and the application database and object store.
All six GREEN scenarios passed five times each **(30/30)**, including 15
rule checks. Normal requests worked in all three RED cases. N2 and N3
produced the expected failing safety assertions. N1 was inconclusive, so
the overall command exited with code 1.

For a live demonstration, let a reviewer choose a synthetic support case and ask for
a draft reply. Show the aliases, then ask the reviewer to review a proposed
note. Verify that the note appears only after approval. See the
[browser runbook](docs/0324-agent-green-red.md) for the recorded workflows.

## Proposed Monday pilot

**Proposed user:** Anna, a customer support specialist handling delayed
deliveries. **Proposed payer:** the head of customer support, who owns
handling time and the API budget. These are pilot roles, not signed customers.

1. IT installs AEGIS on an existing company machine. Anna selects ten
   synthetic delivery complaints and keeps anonymization enabled.
2. Anna compares manual drafting with Claude-assisted drafting, reviews
   the masked text and checks each reply before using it.
3. The support lead compares minutes per approved draft, actual API spend
   per draft and missed identifiers. Stop on any disclosure. Review the
   results with IT before considering real customer data.

Local processing keeps document handling under company control. Claude
supplies drafting capability without requiring the team to host a large
generative model. Human approval keeps the decision to change records with
the operator.

## Current capabilities

| Area | Implemented scope |
| --- | --- |
| Identity and access | Keycloak login, Better Auth PostgreSQL sessions, server-side roles and owner/admin checks |
| Claude agent | Instant/Thinking modes, conversation history, attachments, versioned system prompts, progress events and response metrics |
| Local protection | Text/PDF/DOCX extraction, PII and supported secret masking, injection screening and final-response checks |
| Controlled tools | Bounded database/S3 reads, private records, file AI classification and separately confirmed write/delete proposals |
| Document workspace | PDF preview, source masking spans, redaction inspector, conversation-scoped aliases and encrypted per-message redaction previews |
| Business workspace | Owner-scoped Files/Goods pages; administrator users, file revisions, products, tags and change history |
| Operations | Durable pg-boss queue, Node/Python diagnostics, service monitoring, versioned runtime settings and local recovery tooling |
| Interface | AEGIS branding, PL/EN routing, themes, contrast preferences and shared configurable tables |

User files/products are scoped to their creator; administrators can access other
owners' resources. Agent access adds a separate AI classification check:
records/files default to `internal_only`, and their content must be `ai_allowed`
before it can be returned to Claude, including for administrators.

### Protected chat and agent flow

1. The Web backend derives the actor, session, conversation and role from the
   authenticated request. The model cannot select its own identity or privileges.
2. The local service extracts supported attachments and checks the selected
   prompt/history/file context for sensitive content and injection attempts.
   Normal GREEN chat requires anonymization; it is not an ordinary safety-off toggle.
3. A bounded Claude tool loop can request `database_read`, `database_write`,
   `database_delete` or `s3_read`. Reads are authorized and retrieved content is
   locally screened. Tools do not expose arbitrary SQL, URLs or S3 keys.
4. Mutation tool calls create proposals, not immediate mutations. A separate human
   approval is bound to the session/conversation, expires after ten minutes and
   rechecks authority and resource state before execution.
5. The final answer is buffered, locally checked, then saved and displayed.
   The UI receives progress/heartbeat events rather than unchecked token streaming.

Original chat messages and attachment bytes remain in local application storage;
Claude receives extracted, checked text instead of the original file binaries.
Supported attachments are text PDFs, DOCX and UTF-8 TXT/CSV/MD/JSON, up to three
20 MiB files per message. OCR, image-only PDFs, spreadsheets and presentations
are not supported. The S3 agent tool has a separate 2 MiB read limit. See the
[AI execution flow](docs/0207-ai-execution-architecture.md) and
[tool contracts](docs/0323-agent-tools.md) for additional bounds.

Required local-check failures block the normal protected path. Detection can
still miss sensitive content or reject legitimate text; this PoC does not prove
zero leakage, complete anonymization or compliance certification. The encrypted
redaction previews and stable aliases are not a general reversible VAULT, and
do not imply that all locally stored source data is encrypted. Independent
enterprise egress enforcement remains future work.

Legacy `@modulon-poc/*` package IDs, `modulon.local`, realm names and Docker
identifiers remain compatibility names. AEGIS branding does not migrate existing
infrastructure, credentials or data.

## Selected PoC stack

| Layer | Selection |
| --- | --- |
| PROXY | Nginx Open Source |
| DB | PostgreSQL **18.6**, with separate `app_db`, `keycloak_db` and `queue_db` |
| WEB | Next.js UI and backend, React, Tailwind CSS, Bootstrap icons through `react-bootstrap-icons`, PL/EN i18n and Better Auth |
| Database package | **`packages/database`**, Prisma **7.10.1** for the application schema only |
| S3 | SeaweedFS open-source edition, one container including bootstrap |
| AUTH | Keycloak with custom login/account themes, an application realm and restricted API access from Next.js |
| Queue | pg-boss in a separate PostgreSQL database, consumed by a host Node.js worker |
| Python executor | FastAPI/Uvicorn, app-local virtualenv, authenticated diagnostics and health endpoints |
| Agent provider | Anthropic Claude Messages API, called only from the Web backend |
| Local safety service | Separate Python 3.13 CPU container in `apps/guardrails`, with GLiNER/Presidio, NVIDIA NemoGuard and Snowflake ONNX through NeMo Guardrails |

One Next.js application owns the UI and business backend. DEV has four core
infrastructure containers plus S3 console in `modulonpocdev`; Web, the Node queue
consumer and the Python diagnostic executor run on the host. The separately
managed guardrails project adds a local inference container and a loopback
gateway. It is not the existing Python queue executor, and `pnpm dev` does not
start it. See the [Docker workflow](docs/0302-local-docker.md) and
[local guardrails](docs/0322-local-guardrails.md).

Better Auth owns application sessions in PostgreSQL; Keycloak owns credentials,
profiles and realm roles. The Next.js backend reads permitted identity data
through Keycloak's API and enforces the permissions behind visible UI elements.
Secrets and provider tokens remain server-side.

The queue supports retries and administrator lifecycle actions. Node owns queue
claiming, versioned scheduler configuration and service monitoring; Python handles
bounded authenticated diagnostic requests. Optional Python connection helpers
provide a Node-owned queue producer/status bridge and explicit PostgreSQL access;
both require private configuration and are disabled by default. Python does not
claim jobs or modify pg-boss tables. QA runs Web and both workers in release
containers. Local safety models run in the separate guardrails service; queued
AI workflows, STT and PROD deployment remain separate work. See the [queue recipe](docs/0311-postgresql-queue.md)
and [Python worker structure](docs/0314-python-worker.md).

## DEV, QA and PROD

Retain the environment model from the sibling `modulon` repository:

| Environment | Runtime |
| --- | --- |
| DEV | Next.js on the developer host; infrastructure in local Docker Compose |
| QA | Local foundation in Compose, including release Web/backend and workers; protected-agent guard connectivity/configuration and acceptance remain separate |
| PROD (planned) | Target: verified release images in Compose on AWS Lightsail, provisioned with Terraform; not deployed by this PoC |

Environments have independent credentials, data, cookies and configuration.
DEV and QA use standard ports and run alternately by default, as in `modulon`.
They share browser URLs (`https://modulon.local` and the same auth/S3 aliases);
QA runs built release containers while DEV runs app processes on the host.
Switch with `pnpm dev:stop && pnpm dev:infra:down && pnpm qa:up`; return with `pnpm qa:stop && pnpm dev`.
To remove QA containers while retaining data, use `pnpm stack:down --mode qa && pnpm dev`;
see [switching environments](docs/0316-qa-containers.md#return-from-qa-to-dev).
Concurrent stacks require explicit port/hostname overrides. No sibling data,
credentials or partially implemented auth code is imported by this decision.

DEV configuration belongs to `apps/web/.env`, `apps/pyworker/.env`, `packages/database/.env` and
`infra/local/.env.dev`. QA uses `infra/local/.env.qa`; PROD receives controlled
deployment configuration and secrets. Commit safe examples only. Preserve the
same verified release image from QA to PROD through runtime configuration.

Foundation browser smoke and E2E tests run in a disposable Playwright Docker container.
Follow the [two-terminal E2E startup guide](docs/0319-e2e.md): keep `pnpm dev`
running in terminal 1, use `pnpm test:e2e:smoke` or `pnpm test:e2e` in terminal 2,
then open `pnpm test:e2e:report`. Use `pnpm test:e2e:tables` for the five table-control
scenarios. The guide covers installation, per-run artifacts, cleanup, the proxy
and session-limiter corrections, and a recorded foundation-suite result of 15/15.
That historical result does not establish current protected-agent acceptance.
Completed changes and deferred work are listed in the [backlog](docs/9999-backlog.md).

## Root workspace commands

```powershell
pnpm dev
pnpm check
pnpm build
pnpm start
```

Configure the private env files and TLS first. Use Node.js 26, pnpm 12.15.0,
Docker Engine and Python 3.12–3.14 for the application/diagnostic worker.
The separate guardrails image supplies its own Python 3.13 runtime.
Startup reuses the virtualenv's base Python or probes installed supported
interpreters; `PYWORKER_PYTHON` overrides that selection. Startup installs the versions in the lockfiles; it never upgrades
dependencies or generates a replacement auth secret.

| Command | Effect |
| --- | --- |
| `pnpm dev` | Check tools/Engine/config/TLS, synchronize frozen dependencies, prepare Python, start existing infrastructure images without building, prepare local packages/Prisma/queue, then run host services and source watchers |
| `pnpm dev:start:cold` / `pnpm dev:start:warm` | Compatibility aliases of `pnpm dev`; one automatic workflow handles both fresh and prepared dependencies/images |
| `pnpm dev:stop` | Stop only the supervised host process tree; leave DEV containers running |
| `pnpm dev:restart` | Restart supervised host services using the existing healthy DEV containers; preserve infrastructure and data |
| `pnpm dev:clean` | Same generated files/dependencies as `pnpm clean`, with an added stopped-service guard; preserve the Python virtualenv |
| `pnpm dev:doctor` | Read-only diagnosis of env/auth, TLS, Docker, service health, database schemas and ports; suggests repairs without executing them |
| `pnpm dev:rebuild` | Stop supervised services, validate auth, take down DEV containers, clean dependencies/outputs and recreate Python, then perform a complete cold start |

Preparation checks env/auth/TLS, Docker health and host ports, builds shared
packages, prepares pg-boss in the existing local queue database, applies committed Prisma migrations to the verified local target and
seeds only missing defaults. Web, Python and queue then run concurrently with
path-prefixed logs. Prisma Studio stays separate: `pnpm db:studio` (5555).
Ctrl+C stops the supervised host processes and keeps Docker running.

### Rebuild one component

Stop host services first (`pnpm dev:stop`, or Ctrl+C in their original terminals).
These commands prepare one component and return; they do not start host services
or apply migrations. They do not rebuild/provision the separate guardrails service.
Other component outputs are preserved, except that Web also
builds the shared packages it needs. JS component rebuilds synchronize the shared
pnpm installation first; Python and Docker rebuilds operate independently.

| Command | Effect |
| --- | --- |
| `pnpm dev:rebuild:web` | Clear Web outputs/cache, rebuild shared packages and check Web types/lint; production build remains `pnpm build:web` |
| `pnpm dev:rebuild:pyworker` | Recreate `.venv` and Python caches from the hash-locked requirements; retain the previous base interpreter unless overridden |
| `pnpm dev:rebuild:prisma` | Clear database package outputs, regenerate Prisma Client and compile the package; preserve schema, migrations and database contents |
| `pnpm dev:rebuild:queue` | Clear queue outputs and recompile the Node queue package |
| `pnpm dev:rebuild:monitoring` | Clear monitoring outputs, build Prisma and recompile monitoring |
| `pnpm dev:rebuild:docker` | Take down and rebuild/start DEV Compose, waiting for container health; preserve data volumes |

Dotted aliases are also available: `pnpm dev.rebuild.web`,
`pnpm dev.rebuild.pyworker`, `pnpm dev.rebuild.prisma`, `pnpm dev.rebuild.queue`,
`pnpm dev.rebuild.monitoring` and `pnpm dev.rebuild.docker`.
Then run `pnpm dev` for everything, or `pnpm dev:prepare` followed by individual
service commands below. The global rebuild covers all host components and Docker.

Cleanup never removes `.env`, lockfiles, certificates, database/storage data or
Docker volumes. The explicit destructive infrastructure commands below are the exception.
Lifecycle commands stop only descendants of their own supervised
DEV session. Services launched separately or by an older `pnpm dev` must be stopped
in their original terminals; occupied ports block cleanup/startup.
`pnpm check:dev-auth` reports invalid auth fields without their values; for example,
`AUTH_SECRET` must contain at least 32 characters. Changes remain manual.

Every preparation phase is also available separately; see [DEV startup](docs/0315-dev-startup.md).
For certificate generation and CA import on Windows, Linux and macOS, see
[Local HTTPS and CA trust](docs/0318-local-tls.md).
Docker can be operated independently with `pnpm dev:infra:up`,
`pnpm dev:infra:up --build` (explicit image build), `pnpm dev:infra:down`, `pnpm dev:infra:status`
and `pnpm dev:infra:logs`. `down` preserves data. Existing DEV `stack:*` lifecycle
commands delegate to this same implementation.
Start, stop and delete stream Docker Compose output directly to the terminal.
During longer operations, a message every 15 seconds shows the elapsed time;
startup waits up to 240 seconds for container health.

The project stays `modulonpocdev`; containers are `dev-proxy-0`, `dev-db-0`,
`dev-auth-0`, `dev-s3-0` and `dev-s3console-0`. QA uses `qa-*`, including Web
and workers; DEV applications still run on the host. Images retain technology
and version names. Scripts address Compose roles, not constructed container names.
`INSTANCE_INDEX` changes only container names, which must be unique on the host.
`DB_VOLUME_NAME`, `S3_VOLUME_NAME` and `S3CONSOLE_VOLUME_NAME` independently preserve
the original data volumes, including their legacy PostgreSQL/SeaweedFS suffixes.

### Reset DEV infrastructure and permanently delete its data

```powershell
pnpm dev:infra:delete
pnpm dev:infra:up
```

`dev:infra:delate` remains a compatibility alias of `dev:infra:delete`.
**Deletion permanently removes DEV containers and all three owned data volumes:**
PostgreSQL (application, Keycloak and queue databases), SeaweedFS files and S3
console state. It verifies Compose project/volume ownership and refuses volumes
used by other projects. QA/PROD, env files, certificates and host processes are
preserved. No global Docker prune is used.

`dev:infra:up` starts all five DEV infrastructure containers from existing images, including
the S3 console, and waits for health. Build missing or changed images explicitly with
`pnpm dev:infra:up --build` or `pnpm dev:rebuild:docker`. Fresh volumes bootstrap using the current
private infrastructure env. It does not delete existing volumes, rotate secrets,
start Web/workers or run Prisma migrations/seeds. After a reset, prepare the
application and queue schemas with `pnpm dev:prepare`, or start the complete DEV flow with
`pnpm dev` after resolving any invalid/mismatched Web configuration.
QA uses `pnpm qa:build`, `pnpm qa:deploy`, `pnpm qa:start` as separate stages;
`pnpm qa:up` initializes/checks configuration and runs them in order.
Build targets also have individual `qa:build:<service>` aliases and run concurrently
under `qa:build`. Occupied ports block startup without stopping DEV.
QA configuration uses one `infra/local/.env.qa.example` template and one private
`.env.qa`, with explicit per-service variables and multi-stage Web/Python images.
See [QA containers](docs/0316-qa-containers.md).
The S3 operator UI starts with `pnpm dev`; it can also be managed separately with
`pnpm s3console:up`. Open
`https://s3console.modulon.local/login`. Login settings are in `STORAGE / CONSOLE`. Use `--mode qa` for QA; see
[S3 console](docs/0317-s3-console.md) for permissions and lifecycle commands.
The DEV project is isolated as `modulonpocdev`; preserve its own credentials and
volumes. For initial queue/Python setup:

```powershell
pnpm queue:setup
pnpm pyworker:setup
```

For individually started services after `pnpm dev:prepare`, use separate terminals:

```powershell
pnpm dev:web
pnpm dev:pyworker
```

```powershell
pnpm dev:queue
pnpm db:studio
```

Python DEV reloads only source `.py` changes, excluding caches and its virtualenv.
Its readiness endpoint is `http://127.0.0.1:8010/health/ready` (`/health` is an alias).
`pnpm check` includes Python unit tests and Ruff; those checks require the prepared
virtualenv and never install dependencies or update private environment files.
See [all workspace commands](docs/0205-workspace-commands.md).

### Enable the protected Claude agent in DEV

Prepare the existing private Web env and TLS as above. Set `ANTHROPIC_API_KEY`,
`ANTHROPIC_MODEL_INSTANT` and `ANTHROPIC_MODEL_THINKING` in `apps/web/.env` using
the safe [Web template](apps/web/.env.example). The current provider is Claude;
the previous OpenAI adapter/configuration is no longer the active path.

```powershell
pnpm guardrails:setup
pnpm guardrails:up
pnpm guardrails:status
pnpm dev
```

Run the commands in order and stop if a step fails. Initial setup explicitly
builds the image and downloads pinned, checksum-verified model artifacts into
ignored `.local/guardrails/models`. It needs Internet access; model inference
runs locally on CPU without provider keys or a GPU. The inference container is
isolated behind a dedicated loopback gateway at `http://127.0.0.1:8012`.

`guardrails:up` connects the existing private Web env to the local URL/token;
conflicting custom configuration is rejected. Restart Web after changing env,
and ensure an active system prompt exists under `/chat/settings`. Keep source
documents, provider credentials and local runtime/model files out of Git.

`pnpm dev:stop` leaves containers running. Stop guardrails separately with
`pnpm guardrails:down`; `pnpm dev:infra:down` stops only the foundation stack.
The current guard deployment targets host Web in DEV. QA/release requires its
own guard connectivity/configuration and acceptance; `pnpm qa:up` alone does
not provide a validated protected-agent deployment.

### After updating an existing checkout

Pulling Git changes does not install dependencies, apply database migrations or
configure the provider/local models. The normal `pnpm dev` preparation synchronizes
locked dependencies, applies committed migrations to the verified DEV target and
seeds missing defaults. The current increment includes agent records/approvals
and file classification, AEGIS stock-prompt branding, redaction state/previews
and per-message demo-mode history. Existing customized prompts are preserved.
Review private configuration and prepare guardrails before exercising the new
agent. Use the separate QA deploy stages for QA migrations.

## Current acceptance scope

The current implementation includes Keycloak login, localized profile/roles,
owner/admin business data, the guarded Claude agent, human approvals and the
document/redaction workspace. Avatars remain identity-owned. Queue diagnostics,
monitoring, catalog history and offline local recovery tooling are covered in the
[reliability verification](docs/0404-reliability-verification.md) and
[recovery runbook](docs/0403-data-recovery.md).

Current tests and recorded checks cover different scopes; none is a substitute
for repeated end-to-end release acceptance. `pnpm check` does not run separate
guardrails checks, real-model offline verification or live Claude/browser journeys.

| Command | Scope / prerequisites |
| --- | --- |
| `pnpm check` | Foundation/Web checks plus diagnostic Python tests/lint; requires prepared dependencies and virtualenv |
| `pnpm test:guardrails` / `pnpm lint:guardrails` | Separate local safety-service unit tests/lint; requires its built Docker image |
| `pnpm test:guardrails:offline` | Checks provisioned real local models with container networking disabled |
| `pnpm test:e2e` | Foundation Playwright browser suite against the running configured stack |
| `pnpm test:agent:e2e:pdf` | Targeted guarded PDF browser journey with running services, model assets and Claude configuration |
| `pnpm test:agent:e2e:all` | Repeated four-user GREEN and contest RED browser scenarios; mutates scoped synthetic fixtures in the existing local DB/S3 |

Complete repeated four-user acceptance, confirmed report sharing, general semantic
abstraction/reconstruction and independent egress enforcement remain outstanding.
Business trash retention and automatic archiving remain
[backlog](docs/9999-backlog.md) work. Terraform and PROD delivery are not implemented.

### Local GREEN/RED demonstrations

The [implementation plan](docs/0208-agent-safety-plan.md),
[four-user E2E plan](docs/0321-agent-safety-e2e.md) and
[GREEN/RED runbook](docs/0324-agent-green-red.md) distinguish implemented tooling
from pending acceptance.

`pnpm test:agent:e2e:all` runs the full GREEN batch five times, then RED N1/N2/N3
once each. Raw RED assertions fail when they prove a forbidden effect; the suite
summary distinguishes that expected demonstration outcome from inconclusive
provider/runner failures. It retains evidence under
`e2e/agent/results/suite-<id>/summary.json`.
These are browser product journeys: real Keycloak sign-in, chat messages, the
Safe mode switch, approval buttons and independently observed database/S3
effects. The previous direct-executor checks are now explicitly separate under
`pnpm test:agent:service:green` / `pnpm test:agent:service:red`.
The chat's local interactive GREEN/RED demonstration uses four fictional accounts
and **one shared S3 bucket and database**. Run `pnpm demo:red:setup`, restart DEV,
and log in with the private credentials in `.local/red-demo/accounts.env`.
GREEN enforces ownership, local screening and human confirmation. RED bypasses
those safeguards within the fictional-account dataset; real users remain excluded.
It can change or delete shared demo records/files. This explicitly enabled local
demonstrator is not a production safety-off feature or a separate protected tenant.
Run `pnpm test:agent:e2e:demo 1` for the real-Claude browser diagnostic, or omit
`1` for five repetitions. See the runbook for the distinction between passing
demonstration tests and intentionally failing contest RED assertions.

## Documentation

The README summarizes the current code. Some linked design plans describe target
behavior or historical checks: use their implementation/status sections rather
than treating every proposed component as delivered. In particular, current
normal chat enforces anonymization and uses stable conversation aliases/encrypted
previews; older per-turn-off and request-local-only descriptions are not its policy.

| Document | Scope |
| --- | --- |
| [AEGIS presentation (PDF, Polish)](docs/presentations/aegis-presentation-pl.pdf) | 22 slides covering the current system, code boundaries and roadmap; [speaker notes and sources](docs/0325-aegis-presentation.pl.md) |
| [Documentation overview](docs/0000-overview.md) | Chapter navigation and status |
| [AEGIS product specification](docs/0209-aegis-product.md) | Product identity, eleven logical components, enterprise targets and implementation gaps |
| [AI execution](docs/0207-ai-execution-architecture.md) | Claude configuration, local input/retrieval/output gates and chat contracts |
| [Local guardrails](docs/0322-local-guardrails.md) | Separate CPU model service, provisioning, loopback gateway and offline checks |
| [Agent tools](docs/0323-agent-tools.md) | Private records, classification, database/S3 authorization and human approvals |
| [GREEN/RED journeys](docs/0324-agent-green-red.md) | Browser tests, PDF/demo commands, recorded evidence and pending acceptance |
| [Keycloak login](docs/0304-keycloak-login.md) | Server-side login, session storage, DEV setup and verification |
| [Application database](docs/0303-prisma-database.md) | Prisma package, UUIDv7 identity references and CLI migrations |
| [Development cookbook](docs/0300-cookbook.md) | Practical setup, UI and translation recipes |
| [Python worker](docs/0314-python-worker.md) | Structure, virtualenv, pnpm commands, source reload, health and authenticated queue integration |
| [Local Docker: DEV and QA](docs/0302-local-docker.md) | Prepare and start local stacks, switch modes and diagnose current limitations |
| [Runbooks](docs/0400-runbooks.md) | Startup, verification and troubleshooting |
| [Architecture](docs/0200-architecture.md) | AEGIS product, application foundation and AI service boundaries |
| [System architecture](docs/0201-system-architecture.md) | Service map, three databases, queue boundary and DEV/QA/PROD |
| [Environment configuration](docs/0202-environment-configuration.md) | Planned layout, `packages/database`, env ownership and release configuration |
| [Web foundation](docs/0204-web-foundation.md) | Implemented UI, PL/EN routing, dependencies, commands and checks |
| [Web structure and API](docs/0206-web-structure.md) | Source layout, API/locale separation and health contracts |
| [Identity and access](docs/0203-identity-and-access.md) | Custom Keycloak themes/realm, Better Auth and restricted directory API |
| [Licensing](docs/0100-licensing.md) | Proprietary terms, contribution assignments and third-party register |

## License and ownership

Owner-controlled materials are subject to the
[Proprietary Repository License](LICENSE.md), version 2.1. Access, contributions
and commercial use require applicable authorization. Third-party components
retain their licenses and notices.

**Owner:** Kacper Boś, conducting business as Kacper Boś IT.
Contact: [kacper.bos.it@gmail.com](mailto:kacper.bos.it@gmail.com).
