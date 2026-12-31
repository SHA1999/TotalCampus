# CampusWeave deployment and Master Admin plan

> **What is built now (31 December 2026):** the agent, signed releases, updates in groups, approval and rollback are part of the [owner portal](fleet.md). [Decision 1](decisions/0001-school-deployments.md) records where that differs from this plan and why. Of the steps below, off-site copies, a tested restore, required two-step sign-in, creating servers automatically, alerts and moving an existing school are still open. The rest of this page describes the plan and the local lab as they were.

**Baseline** — TotalCampus at `522da36`. The runnable school demo shares PostgreSQL and uses Keycloak, Next.js, Nest, a worker and object storage. The existing [owner portal](platform.md) manages accounts, team access, plans and invoices. A branch count in the fleet demo is inventory metadata. It grants no access and creates no tenant, database, fee or invoice.

## Decision and ownership

Run one company management service and a separate application stack per customer. Begin with Maple Grove and Cedar on two isolated test hosts. Three branches of the same school normally share a stack. A school with 100 branches still has one release target, potentially backed by several hosts. Keep school sign-in, file access, current configuration and background processing independent of the availability of company management.

| Workstream | Deliverables | Acceptance gate |
|---|---|---|
| Agent 1 · engine | School-scoped CLI, health probes, traffic routing, durable release state, rollback and container support | Issue requests during a switch, reject an unhealthy candidate, recover after restart and prove another school is unaffected |
| Agent 2 · Master Admin | Inventory, school registration, status, release selection, confirmation, rollback and operation history | Operator can perform the full journey by keyboard on a narrow screen and see failed requests |
| Integration | API contract, validation, concurrency, local persistence, tests and production gates | Exercise both fictional schools through the API and actual portal. Never route the demo to real servers |

## Current local integration

Run the [fleet lab](../infra/fleet/README.md). The operations page is standalone and the Python API is for one trusted local operator. It runs fixture HTTP services or an optional Docker Compose sample. The wave CLI uses the same API, runs sequentially and stops on failure. The release labels represent test responses. Its SQLite inventory has no connection to school records. The console never accepts a shell command, image URL or remote host. School registrations use fictional .test domains. Do not publish this service.

| Route | Input or output |
|---|---|
| GET /api/state | Schools with active color, current and previous version and health, available releases, 100 most recent actions and a CSRF token |
| POST /api/schools | Unique lowercase slug, display name, .test domain and integer branch count |
| POST /api/schools/{id}/deploy | Allowlisted version and expected current version, null on first deploy |
| POST /api/schools/{id}/rollback | Expected current version. Server resolves previous release |

Mutations require a matching X-CSRF-Token and JSON. Refresh stale state on conflict. The API serializes writes and the engine locks each school. Avoid simultaneous direct CLI and console writes. A timeout is an uncertain outcome. Inspect the live route and release state before repeating an operation. A process crash may leave a Running event. The production reconciler below addresses that gap.

## Implementation sequence after the local lab

### 1. Establish identities and build the release once

- Extend the existing company portal with an Operations area. Reuse its school account IDs, invitations, owner session and billing data. Separate customer administration from company operations. Define viewer, deployer and approver permissions in packages/contracts and Keycloak. Require MFA and recent authentication for deployments. Require a second approver for fleet changes and restores.
- Add scoped API contracts, domain checks and versioned PostgreSQL migrations. Store environments, hosts, enrolled agent keys, signed releases, deployment attempts, observed health and append-only audit entries. Use restricted grants and forced row security. Resolve the permitted school from the session and authorized resource. Reject school identity overrides in mutation bodies.
- Build Next apps, API and worker in CI with pinned Node and pnpm. Run repository verification, Keycloak and browser journeys. Publish immutable image digests, migration checksum, minimum schema and rollback compatibility in a signed release manifest. Promote the same manifest through staging and production.
- **Gate** — A school admin cannot read the inventory or enqueue jobs. A viewer cannot deploy. Replayed requests return the original operation. Reject changed payloads with reused keys and untrusted releases.

### 2. Provision a school and prepare recovery

