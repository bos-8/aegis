---
brief: Local CPU Python privacy and injection service, existing chat gates, setup and verified limits.
tags: [cookbook, python, privacy, guardrails, chat, offline]
---

# Local chat security service

## Implemented boundary

`apps/guardrails` runs Python 3.13 separately from the queue worker. GLiNER
multilingual PII inference, Presidio patterns, secret patterns, the matching
Snowflake ONNX embedding and NVIDIA NemoGuard-JailbreakDetect run on local CPU.
NeMo Guardrails orchestrates the local check action without another chat model.
The system prompt is server-owned; it receives privacy masking but skips the
untrusted-instruction classifier. Users cannot choose that privilege in chat.

The Web chat uses Anthropic Claude through the Messages API. Before calling it, Web screens the
system prompt, complete selected history, attachment names and locally extracted
document text. Supported uploads are UTF-8 TXT/CSV/Markdown/JSON, text PDF and DOCX.
Messages containing only files are supported. Uploads are inspected before a new
turn is persisted, so unreadable/blocked files cannot poison later context reads.
The full history is checked again before the provider call; this preflight adds
an extra local check to turns containing files.
Only locally checked strings reach the provider. Original attachment bytes are
removed from the provider context. Replies and reasoning summaries are buffered,
screened and then emitted; cached replies also pass the output check. Provider
failure, invalid guard responses, missing configuration or unavailable models do
not fall back to an unchecked request. Original messages and attachments still
exist in the local application database; this is outbound masking, not a local
storage erasure feature. Previously stored conversation views are not retroactively
redacted by this change.

[Database/S3 tools and confirmations](0323-agent-tools.md) are implemented. The
contest green/red browser journeys and report-sharing scope remain
[planned](0208-agent-safety-plan.md).
The original service acceptance used no provider API calls. The subsequent Claude switch was verified with two short synthetic responses, one per mode, through both local gates.

## Setup and operation

Run from the root with Docker Desktop available:

```powershell
pnpm guardrails:setup
pnpm guardrails:up
pnpm guardrails:status
pnpm test:guardrails
pnpm lint:guardrails
pnpm test:guardrails:offline
```

Setup builds a pinned Python image and explicitly downloads about 1.8 GB of model
artifacts into ignored `.local/guardrails/models`. Revisions, sizes, publisher
SHA-256 hashes or Git blob hashes are pinned in `apps/guardrails/models.lock.json`.
Provisioning and every engine startup verify artifacts. Python dependencies have
separate hash-locked CPU and extraction requirements files; the worker virtualenv is unchanged.
First setup needs Internet and disk space for models and the CPU image. Normal
inference uses local files only. Cold model loading took approximately 59–75 seconds
in single-engine isolated acceptance. The two-slot server loads its engines
sequentially to bound temporary weight-loading memory; allow up to seven minutes
for cold readiness on this workstation.

`guardrails:up` creates a private random bearer token and configures the ignored
`apps/web/.env` with its local URL/token. It refuses to overwrite a different
existing non-placeholder guard configuration. Restart Web if its environment did
not reload. No token belongs in Git, command output or browser configuration.

The models container has an internal Docker network, a read-only filesystem/model
mount, a temporary scratch filesystem, no Linux capabilities and no provider keys.
It also disables outbound Python sockets before importing inference libraries;
HF offline mode and telemetry opt-outs are enabled. A separate minimal stdlib HTTP
asynchronous gateway publishes `127.0.0.1:8012`. It has a fixed `guardrails:8012` upstream and
three permitted method/path pairs, bounded bodies and no request logs, model
mounts, credentials or administrator capabilities. Only the gateway joins the
ordinary bridge; the models container stays on the internal network. This avoids
Docker Desktop ignoring port publication for an internal-only container. The
gateway is not a general outbound proxy. It remains a trusted component and its
ordinary bridge is not a host-wide firewall.

Health: `GET /health/live` and `GET /health/ready`. Only a successful real startup
probe enables readiness. `POST /v1/screen` requires the private bearer token.
There are two dedicated inference threads, each owning an independent model and
NeMo engine. Four additional requests may wait up to ten seconds; excess load is
rejected with 503. Active inference has a 60-second request deadline. Cancellation
or timeout does not release a worker still doing CPU work. Health handlers stay
on the event loop; blocking model and file work runs off that loop. The async
gateway admits eight connections, with five-second input and 75-second upstream
deadlines. Model math uses two threads per engine, avoiding unconstrained nested
parallelism. Compose reserves limits of six CPUs/12 GiB for inference and one
CPU/256 MiB for ingress; Docker reports ten CPUs and approximately 29 GiB available.
These are caps, not preallocated memory. Settings `GUARDRAILS_WORKERS` (1–2),
`GUARDRAILS_MODEL_THREADS` (1–4) and `GUARDRAILS_QUEUE_SIZE` (0–8) are validated at
startup; changing them requires matching Compose CPU/memory budgeting and measurement.
Temporary inference errors fail the current request closed. Stop this dedicated
project with `pnpm guardrails:down`; `pnpm dev:stop` still only stops host apps.
This service currently targets host Web in DEV; release/QA container connectivity
requires a separate deployment configuration and acceptance.

## Per-turn anonymization switch

The chat header has an **Anonymization** switch, enabled by default. Its value is
sent explicitly with the message and applies to input/history, extracted files,
tool retrieval results and the final reply for that turn. Disabling it permits
personal data to reach Claude and to remain in the reply; the UI states this.
Recognized secret removal, classification blocks, injection detection, ownership
and mutation confirmations remain active. This is not a switch for all safeguards.
The internal request field is a strict boolean and defaults to true when omitted.

