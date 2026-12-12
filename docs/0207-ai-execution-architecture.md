---
brief: Server-side Claude streaming, local Python privacy/injection gates and future agent/queue boundaries.
tags: [architecture, ai, claude, python, queue, privacy]
---

# Hybrid AI execution: Web, local CPU models and Claude

## Status and decision

The implemented chat uses Anthropic Claude through `server/claude-chat.ts`.
The OpenAI adapter has been removed; there is no fallback to another provider.
Both response modes use the configured `claude-sonnet-4-6` model in DEV. Instant
sends `thinking.type=disabled`; Thinking sends `thinking.type=adaptive` with
`output_config.effort=medium`. Both were verified with short real API responses.
This selection keeps the existing two-mode UI and does not claim to use the newest
or cheapest available model.

The local Python security service checks the whole outbound context before Claude
and checks the buffered response before display/storage. It runs CPU GLiNER,
Presidio, NVIDIA JailbreakDetect, its matching embedding and NeMo orchestration.
See [local guardrails](0322-local-guardrails.md) for its pinned runtime, resource
limits, document extraction, offline verification and remaining detection risks.
The queue worker is a separate process and does not proxy interactive LLM calls.

[Database/S3 tools](0323-agent-tools.md), private records and session-bound human
approvals are implemented. The chat uses a bounded tool loop with final output
inspection. Report sharing and four-user contest GREEN/RED acceptance remain
[planned](0208-agent-safety-plan.md).

## Provider configuration

DEV owns `apps/web/.env`; QA examples and Compose map the same server-only names:

```dotenv
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL_INSTANT=claude-sonnet-4-6
ANTHROPIC_MODEL_THINKING=claude-sonnet-4-6
```

The API key is private and ignored by Git. It must not be a public/browser variable,
log field, job payload or Python model-container environment value. Configure
`GUARDRAILS_URL` and `GUARDRAILS_API_TOKEN` through the local guard setup recipe.
The admin System prompt page reports whether all three Anthropic variables exist;
this configuration check alone does not establish authentication or quota.
Restart Web if a running environment did not reload. QA's container-to-guard
connectivity still needs a separate deployment configuration and acceptance.

`GET https://api.anthropic.com/v1/models` verified the configured key and listed
Sonnet 4.6. Requests use the fixed HTTPS Messages endpoint, `x-api-key` and the
`anthropic-version: 2023-06-01` compatibility contract. Redirects are rejected.
There are no automatic generation retries or provider fallback, avoiding duplicate
charges from an uncertain partial stream. API errors expose only typed application
statuses; response bodies and credentials are not logged.

## Execution paths

| Use case | Path |
| --- | --- |
| Interactive chat | Browser → authorized Web route → local guard → Claude → local output guard → Web storage/UI |
| File context | Web → bounded offline PDF/DOCX/UTF-8 extraction → local privacy/injection checks → Claude text context |
| Long or scheduled work | Future Web → queue → Node consumer → authorized local/provider steps → persisted result |

Only locally checked strings are passed to the Claude adapter. It rejects binary
attachments instead of uploading files to Anthropic. The browser does not choose
an arbitrary provider URL or model. The same owner-scoped conversation and
attachment download policy remains in place. Local original messages/attachments
remain in PostgreSQL; outbound masking does not erase the stored source data.

## Chat stream and response details

`POST /api/v1/chat` accepts a same-origin multipart request from a signed-in user.
Fields are `requestUuid` (UUID v4), `mode` (`instant` or `thinking`), `content`,
optional conversation `uuid` and repeated `attachments`. Server-side ownership
checks gate existing conversations. Readable, allowed files are checked before
persisting a new turn; the complete selected context is checked before generation.

The browser receives NDJSON `saved`, heartbeat `ping`, locally checked `text`, and
terminal `done` or `error` events. Provider text is buffered until its local output
check passes. Claude thinking/signature deltas are ignored and are not displayed,
logged or persisted. There is no Claude reasoning summary in this adapter. The
existing summary field remains compatible with older stored generation metadata.

The text-only adapter requires a successful terminal SSE message. The chat route
now uses bounded non-streaming provider calls between tool rounds while retaining
browser NDJSON heartbeats and final checked output; see [agent tools](0323-agent-tools.md).
Disconnection, a token limit or provider failure cannot become a completed saved
reply. Tool-use responses continue only through the authenticated executor.
Cancellation propagates to the HTTP request; all rounds share a 90-second cap
inside the route's overall deadline.

Completed replies save `provider=anthropic`, requested/returned model, prompt
version, response ID, output limit and timings in `chat_message.generation` JSON.
Older records without a provider field still parse. Input totals include uncached,
cache-read and cache-created input tokens; output totals come from final cumulative
usage. Unsupported reasoning-token and service-tier fields remain unavailable.
The timer begins at the provider request, so UI wait also includes local checks.
No database migration is needed for this optional metadata field.

Administrators keep the versioned shared system prompt under `/chat/settings`.
Preview, creating revisions and activating an earlier version preserve existing
behavior. The configured prompt remains separate from user/document content and
receives local privacy masking before transmission.

## Verification and remaining work

Fourteen focused Web tests passed: request/auth/model selection, Unicode SSE,
usage, terminal stop handling, safe errors, no raw binary path and local guards.
Web TypeScript and changed-surface ESLint passed. Real synthetic Instant and
Thinking requests each returned a checked reply and provider usage. No private
business document was used for these API probes. Browser/account-switch and
business-tool acceptance remain separate work; see the [four-user plan](0321-agent-safety-e2e.md).

## References

- [Claude Messages API](https://platform.claude.com/docs/en/api/messages)
- [Claude streaming event contract](https://platform.claude.com/docs/en/build-with-claude/streaming)
- [Local security runtime](0322-local-guardrails.md)
- [Python queue worker](0314-python-worker.md)
- [Queue retry ownership](0311-postgresql-queue.md)

[Back to architecture](0200-architecture.md)