- Start with one supported Ubuntu LTS VM per fictional school. Use Terraform for optional cloud creation and Ansible for idempotent setup on an existing VM. Check DNS ownership, NTP, available memory for both slots, disk, registry and backup access. Permit HTTPS and restrict administration to the private management network.
- Configure a stable edge proxy with automatic TLS, private PostgreSQL and Redis, object storage and school-specific secrets. Separate persistent volumes from release slots. Seed only the intended tenant. For existing shared data, export a consistent school snapshot, verify related rows and file checksums, rehearse import and reconcile financial totals before cutover.
- Use a short-lived enrollment credential to bind one agent to one school and host. Poll outbound with mutual TLS. Rotate keys and support revocation. Accept only signed operations with a target, expiry, nonce and manifest digest. Keep Docker privileges off the web service.
- Encrypt offsite PostgreSQL backups and continuous WAL archives. Version and back up files and configuration separately. Agree recovery objectives with each customer, measure a restore into an isolated host and record the result before enabling cutover.
- **Gate** — Rerunning setup is safe. A revoked host cannot claim a job. Disconnect the controller and prove attendance, file download and sign-in continue locally.

### 3. Release safely on a single VM

1. Persist a job and outbox record together. Lease the target, record the observed generation and stop if another operation owns it. Check capacity, recovery point, compatibility and maintenance window.
2. Apply additive migrations once with a migration lock and bounded lock wait. Dual-write or synchronize, backfill in resumable batches and reconcile before switching reads. Remove old fields in a later release after rollback expires.
3. Start the inactive web and API group on private ports. Check build identity, dependencies, static assets and synthetic read-only journeys. Preserve old asset URLs and shared sessions. Leave the old route intact on failure.
4. Validate proxy configuration and reload gracefully. Drain open requests and reconnect sockets. Use one scheduler lease. Drain old workers before incompatible changes and deduplicate payments, messages and jobs with persistent keys.
5. Verify the public route and monitor sign-in, attendance, payment errors, queue lag and latency. Retain the old slot through the observation window. Revert traffic only if schema and events remain compatible. Otherwise pause and escalate for a forward fix. Never automatically restore a live database on application rollback.
6. Reconcile the actual route after an interrupted switch, report terminal status, release the lease and retain audit evidence. Record actor, reason, versions, timestamps and redacted steps.

**Gate** — Run continuous traffic through release, failed readiness, post-switch failure, restart and rollback. Record lost requests and duplicates. A single VM still has downtime during host failure or maintenance.

### 4. Expand to 100 schools

- Add a durable queue, bounded concurrency, live job progress and per-school maintenance windows. Freeze membership at approval, exclude exam and fee deadlines, and expose pause, resume and retry-failed-only controls. Recover expired leases by checking observed state before retrying.
- For 100 eligible schools, start with 2, then 8, 20 and 70. Begin with a proposed 15-minute observation period per wave. Pause on any failed critical journey, unexpected target or missing heartbeat. Calibrate latency and error thresholds from staging measurements. Require review before resuming.
- Track deployed digest, configuration drift, agent freshness, error rate, resource pressure, disk growth, certificate expiry and latest verified backup. Alert the on-call operator and link each alert to the affected school and recovery instructions. Exclude personal records from telemetry.
- **Gate** — Simulate 100 targets including offline hosts and duplicate completions. Demonstrate that a failed pilot blocks later waves and a resumed job skips completed schools.

### 5. Scale one school to 100 branches

Enforce branch membership in the API and database for reads, exports and mutations. Test principals with overlapping local IDs and an authorized cross-branch owner. Model attendance bursts, report generation, file traffic and fee deadlines separately. Measure concurrent requests, p95 latency, queue delay, connection pool use and database locks. Size from those measurements. Add stateless app replicas behind a redundant balancer and a managed HA database across failure domains when required. Use shared session storage and external object storage. Route consistency-sensitive finance reads to the primary.

**Production handoff** — Record agreed availability and recovery targets, benchmark evidence, backup restoration time, access review, rollback rehearsal and responsible operator. Obtain customer-specific approval before connecting a real server or importing records.