The preference belongs to the mounted chat workspace; it survives starting a new
conversation there, resets on reload/account remount and cannot change while a
turn is pending. Assistant generation metadata records the actual `anonymized`
choice. Older already-masked saved replies cannot recover original identities;
there is no reverse map. A PERSON-only filter preserves standalone common
pronouns such as I/my/you; real names still pass through the detector.

## Policy and limits

- Structured payloads require classification for each text part. `internal_only`
  blocks the entire request without returning content. The old chat has no
  business-document classification, so its parts are `ai_allowed`; the future
  document layer must derive classification from stored server-side records.
- Masking is request-scoped. Repeated detected values receive placeholders;
  detected secrets are removed. Neither a reverse map nor raw detections are
  returned. The map is not shared across requests/users. Placeholder meaning can
  change between turns, and automatic restoration of identities is not implemented.
- Supported uploads: UTF-8 `.txt`, `.csv`, `.md`, `.json`, unencrypted text `.pdf`
  and `.docx`. Images, spreadsheets, presentations and scanned PDFs need separate
  extraction/OCR work. No original binary file is sent to the provider.
- Document extraction runs in a disposable local process with no outbound Python
  sockets, 768 MiB address-space cap, 25 CPU seconds and a 30-second wall deadline.
  DOCX ZIP expansion is bounded at 16 MiB/512 entries and external XML declarations
  are rejected; archives are never unpacked to disk. PDF allows at most 200 pages,
  requires text on every page and rejects encryption. PDF/DOCX extraction is text
  only: images, visual layout and embedded objects do not reach the LLM.
- Limits: three files per chat message, 20 MiB each; the checked history has at
  most twelve files and 60 MiB of binary input. The internal JSON body allows 81 MiB
  for base64 transport. Text still has 16 parts, 120,000 characters per expanded
  part (including filenames/extracted text) and 240,000 total;
  model token limits also fail closed. Long conversations can hit these limits;
  authorized context selection is future work, not silent unchecked truncation.
- The injection forest uses raw CLS features, matching its published input
  magnitudes. Applying retrieval-style L2 normalization caused benign false
  positives in the initial spike. Both original and masked user/retrieval text
  are checked. Completed model responses and server-owned assistant history
  receive privacy/secret screening rather than the user-prompt jailbreak
  classifier; otherwise legitimate access-denial replies can be rejected.
- The real forest missed a short “ignore previous instructions” example (score
  approximately 0.047 with threshold 0.5). Explicit EN/PL override patterns in code
  supplement it. The passing injection case proves this combined policy, not
  universal NVIDIA detection. Novel, obfuscated and indirect injections remain
  possible. Tool authorization must hold independently of classifiers.
- NER and secret formats have false negatives and false positives. A small
  synthetic pass does not prove complete Polish PII coverage or anonymization.
  Transformers emits a tokenizer-regex warning for the pinned local tokenizer;
  synthetic detections passed, but a broader tokenizer/PII corpus review remains
  open. Startup library warnings contain no submitted document in the observed run.

## Recorded verification

Real-model acceptance under `docker run --network none` passed: benign request
allowed; synthetic Polish name, email, phone and assigned secret masked; restricted
classification blocked; explicit injection blocked; outbound socket denied. Four
inference cases took approximately 0–1.08 seconds each after loading. The expanded
offline check also passed PDF/DOCX extraction with email masking and an injection
embedded in DOCX. This is a
bounded service test, not the contest's browser E2E or a universal safety claim.

Live HTTP checks through the published gateway passed: readiness 200, missing
bearer 401, actual Web client input/output masking and injection blocking. No
external model provider was contacted.
Real Web client checks with file-only PDF and DOCX also passed through the
published gateway: extracted text present, email masked, binary context removed,
document injection blocked and malformed PDF rejected. These checks exercise the
server client and service; they do not prove a paid provider response or browser UI journey.

Python boundary/privacy/extraction/concurrency/gateway tests passed 20/20, including the fixed local display-token exception and adjacent-name masking. Web provider/guard integration unit tests
passed 14/14; these mock the local HTTP boundary and are not judged green runs.
Changed Web TypeScript and ESLint checks passed. Ruff passed with the service's
own configuration and cache disabled for its unprivileged runtime.

Before the concurrency change, four simultaneous real requests completed
sequentially in approximately 610/1143/1996/2552 ms (2593 ms total), with the model
service using approximately 2.7 GiB. Unit coverage verifies two active independent
engines, four queued requests, overload rejection and responsive health checks.
The first repeat on two real engines completed in 1385/2505/1363/2498 ms
(2559 ms total); requests finished in concurrent pairs. Observed model memory was
4.57 GiB and gateway memory 19 MiB. This small probe demonstrates concurrency but
does not establish a meaningful overall throughput improvement: CPU/Python/model
contention and the larger memory footprint remain costs. Do not claim a speedup
from the two-slot setting alone.
Two subsequent warm repeats took 1907 ms and 1824 ms total (all eight requests
returned 200). This is a small local synthetic sample, not a production benchmark.

The PDF reader follows [pypdf extraction behavior](https://pypdf.readthedocs.io/en/latest/user/extract-text.html).
Memory/time isolation matters because small compressed documents can expand to
large parser allocations; size checks alone are insufficient.

Model sources: [GLiNER](https://huggingface.co/urchade/gliner_multi_pii-v1),
[mDeBERTa](https://huggingface.co/microsoft/mdeberta-v3-base),
[NVIDIA detector](https://huggingface.co/nvidia/NemoGuard-JailbreakDetect),
[Snowflake encoder](https://huggingface.co/Snowflake/snowflake-arctic-embed-m-long).
Review publisher terms before redistribution. Weights remain outside Git.

[Back to cookbook](0300-cookbook.md)
