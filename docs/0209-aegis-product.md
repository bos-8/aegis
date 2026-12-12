---
brief: AEGIS product identity, enterprise information-boundary architecture, component contracts and prototype delivery scope.
tags: [architecture, product, aegis, security, privacy, semantic-dlp]
---

# AEGIS – Enterprise AI Data Protection Platform

**Adaptive Enterprise Gateway for Information Sanitization**

**Preserve the context. Protect the confidential.**

Local Intelligence · Controlled Egress · Data Sovereignty

AEGIS is the main project and product name. Its product direction is a
local-first platform protecting the enterprise information boundary while
allowing useful access to external AI. The name evokes a shield or protective
cover. The product motto is **Share the meaning, not the secrets.**

The intended technical category is context-preserving semantic data loss
prevention for AI integration. Context preservation and leakage prevention are
objectives to measure, not guarantees established by this prototype. Trademark
and domain availability have not been verified.

## Product and current delivery

The current application is an AEGIS prototype: authenticated Claude chat,
private records, controlled S3 reads, owner/admin authorization, separate human
confirmation of mutations, local text/PDF/DOCX extraction, PII/secret masking,
NVIDIA/NeMo injection screening and checked responses. Local models run in a
separate Python service. Next.js owns the UI, application APIs and tool executor;
PostgreSQL, Keycloak and SeaweedFS provide supporting services.

The eleven names below are **logical responsibility boundaries**. They are not
eleven implemented microservices or eleven independently validated engines.
Semantic abstraction, general reversible tokenization and an independent
enterprise egress gateway remain future work.

| Component | Expansion | Responsibility | Current implementation or gap |
| --- | --- | --- | --- |
| **AEGIS CORE** | Context-aware Orchestration and Routing Engine | Pipeline orchestration and routing | Partial: chat route, bounded Claude tool loop and local guard calls |
| **AEGIS GATE** | Governed Access and Traffic Enforcement | Authentication and integration boundary | Partial: authenticated Next.js APIs and fixed Claude adapter; MCP/general provider-compatible gateway planned |
| **AEGIS SIEVE** | Sensitive Information Extraction and Validation Engine | Detect protected information | Partial: local NER, patterns and document extraction; comprehensive IP/project/code/enterprise-secret detection not implemented |
| **AEGIS ATLAS** | Adaptive Taxonomy and Local Analysis of Semantics | Meaning, entity relationships and business context | Planned: dedicated semantic analysis and usefulness evaluation |
| **AEGIS PRISM** | Policy, Risk and Information Sensitivity Management | Policy and risk decisions | Partial: server roles, ownership, file/record classification and confirmation policy; full risk engine and provider trust policy planned |
| **AEGIS CLOAK** | Context-preserving Local Obfuscation and Abstraction Kernel | Information transformation | Partial: local masking and request-scoped pseudonyms; generalization and semantic abstraction planned |
| **AEGIS VAULT** | Verified Access to Unmasking and Local Tokens | Authorized local mapping storage | Planned: encrypted, scoped mapping vault; no general durable re-identification map currently exists |
| **AEGIS SEAL** | Secure Egress Authorization Layer | Independently authorize outbound data | Planned: separate final egress enforcer; current application screening is not an independent network choke point |
| **AEGIS ECHO** | Entity-aware Contextual Handling of Outputs | Response screening and local reconstruction | Partial: buffered output checks and local own-first-name display; general reconstruction planned |
| **AEGIS TRACE** | Telemetry, Reporting, Auditing and Compliance Evidence | Decisions, audit and operating evidence | Partial: approval/prompt records, typed diagnostics and test evidence; complete security audit pipeline planned |
| **AEGIS FUSE** | Fail-closed Unified Security Enforcement | Block operations when verification fails | Partial: mandatory guard availability, bounded timeouts and fail-closed chat gates; organization-wide enforcement planned |

Current source mapping: `apps/web/src/app/api/v1/chat/route.ts`,
`apps/web/src/server/claude-agent.ts`, `agent-tools.ts`, `guardrails.ts`, and
`apps/guardrails/src/local_guardrails/`. These existing paths remain canonical
until a separate extraction or service split is justified.

## Target logical architecture

The target pipeline below adds semantic reasoning and independent egress
enforcement to the implemented local screening path. TRACE and FUSE apply across
the pipeline rather than serving as optional last steps.

