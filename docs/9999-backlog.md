---
brief: Completed E2E, DEV and table-control work, with deferred business lifecycle decisions.
tags: [backlog, e2e, development, ui, reliability, retention]
---

# Backlog

## Completed

- [x] Install Docker-based Playwright/Chromium E2E for the existing DEV environment.
  Keep Web and workers on the host, use the local trusted CA, and provision disposable
  ADMIN/USER accounts with cleanup of their sessions, products and file objects.
  See [E2E startup and operation](0319-e2e.md).
- [x] Add runnable smoke and functional browser coverage: PL/EN homepages, mobile
  layout, anonymous access rejection, administrator navigation, ordinary-user access
  boundaries, logout, file upload/download/deletion and product create/search/edit/
  deletion workflows. Provide
  full, smoke and table suites plus test discovery, type checking and HTML reports.
- [x] Make `pnpm dev` prepare/build local shared packages and start host services
  with watching, without rebuilding or deploying application images to containers.
  Keep Docker rebuilds explicit. See [DEV startup](0315-dev-startup.md) and
  [workspace commands](0205-workspace-commands.md).
- [x] Reload the queue worker only after an actual code-content change. Ignore
  identical compiler output, batch changes, and drain the owned worker before
  replacement to prevent reload loops and overlapping consumers.
- [x] Handle Python worker Ctrl+C as graceful shutdown: finish draining and print
  `[pyworker] Goodbye.` without the expected interrupt becoming a main traceback;
  preserve propagation of real failures. See [Python worker](0314-python-worker.md).
- [x] Port the combined refresh control: click to refresh, hold for 1.5 seconds to
  toggle automatic refresh, with hold progress, active/fetch animations and the
  Shift+Enter alternative. Use it across all six admin tables, the dashboard and
  service monitoring; remove separate auto-refresh buttons. Preserve queue's
  5-second cadence and the dashboard's initially enabled automatic refresh.
- [x] Port column settings to users, files, products, tags, queue and settings:
  independent visibility per screen profile, Apply/Cancel/Reset, automatic layout,
  reorder arrows, pointer-following drag preview and drag-to-hide. Keep selection
  first and Actions last, outside the settings list, with at least one data column.
  See [shared table controls](0306-ui-components.md#shared-table-refresh-and-column-settings).
- [x] Correct E2E column selectors to the actual `Always show` label and wait for
  one enabled, resolved toolbar during Next.js streaming hydration. Isolate browser
  traces/screenshots per run so concurrent runs cannot delete each other's artifacts.
- [x] Correct Nginx upstream keep-alive: clear `Connection` for ordinary requests
  instead of forcing `close`, and retain WebSocket upgrades for HMR. Validate and
  reload the local proxy. The diagnosed 504 occurred while connecting to the host
  Web listener, before the JavaScript chunk could load; timeouts were not increased.
- [x] Replace the auth limiter's accumulating idle-based counter with atomic,
  bounded, process-local rolling windows. Continuous session polling no longer
  exhausts a lifetime counter; retain existing request/sign-in limits and
  authorization checks. Cover polling, concurrent bursts, individual expiry and
  storage capacity with regression tests.
- [x] Document E2E prerequisites, startup commands, reports, cleanup, troubleshooting
  and verification outcomes, along with DEV watching, graceful shutdown and table
  interactions. See [E2E instructions](0319-e2e.md).

### Recorded verification

The final implementation run in this session completed `pnpm test:e2e` with
**15/15 passing in 3.1 minutes** and successful fixture cleanup. Focused auth,
rate-limit and request-boundary tests passed **20/20**. Web/E2E TypeScript,
changed-surface ESLint and documentation checks passed. These completion records
cover the implemented scope; they do not establish repository-wide release
acceptance or guarantee the absence of future Docker Desktop/host networking
failures. Detailed evidence and earlier failures remain in
[E2E validation notes](0319-e2e.md#recorded-verification).

## Remaining

- [ ] Implement the business trash lifecycle. `pending_deletion` places the product/file
  in trash; a background process permanently deletes it after 30 days. Persist the
  trash entry timestamp, allow restore before expiry, and recheck the expected version
  before processing. File deletion must respect product references and remove every
  object revision only after eligibility is confirmed. Make retries idempotent, audit
  the operation, and test the retention boundary, restore/delete races and S3 failures.
  This is a requested future task; pending states currently do not start this work.
- [ ] Define the automatic archiving policy separately before enabling a processor
  for `pending_archiving` (retention, restore and effect on stored objects).
