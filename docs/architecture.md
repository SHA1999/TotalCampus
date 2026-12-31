# CampusWeave school platform architecture

## Current implementation

Each product has its own Next.js project under `apps/`. The `apps/web` shell owns only the launcher. Next.js multi-zone rewrites in `packages/workspace/zones.mjs` forward each product’s paths and prefixed assets to its server. Each product owns its pages and styles. Each product also runs independently against the shared API. The [route map](code-structure.md#navigation-and-state) and [role matrix](app-access.md) describe the running application. The shell uses the server-issued permission set for launcher cards, shortcuts and route guards. A NestJS API delegates to domain operations within school-scoped PostgreSQL transactions. The worker processes committed events. HRMS runs staff records, leave, attendance and payroll. ERP runs the school day and finance. LMS reads its classes from the ERP timetable and adds [lessons, lectures and classwork](learning.md). The staff editor is shared between Team access and CRM settings.

[Keycloak](keycloak.md) is the identity boundary: the API is its only client, and the shell and every app ask the API before serving a page. `pnpm dev:local` keeps local passwords and an open loopback demo selector for offline work. The default deployment exposes six loopback web origins, with the shell providing unified access at port 3000. All use one database schema. OIDC federation, subscription gating and independent deployments remain design options.

> **Target design.** For the working demo, see [the setup guide](../README.md) and [workflow coverage](first-workflows.md). The SQL fixture in section 8 is independent of the application migrations.

**Decision for a shared PostgreSQL backend** • India • independent schools with 500+ students each

Use Next.js for the portals and one TypeScript application for the school workflows. Run that application as an HTTP API and a background worker. Keep one logical PostgreSQL database, one set of shared tables and one authority for each record. A school uses the same student ID in admissions, accounts, attendance and learning.

This design assumes you want to own the backend and can implement a focused set of school workflows. If a contract requires ERPNext itself, use the Frappe option below. A fee module alone does not deliver an ERP accounting system.

### Showing that work is in progress

A screen answers every press at once, also on a slow connection.

- **The button.** Run an action through `useWork` (`packages/workspace/src/lib/useWork.ts`), or `ActionDialog` in a dialog. The button is disabled and shows `<Working>Approving…</Working>` from `packages/ui`. A second press does nothing. Start it after a confirmation, not before.
- **Work the worker does.** Some actions are only the start, such as an approved admission, a queued message or a payment that the bank confirms. Show `<Working live>` with what is happening and pass `useFollow` (`packages/workspace/src/lib/useFollow.ts`) a condition that is true until it is done. It asks after 0.3 seconds and then less and less often. Do not write a fixed timer.
- **Loading again.** Load what a screen needs side by side with `Promise.all`. `refresh()` loads the workspace and the lists of the page together, and `useQuery` does not ask twice for the same refresh.
- **Everything else.** The shell shows a thin bar while something is saved and while the records are read again right after it. Pass `quiet` to `request` when nobody waits for the answer.

### Long lists

`GET /workspace` carries what every screen needs: the school, the caller's permissions, sections, CRM settings, the team and two counts for the sidebar. It never carries leads, students or conversations. Those come one page at a time from their own routes, and the server filters, sorts and counts them.

| Route | Returns |
| --- | --- |
| GET /leads, /leads/summary, /leads/options and POST /leads/twin | A page of leads or the board, totals by stage, the first matches for a form, and a check for a child who is already a lead |
| GET /crm/records?view= | One CRM screen (inbox, people, organisations, duplicates, deals, tasks, calls) with only the records linked to its rows |
| GET /crm/mail | Email from people who are not leads yet, and when each mailbox was last read |
| GET /crm/unread | How many emails nobody has opened, and how many new senders wait |
| GET /students, /students/summary and /erp/sections/{id}/rolls | A page of current students, totals, and roll numbers in use |
| GET /erp/certificates, /erp/services/{kind} and /erp/leave | A page of students or certificates, places and leave requests |
| GET /erp/messages/students, /erp/services/{kind}/students, /erp/leave/students and /erp/portal-logins | The first 20 matches for a form |
| GET /library | A page of library items, and the subjects they use |
| POST /photos/find | Photo links for the people on screen |

Rules for a new list:

1. Put its query in `packages/contracts/src/lists.ts` with a default and a largest page size.
2. Order by a column with an index and end the order with the ID, so rows neither repeat nor go missing between pages.
3. Pick the rows of the page first and join the rest to those rows only.
4. `campus.enquiries` has no row policy for the CRM User role. Join `campus.contacts` or use `own` from `leadLists.ts` in every query on leads, including counts.
5. In the browser use `useQuery` and `useSettled` from `packages/workspace/src/lib/useQuery.ts`, and `SearchSelect` to choose one record in a form. Set `aria-busy` on the section while its rows are on the way.

`tests/list-checks.mjs` covers paging, totals and access for both schools.

## 1. Decide what must be shared

| Decision | Single PostgreSQL product | Keep the Frappe applications |
|---|---|---|
| User experience | Next.js portals for all roles | Next.js for selected workflows. Existing CRM, learning and office screens can remain. |
| Business logic | Your TypeScript modules implement the rules | Frappe CRM, Education, ERPNext and Learning implement most rules. A custom Frappe app connects them. |
| Data layout | One logical database shared across all schools. Every school record carries a school ID. | One site and database per independent school is the recommended isolation boundary. Compatible sites can share infrastructure. |
| Cost driver | Developing, testing and maintaining each required workflow | Configuring apps, building integrations, managing sites and upgrades |
| Best fit | Long-term product ownership with a narrow initial scope | Fast rollout or an explicit requirement for ERPNext financial functionality |

**One server, one database and one application are different choices.** A single MariaDB server can serve multiple Frappe site databases. Frappe's site creation command also accepts PostgreSQL. Neither fact establishes that all applications work together with one shared set of school tables. A single Frappe site with multiple companies would still need permission and data separation work across school records, CRM, LMS, files and reports. Do not use company filters as the only boundary for unrelated schools.

Frappe v16 exposes PostgreSQL at framework level. The CRM code reviewed uses a MariaDB-style `TIMESTAMPDIFF` in dashboard metrics. ERPNext, Education, CRM and Learning have MariaDB test workflows. These are reasons to verify the full combination before committing to it. They do not prove that every PostgreSQL deployment will fail. No combined Frappe deployment was tested here.

## 2. Runtime and deployment boundaries

```mermaid
flowchart TB
  Users["School staff, students and guardians"] --> Edge["Verified school host, TLS, rate limits"]
  Edge --> Web["Next.js portals"]
  Web -->|Session and requested school| API["TypeScript API with school and resource permissions"]
  Public["Enquiry forms"] -->|Limited public endpoint| API
  Pay["School's Razorpay account"] -->|Signed webhook| API
  API -->|One checked-out connection per transaction| PG[("One PostgreSQL database with row-level security")]
  API -->|Authorise and sign access| Files["Private object storage"]
  Worker["Worker using the same domain modules"] <-->|Outbox and job state| PG
  Worker --> Msg["Email, WhatsApp and optional connectors"]
  Worker --> Files
  Worker -->|Reconcile| Pay
```

| Component | Responsibility | Boundary |
|---|---|---|
| Next.js App Router | Forms, dashboards, accessibility, SSR and the session cookie | Calls the API. Never ships DB credentials to clients. All personalised routes are private and uncached by default. |
| TypeScript API | Use one NestJS app with Fastify, or an equivalent modular HTTP service. Validate input, authorise every operation and own each transaction. | The only public business API. Next.js server actions call it rather than duplicating its rules. |
| PostgreSQL | Identity links, school records, constraints, transactions, jobs, audit log and reporting views | One write primary. A standby for recovery is optional and does not introduce another source of business truth. |
| Worker | Generate PDFs, send messages, retry integrations, process imports and reconcile payments | Separately deployable process from the same codebase. Every job carries a school ID and an explicit service permission. |
| Object storage | Private student documents, course files, receipt PDFs and export files | Store keys, ownership, checksums and access policy references in PostgreSQL. The [storage package](object-storage.md) does this on Cloudflare R2, another S3 store or a folder. Files are encrypted before they are stored, so today the API decrypts and sends them after its permission check. Signed URLs suit content that the store itself may serve. |
| Optional Redis | Rate limiting or short-lived cache when measurements justify it | No required second database. Start with PostgreSQL-backed jobs. Include school and permission scope in any personalised cache key. |

Use one repository and one migration history. A small team can evolve modules together and keep enrolment, fees and class access consistent without distributed transactions.

```text
apps/
  web/                    Launcher and same-origin request forwarding
  crm/                    CRM, admissions and staff editor
  erp/                    Student roster and fee collection
  lms/                    Course and lesson screens
  hrms/                   HR previews
  api/                    HTTP controllers, session and webhook adapters
  worker/                 Job runner, scheduled reconciliation and exports
packages/
  workspace/              Shared layout, session, navigation and record views
  domain/                 Modules and command handlers shared by API and worker
  contracts/              Input validation, event schemas and API response types
  database/               SQL migrations, transaction wrapper, repositories and RLS
  integrations/           Razorpay, email, messaging, optional ERP connector
  ui/                     Shared portal components
tests/
  isolation/              Two schools, repeated local IDs, siblings and revoked users
  journeys/               Admissions, fees, roster changes, marks and school exit
```

## 3. One database, explicit ownership

Use PostgreSQL schemas to group modules, with common tables for all schools. The names below are a proposed production model. The SQL exercise uses a smaller schema to demonstrate the critical rules.

| Schema | Important relations | Owning module and rules |
|---|---|---|
| platform | schools, school_domains, campuses, plans, subscriptions, vendor_invoices | Onboarding and subscription revenue. The vendor bills the school separately from tuition. Only verified domains route traffic. |
| identity | users, identities, memberships, role_assignments, staff_scopes | One account may have separate roles at different schools. Membership can be revoked independently. Use a verified issuer and subject as identity. |
| crm | enquiries, contacts, enquiry_contacts, activities, tasks, campaigns | One enquiry per child and intake case. Siblings may share a phone. Restrict notes and exports to authorised staff. |
| admissions | applications, application_documents, decisions, seat_reservations | One active application per relevant case and intake. Record the approving actor. Restrict document access. |
| school | students, guardians, student_guardians, academic_years, grades, sections, enrolments, teacher_assignments | Owns the student record and effective-dated class membership. Enrolments retain history across promotions. |
| academics | timetables, class_sessions, attendance, assessments, results, report_cards | One attendance entry per class session and student. Published grade versions require approval. |
| fees | fee_plans, invoices, invoice_lines, orders, payment_events, captures, allocations, refunds, receipts | Owns tuition due and payment allocations. Store integer paise and currency. Correct posted amounts with adjustments and reversals. |
| learning | courses, lessons, batches, section_batches, assignments, submissions, quizzes, attempts, progress | A section maps to one or more batches. Access follows enrolment dates. Official grades stay in academics. |
| operations | file_objects, audit_events, idempotency_keys, outbox, delivery_attempts | Track actor, tenant, action, resource, time and correlation ID. Minimise personal data in payloads and logs. |

Treat an independent school as one tenant, with `campus_id` underneath when appropriate. A chain may own many schools. Model approved group reporting grants explicitly. A shared parent company grants no automatic access to children's records across schools.

```mermaid
erDiagram
  SCHOOL ||--o{ MEMBERSHIP : authorises
  USER ||--o{ MEMBERSHIP : holds
  MEMBERSHIP ||--o{ ROLE_ASSIGNMENT : receives
  MEMBERSHIP ||--o{ GUARDIAN_LINK : holds
  GUARDIAN_LINK }o--|| STUDENT : protects
  SCHOOL ||--o{ ENQUIRY : receives
  ENQUIRY ||--o| APPLICATION : starts
  APPLICATION o|--o| STUDENT : admits
  STUDENT ||--o{ ENROLMENT : attends
  SECTION ||--o{ ENROLMENT : groups
  ENROLMENT ||--o{ ATTENDANCE : records
  SECTION ||--o{ SECTION_BATCH : maps
  BATCH ||--o{ SECTION_BATCH : serves
  STUDENT ||--o{ INVOICE : owes
  INVOICE ||--o{ ALLOCATION : receives
  CAPTURE ||--o{ ALLOCATION : funds
```

### Key constraints

- Every school-owned record has a non-null `school_id`. Use `PRIMARY KEY (school_id, id)` or an equivalent unique key. Child tables reference both columns, including school-scoped staff and guardians. RLS controls access, while composite keys protect references.
- Scope admission numbers by school. Scope invoice and receipt numbers by school, book and financial year. Use a locked counter where sequential numbering is required. Never derive the next number from a count.
- Use one effective current placement per school, student and academic year. Store historical placements with start and end dates and prevent overlapping effective ranges. Record transfers instead of rewriting attendance history.
- Model guardian access with a verified link, permissions and revocation date. A matching phone number is insufficient. Teacher scope includes assigned class, subject and effective dates.
- Use role-specific projections for sensitive fields. Row security alone does not hide medical notes, fee concessions or restricted contact fields on an otherwise visible record.
- Start with indexes on `(school_id, section_id, academic_year_id)`, `(school_id, student_id, due_date)` and `(school_id, owner_id, next_action_at)` on the corresponding tables. Validate against actual query plans.

## 4. One request end to end

Example request — a guardian visits `east.example.in` and opens a fee balance.

1. Verify the domain through the provisioned domain registry. The edge must discard untrusted forwarded host and tenant headers. Validate the signed session, expiry and audience. Use host-only secure cookies and CSRF protection on mutations.
2. Resolve the authenticated identity to an internal user. The server maps the verified host to a candidate school. A school selected in the UI must pass exactly the same membership check.
3. Check out one connection from the pool, start a transaction and set both values with transaction-local settings. Restrict the runtime role to a non-owner with no superuser privileges or RLS bypass. Force RLS on school tables.
4. Read the user's active membership and permissions on that connection. Fail closed if missing. For a guardian, also check an active link to the requested child with fee access. Return only the permitted fields.
5. Commit or roll back, then release the connection. Discard it if teardown fails. Never execute transaction statements via independent pool queries. A request for another school's resource should reveal no metadata about that resource.

Illustrative TypeScript using `node-postgres` and an application repository. The caller supplies a verified session and a server-resolved school. The SQL exercise uses numeric IDs. Production can use UUIDs consistently.

```ts
async function withSchool<T>(ctx: VerifiedContext, work: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect()
  let discard = false
  try {
    await db.query('BEGIN')
    await db.query(
      "SELECT set_config('tc.school_id', $1, true), set_config('tc.user_id', $2, true)",
      [String(ctx.schoolId), String(ctx.userId)]
    )
    const member = await db.query(
      'SELECT 1 FROM identity.memberships WHERE school_id=$1 AND user_id=$2 AND active',
      [ctx.schoolId, ctx.userId]
    )
    if (member.rowCount !== 1) throw new ForbiddenError()
    const result = await work(db) // check action, relationship and field permissions
    await db.query('COMMIT')
    return result
  } catch (err) {
    try { await db.query('ROLLBACK') } catch { discard = true }
    throw err
  } finally {
    db.release(discard)
  }
}
```

**Trust boundary.** A PostgreSQL session variable can be set by its SQL client. Never give browsers or schools raw database access. Use bound parameters, a restricted backend login, separate migration credentials and no general-purpose SQL endpoint. The sample protects against omitted filters and mismatched references. A compromised API with arbitrary SQL privileges could impersonate a user. Customers requiring a stronger boundary may need dedicated databases.

**Access outside HTTP.** A privileged scheduler should see only the minimal job queue. A worker uses a separate least-privileged identity, rechecks the school and job type and opens a fresh scoped transaction. Platform support needs time-limited, approved and audited access. Exports, scheduled reports, storage keys, search, caches and restore tooling must follow the same boundaries.

## 5. Backend operations

| Endpoint | Caller | What the server enforces |
|---|---|---|
| POST /v1/public/enquiries | School website | Verified domain, limited fields, rate limit, abuse checks, new case key. No read access to CRM. |
| POST /v1/enquiries/{id}/apply | Admissions officer | School and assignment, eligible stage, one application for that case. |
| POST /v1/applications/{id}/admit | Registrar | Decision, intake, prerequisites, seat lock, existing student match, idempotent enrolment. |
| PUT /v1/sections/{id}/attendance/{session} | Assigned teacher | Assignment, time window, valid roster and version check to prevent lost edits. |
| GET /v1/me/children/{id}/fees | Guardian | Active membership and a verified link with fee visibility for the requested student. |
| POST /v1/invoices/{id}/orders | Authorised payer | Outstanding balance recomputed on the server, school merchant and currency, unique request key. |
| POST /v1/webhooks/razorpay/{endpoint} | Gateway | Server mapping to merchant, raw body signature validation, durable event key and payment checks. |
| GET /v1/me/courses | Student | Active enrolment, correct class and release dates. |
| POST /v1/results/{id}/publish | Academic approver | Mark review, approval rights, version and publication audit. |

Public intake and webhooks use dedicated narrowly scoped service roles. They never borrow an administrator session or accept a caller-supplied school ID as proof of membership.

### Admission and learning

1. Keep an enquiry for each child and intake with one or more guardian contacts. If a sibling is added, link the same verified guardian to a separate case.
2. Create an application when the family applies. Check document requirements and record a decision. Decide per school whether seat confirmation requires a deposit. Model a deposit before admission as an application payment with an explicit later allocation.
3. In one transaction, check the command's unique request key, lock the application and the section capacity row, and validate the seat count. Create or link the student and guardian relationship, record the placement, and issue the agreed fee schedule once. Only an authorised user can approve the guardian link.
4. Derive learning access by joining the effective enrolment to section-to-batch mappings. If a separate course entitlement is needed, create it in the transaction under a unique key. Update the admissions status and insert audit and outbox events before committing.
5. The worker handles admission email, receipt rendering and optional external connectors. On transfer, end the old placement and create the new one atomically. Remove old class access immediately and retain historical marks and submissions.

### Payments and accounting

1. Select the school's merchant credentials from a server-side secret reference. Associate each order with the school, merchant, invoice, expected amount and currency. The school's tuition settles to that school. Your SaaS subscription is invoiced separately.
2. Treat browser success as provisional. Verify webhook signatures against the original bytes with the configured webhook secret. Deduplicate deliveries by merchant and event ID. Fetch the payment from the provider if state is uncertain. Validate merchant, order, currency, amount and captured status.
3. In a transaction, lock the affected invoices in stable order, enforce a unique provider payment key, allocate the capture once, and write receipt, audit and outbox records. Handle legitimate overpayments as a controlled exception or unapplied balance. Do not silently discard them. A second event ID for the same payment must not create a second receipt.
4. Acknowledge after durable acceptance. Reconcile pending orders, refunds, chargebacks and net settlements daily. Use compensating entries for reversals and never delete a posted payment. Multiple partial payments can fund a single invoice.
5. The initial fees module is a **student receivables subledger**. Full accounting adds chart of accounts, balanced journal postings, period locks, bank reconciliation, procurement, financial statements and statutory review. Decide whether to build those separately or integrate an accounting system.

**Optional ERPNext boundary.** If a school already runs ERPNext, the custom app can send a controlled export or an idempotent API posting. Keep a mapping of local IDs to the external voucher, a retry state and a reconciliation report. If ERPNext owns statutory invoicing, make the local document a fee demand and record the returned invoice number. Never issue two official invoices. An operational ERPNext installation requires its own persistence and changes the strict one-database requirement. Avoid raw table writes, bidirectional table replication and synchronously writing two systems during one request.

### Delivery and retries

Store changes and an outbox row in the same transaction. Include school ID, event ID, type, aggregate ID, version, timestamps, attempts and a minimal payload. Claim a small batch with `FOR UPDATE SKIP LOCKED`, persist a bounded lease and commit before network calls. Retry failures with backoff and a maximum attempt count. Record provider references. Alert staff about exhausted or ambiguous deliveries and reconcile before resending payments or messages. Assume at-least-once delivery. Never hold a database transaction open while calling an external provider.

## 6. Operations for independent schools

- **Sizing example.** Ten schools with 500 students mean 5,000 active learners. At 220 attendance days, daily attendance produces about 1.1 million records per year. Eight periods per day increases that to 8.8 million. Twelve monthly invoices per learner produce around 60,000 invoices per year. These are workload examples, not throughput guarantees.
- **Deployment.** Start with a managed PostgreSQL primary, private connections, a bounded connection pool, separately scalable web/API/worker processes and private object storage. Keep staging isolated with synthetic data. Separate production and migration identities. Monitor queue age, latency, locks, pool use, storage, failed payments and backups.
- **Testing.** Simulate attendance bursts, fee deadlines, report-card release and concurrent exams. Limit expensive reports per school. Add indexes based on measurements, isolate background workloads and consider read replicas for stale-tolerant analytics only if permitted. Partition large history tables only after measuring a need.
- **Recovery.** Use encrypted backups, point-in-time recovery and versioned files. A database restore affects everyone. For a single-school recovery, restore to an isolated temporary environment, export that school's linked records and file versions, compare counts and financial totals, then apply an audited repair. Do not overwrite other schools or replay payment and notification events. Agree recovery targets in contracts and rehearse restores.
- **Privacy.** Map the school's and vendor's responsibilities under applicable Indian data protection requirements. Review children's data, notices, parental consent and exceptions with counsel. Minimise collected data, restrict guest access, require MFA for privileged staff, redact logs and document retention, withdrawal and deletion policies. Consider India-region infrastructure for procurement and latency requirements.
- **Exit.** Provide a verified per-school export, reconcile outstanding balances, stop scheduled jobs, revoke access and remove eligible records and objects according to school agreements, legal retention and backup expiry. Leave other tenants and shared identities intact.

## 7. Implementation order and acceptance criteria

| Release | Build | Acceptance test |
|---|---|---|
| Foundation | Verified domains, authentication, memberships, scoping, migrations, audit and private files | Two synthetic schools reuse the same local IDs. Every unauthorised route, export, cached response and file access fails closed. |
| Admissions | Enquiries, follow-ups, applications, approvals, guardians and section enrolment | Two siblings share a contact. Concurrent admission retries create one enrolment and consume one seat. |
| Fees | Fee plans, invoices, Razorpay orders, captures, receipts, refunds and reconciliation | Two webhook deliveries, a late callback and a partial refund reconcile without duplicate receipts. |
| Teaching and LMS | Attendance, timetable, courses, lessons, assignments, quizzes, progress and published results | A transfer changes access immediately. A quiz score cannot silently overwrite an approved school result. |
| Commercial release | Domain setup, subscription billing, controlled support access, imports, offboarding and recovery | Launch a second school without code changes. Restore one school while verifying the other remains unchanged. |

The earlier ₹16–25 lakh estimate assumed reuse of existing applications. It does not price this custom implementation. Before re-estimating, choose between fee collection and full accounting, define the examination and board-report formats, and decide how much LMS authoring, live teaching and mobile functionality the first release needs. Prototype one complete journey across two schools before committing to broad feature parity.

## 8. What the accompanying SQL proves

Run [school-isolation.sql](school-isolation.sql) only in an empty, disposable database as a test administrator. The script creates an isolated schema and restricted role in a transaction, runs its checks as the restricted role and rolls the fixture back.

```sh
psql -X -v ON_ERROR_STOP=1 -d disposable_db -f school-isolation.sql
```

All twelve checks passed on PostgreSQL 17.12 with synthetic records. The harness also verified that transaction-local settings cleared after commit on a reused connection. The fixture covers scoped reads, foreign inserts, composite references, linked siblings, revoked access, role limits and duplicate capture keys. It does not implement real authentication, webhook verification, finance posting, all domain tables, high availability, concurrent workload testing or a production security audit.

## Source notes

- [Frappe v16 site creation options](https://github.com/frappe/frappe/blob/version-16/frappe/commands/site.py#L20-L29) and [site database resolution](https://github.com/frappe/frappe/blob/version-16/frappe/__init__.py#L244-L280)
- [CRM date calculations](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/crm/api/dashboard.py#L16-L21) and [dashboard use](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/crm/api/dashboard.py#L630-L640)
- MariaDB workflow examples for [ERPNext](https://github.com/frappe/erpnext/blob/version-16/.github/workflows/server-tests-mariadb.yml), [CRM](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/.github/workflows/server-tests.yml), [Education](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/.github/workflows/ci.yml) and [Learning](https://github.com/frappe/lms/blob/85fd526caa8283a18e4a7cf3a2115dba1a88d243/.github/workflows/ci.yml)
- [Education admission and guardian API](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/api.py), [Razorpay billing](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/billing.py) and [Learning batch enrolment](https://github.com/frappe/lms/blob/85fd526caa8283a18e4a7cf3a2115dba1a88d243/lms/lms/doctype/lms_batch_enrollment/lms_batch_enrollment.py)
- PostgreSQL reference for [row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html), [transaction-local configuration](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADMIN-SET) and [foreign keys](https://www.postgresql.org/docs/17/ddl-constraints.html#DDL-CONSTRAINTS-FK)