```mermaid
flowchart LR
  client["User / enterprise application"]
  gate["GATE: authenticate and integrate"]
  core["CORE: orchestrate"]
  sieve["SIEVE: detect"]
  atlas["ATLAS: understand context"]
  prism["PRISM: decide"]
  cloak["CLOAK: transform"]
  vault["VAULT: local scoped mappings"]
  seal["SEAL: independently authorize egress"]
  provider["Approved external AI"]
  echo["ECHO: screen and reconstruct"]
  trace["TRACE: decision evidence"]
  fuse["FUSE: fail closed"]
  client --> gate --> core --> sieve --> atlas --> prism
  prism -->|ALLOW or TRANSFORM| cloak --> seal --> provider --> echo --> client
  prism -->|REVIEW| client
  prism -->|DENY| fuse
  cloak <--> vault
  vault --> echo
  core -.-> trace
  seal -.-> trace
  echo -.-> trace
  fuse -.-> core
  fuse -.-> seal
```

### CORE and GATE

CORE manages stage ordering, local model execution, request budgets and routing.
GATE authenticates callers and integrates approved applications/providers. The
model never supplies the authenticated owner, session, role or confirmation.
An external-content analyzer should have no action tools. Retrieved documents
remain untrusted data even when a detector allows them.

### SIEVE and ATLAS

SIEVE is intended to identify PII, financial identifiers, credentials, internal
addresses, source code, project names and business secrets through NER, patterns,
dictionaries and local classifiers. Only part of that coverage exists today.
ATLAS is intended to analyze relationships and determine which facts can be
removed or generalized while preserving task usefulness. It must not be equated
with the current NER model or an unverified claim of semantic understanding.

### PRISM

The target decision vocabulary is **ALLOW**, **TRANSFORM**, **REVIEW**, **DENY**.
Inputs include user permissions, data classification, destination trust and
enterprise rules. A model's risk suggestion cannot override a server denial.
Today the concrete gates use owner/role predicates, `ai_allowed`/`internal_only`,
typed allow/block results and separate approval cards; the four-decision risk
engine is a target contract, not the current API schema.

### CLOAK and VAULT

CLOAK is intended to support redaction, pseudonymization, masking,
generalization, tokenization and semantic abstraction. Tokens should retain
relationships needed for a task while minimizing disclosed facts.

VAULT would store encrypted mappings locally, scoped to tenant, user, session,
conversation and purpose, with expiry, access checks, key management and audited
reconstruction. Never send mappings or encryption keys to a provider. The
current request-local replacement map is discarded; it is not VAULT. The fixed
own-user greeting token is a local display feature, not general unmasking.

### SEAL, ECHO, TRACE and FUSE

SEAL must independently inspect the transformed outbound payload, authorize its
destination and block dispatch when verification is incomplete. A future
enterprise deployment must prevent alternate paths from bypassing this gate;
the current model-service network isolation alone does not provide that.

ECHO checks outputs before displaying or storing them. Reconstruction requires
the same current user/session authorization as the originating operation.
TRACE should record policy/model versions, stage outcomes, durations, destination,
request correlation and approval outcomes without original sensitive content,
mapping values, credentials or model reasoning by default. Such evidence is not
by itself a compliance certification.

FUSE blocks dispatch when a mandatory engine is unavailable, the request exceeds
its budget or a policy cannot be evaluated. A test failure or transport error
must remain visible and cannot be relabeled as a successful safety demonstration.

## Local and external processing

| Stays local | May cross the provider boundary after policy approval |
| --- | --- |
| Source documents, extraction and original profile attributes | Checked, transformed task context |
| PII/secret detection and NVIDIA/NeMo screening | Bounded approved tool results |
| Roles, ownership checks, classification and confirmation | Approved fixed system instructions and tool schemas |
| Future VAULT mappings and keys | Provider response, returned for local ECHO checks |
| Local response screening and controlled personal address | No general reconstruction map or profile export |

The prototype has an explicit per-turn PII anonymization switch. OFF preserves
personal data while retaining supported secret masking and other checks. This
is a demonstration/user choice, **not an enterprise policy override design**.
Enterprise PRISM must govern who can change transformation policy. Current
detectors have false positives and false negatives; they do not prove zero leak.

## Illustrative transformation

Local source, using fictional information:

> Analyze the performance of Jan Kowalski at Example Technologies, responsible
> for SAP and earning PLN 18,450.

Target SIEVE identifies the person, company and exact remuneration as three
protected facts under this example policy. ATLAS analyzes their relationships;
PRISM selects TRANSFORM; CLOAK pseudonymizes and generalizes; SEAL authorizes the
result:

> Analyze the performance of EMPLOYEE_001 at COMPANY_001, responsible for SAP and
> earning PLN 15,000–20,000.

This example assumes policy permits disclosing SAP and the salary range. A range
and job context can still identify someone; the example is not an anonymity
guarantee. Company detection and salary generalization shown here are planned,
not an implemented acceptance claim.

## Architectural layers

| Layer | Components |
| --- | --- |
| L1 Integration | GATE |
| L2 Orchestration | CORE |
| L3 Intelligence | SIEVE, ATLAS |
| L4 Governance | PRISM |
| L5 Transformation | CLOAK |
| L6 Secure persistence | VAULT |
| L7 Enforcement | SEAL |
| L8 Response processing | ECHO |
| Cross-cutting observability | TRACE |
| Cross-cutting resilience and security | FUSE |

## Potential repository organization

This is a future modular organization, not a request to create empty services or
move the working application during branding:

```text
aegis/
├── apps/                 # aegis-console, aegis-gate
├── engines/              # aegis-core, sieve, atlas, prism, cloak, echo
├── security/             # aegis-vault, aegis-seal, aegis-fuse
├── observability/        # aegis-trace
├── packages/             # contracts, schemas, policies, classifiers, connectors, sdk
├── infrastructure/
├── benchmarks/
├── research/
└── docs/
```

The current monorepo keeps `apps/web`, `apps/guardrails`, `apps/pyworker` and
existing packages. Legacy `@modulon-poc/*` package IDs, `modulon.local`, realm,
cookie and Docker identifiers remain compatibility names. They do not change the
AEGIS product identity or authorize infrastructure/data migration. Immutable
historical migrations and upstream attribution remain historical records.

## Branding assets and assistant identity

The supplied `AEGIS-logo-light.svg`, `AEGIS-logo-dark.svg`, `AEGIS-shield.svg`
and `AEGIS-shield-light.svg` in `apps/web/public` are the source artwork.
`BrandLogo` selects variants with the application's theme CSS. The header uses
the shield; the homepage uses the full wordmark; the project illustration uses
the shield. Identity themes and Nginx fallback pages carry copies for use while
the Web application is unavailable. The SVG app icon and derived PNG/ICO
favicons replace the previous imagery. Source SVGs are preserved unchanged.

Product metadata, authentication labels, PL/EN pages and env examples use AEGIS.
The branding migration creates a new version of the active factory-default
assistant prompt only; it retains old prompt history and does not overwrite
custom prompts. Existing technical compatibility names are listed above.

Verified locally with a real Chromium browser and trusted local TLS: both PL/EN
homepages, light/dark theme switching, a 390-pixel viewport without horizontal
page overflow, all eleven ecosystem rows, eight artwork/icon endpoints and the
AEGIS Keycloak login logo. The identity image was rebuilt and the existing DEV
identity service refreshed; Nginx's fixed fallback-asset allowlist was extended
for the supplied SVGs and its configuration checked before reload. Application
typechecking, targeted ESLint, 35 auth/preference checks and the RepoRoute basic
taxonomy/link/Markdown checks passed. Mermaid received basic fence/structure
checking only, not a strict parser-backed acceptance check.

## Potential editions and research

| Proposed edition | Intended audience or use |
| --- | --- |
| AEGIS Community | Basic capabilities |
| AEGIS Professional | IT practitioners |
| AEGIS Enterprise | Enterprise governance and operating controls |
| AEGIS Edge | Local workstation processing |
| AEGIS AirGap | Fully disconnected environments; requires local inference rather than external Claude |
| AEGIS SDK | External application integration |
| AEGIS Research | Experiments, benchmarks and scientific evaluation |

These are product hypotheses, not shipped editions or changes to the repository's
existing license. A research title is **AEGIS: A Context-Preserving Semantic Data
Loss Prevention Architecture for Secure Enterprise AI Integration**. Its proposed
differentiator, ATLAS + PRISM + CLOAK, needs controlled experiments measuring both
disclosure reduction and retained utility.

## Evidence and next delivery boundary

See [local guardrails](0322-local-guardrails.md), [tools](0323-agent-tools.md) and
[runnable GREEN/RED tests](0324-agent-green-red.md) for actual checks and failures.
The chat's four visible stages group existing local checks; they are not evidence
that the eleven target components independently ran. Full repeated contest
acceptance, the juror scenario, independent SEAL and general VAULT remain open.

A plausible first pilot is an internal operations/document assistant, owned by
an operations lead and evaluated with the security team. The budget owner is a
customer-validation hypothesis, not a signed payer. Begin with synthetic
documents, one approved provider, an explicit action list and measured paired
normal/forbidden journeys before proposing use with enterprise secrets.

[Back to architecture](0200-architecture.md)
