# Automated admission and KYC onboarding

This guide covers the onboarding of a new student from a won CRM deal to an active student with a Student ID and portal accounts. It also describes the workflow engine that runs it, which other processes can reuse. Use fictional data only. Migrations `029_workflow_engine.sql` and `030_admission_onboarding.sql` add the tables. `072_student_matching.sql` adds the questions about a child or parent the school already knows.

Part 1 is the design: what was reused, the decisions and their reasons, the state machine, the data model, the event and API contracts, security, and failure handling. Part 2 is how staff and families use it. Part 3 lists what is not done.

# Part 1. Design

## 1.1 What already existed and what is reused

| Existing piece | Where | How onboarding uses it |
| --- | --- | --- |
| Leads, deals and the **Won** deal stage | `003_crm.sql`, `managePipeline.ts` | A deal moving to **Won** starts onboarding. The lead's student, guardian, phone, email, class and profile prefill the case. |
| Online applications (`APP-2027-3`) | `022_online_admissions.sql` | When the lead came from an online application, the application's birth date, address, previous school and document list prefill the case and the application links to the onboarding case. |
| Admission step: lead **Admitted** → enrolment → student, guardian, annual enrolment | `001`, `008`, `009` triggers | Student creation inserts the enrolment exactly as the CRM admission does, so the existing triggers create the student, guardian and annual enrolment. The admission number (`TC-0042`) stays the enrolment number. |
| Fee plans, bills, receipts, advances, payment orders, sandbox and Razorpay gateway, signed webhooks, refunds | `010`, `020`, `onlineFees.ts` | The admission fee is quoted from a fee plan, paid through a payment order, and settled only by a verified gateway event. The money is held in **Fee advances (2300)** until the student exists, then billed and applied. |
| Sessions, sign-in codes, audit log | `019_secure_signin.sql` | Applicant identity is checked with a one-time code to the mobile on the lead. Every onboarding table carries the audit trigger. |
| Encrypted storage (`seal`/`unseal`, AES-256-GCM, key in `TC_HOME`) | `cipher.ts` | Uploaded documents and identity numbers are encrypted with a label tied to the school and record. Documents are kept in [object storage](object-storage.md), identity numbers in PostgreSQL. |
| File type sniffing | `files.ts` | Uploads are typed from the name and the first bytes, never from the browser. |
| Email, SMS and WhatsApp providers | `integrations/notify.ts` | Onboarding messages use the same providers and connectors as family alerts. |
| Portal logins and guardian links | `016_portal.sql` | Activation creates Parent and Student sign-ins and verified guardian links, so the portal, fees and alerts work immediately. |
| ID cards | `docs/admissions.md` | The digital ID card reuses the printed card's layout, with the Student ID. |

Nothing new is introduced at the infrastructure level: the engine runs in the existing worker process and stores its state in PostgreSQL. There is no queue server, cache or scheduler.

## 1.2 Upstream references

Read in December 2026 from the `develop` branches.

- **Frappe CRM**: a Lead converts to a Deal, and a Deal's status reaches Won or Lost. Here the CRM already follows this, so Won is the trigger.
- **Frappe Education**: Student Applicant (Applied → Approved → Admitted, an application fee flag), Student Admission (an admission window per program), and the *Enroll* step that creates a Student and Program Enrollment from an approved applicant. The onboarding case plays the Student Applicant role, but documents and verification are first-class.
- **ERPNext**: Naming Series (`PREFIX-.YYYY.-.#####`) for human-readable IDs separate from the internal `name`; Payment Entry against an advance, later allocated to an invoice. Student IDs follow the naming series idea with a locked counter per prefix and year. The fee follows the advance-then-allocate pattern.
- **Frappe Workflow**: states, transitions, allowed roles per transition, and conditions. The engine here adds what Frappe's document workflow lacks: timers (reminders and SLA), background actions with retries, and an execution history per instance.

Policy differences from upstream are listed under 1.12.

## 1.3 Decisions

1. **Trigger on a Won deal, in the same transaction.** A database trigger on `campus.deals` writes a `lead.won` workflow event when the stage becomes Won. Nothing is lost if the API stops after the commit, and a deal saved as Won twice raises one event (unique dedupe key). Staff can also start onboarding by hand for a lead that was won before this release.
2. **A small engine in the existing worker, state in PostgreSQL.** Instances, events, jobs, history and tasks are tables. The worker claims work with `FOR UPDATE SKIP LOCKED`, so two workers never run the same job. This keeps one database and one deployment, as `architecture.md` requires.
3. **Definitions are data.** A workflow definition is a JSON document (states, transitions, conditions, actions, timers, roles) stored per school and version. Instances keep the version they started with. The default onboarding definition is seeded by the migration and validated by `packages/contracts/src/workflow.ts`. Schools can change timers, SLA hours, reminder counts and the optional steps from the settings screen; editing the shape itself is an API-level operation for now.
4. **Actions are named handlers in code.** The definition names actions such as `onboarding.invite` or `onboarding.createStudent`. Handlers live in `packages/domain/src/onboarding/actions.ts` and are registered with the engine. Other workflows register their own handlers and reuse the runner.
5. **Each job runs in one transaction with its effects.** A job's handler and the job's completion commit together, so a database effect happens exactly once. Handlers are also written to be idempotent (they check what is already done), so a manual retry is safe. Outside calls are made through outboxes: messages are queued and sent by a separate step that never resends an unclear result, like family alerts.
6. **Automation acts as a named school member.** Each school gets an `automation` membership with the Admin role and no password. Jobs run through the API's database role as that member, so row security, grants and the audit log apply to automated steps exactly as to staff. History shows "Automation" as the actor.
7. **Secure links carry no stored secret.** A link token is an HMAC of the school, case, link version and expiry under a key kept in `TC_HOME` (`onboarding.key`). The database keeps only the version and expiry. Messages are stored with a `{link}` placeholder and the link is rendered at send time, so the database, the history and the delivery log never contain a usable link. Revoking a link bumps the version.
8. **Identity is confirmed before any personal data is shown.** Opening a link sends a 6 digit code to the mobile number or email on the lead, whichever comes first in **CRM settings → Messaging** and can be sent. The link itself often goes by email too, so a code by email protects less than one by SMS. Only the code's hash is stored; five wrong tries lock the link. The family then gets a two-hour signed session for that one case.
9. **Payment state comes only from the gateway.** A browser return never moves the workflow. The checkout result is checked against the gateway's signature on the server, and the Razorpay webhook is handled by the existing handler. Either one settles the order once; a trigger on `payment_orders` raises `payment.captured` for the onboarding case. In the sandbox, the "pay" button asks the server to produce a signed webhook, so the sandbox follows the same path.
10. **Admission money is an advance until the student exists.** Paying posts a receipt to Fee advances (2300). Creating the student bills the admission fee plan and applies the advance to that bill in one transaction, so the student's ledger shows both, and a refund before admission refunds the advance.
11. **Student IDs come from a locked counter.** `student_id_counters` has one row per school, prefix and year. Taking a number is `UPDATE … SET last=last+1 RETURNING last`, which serialises concurrent admissions without gaps from rolled-back transactions being reused incorrectly (a rolled-back number is simply not used, and the unique constraint on `students.student_number` is the final guard). The number is written once; a trigger refuses later changes. The internal `students.id` UUID remains the key every table uses.
12. **Families without connectors, and money taken at the counter (044).** As in common admissions CRMs, staff can always share the application link by hand and the office can receive the fee. So:
    - **Send the link on Won** (`auto_invite`, on by default) can be turned off; staff then use **Copy link** or **Send link** on the case.
    - A message goes by the first channel that works, in the school's order. Without one it waits under **Tasks → Needs sending**. See [messaging](messaging.md). A case whose link has not been opened, copied or sent shows **Link not sent yet** and sits under **Needs action**; the dashboard warns when no channel is connected. **Send link** refuses when no connector is set up instead of pretending to send.
    - **Always review** (`always_review`) is now on by default: a person verifies every case before the fee is asked, even when every check passes.
    - Accounts or Admin can **Record a payment received at the office** (Cash, UPI, Cheque or Bank transfer, with a reference except for cash, the full fee, a date on or before today). It posts a normal fee receipt to Fee advances (2300) through the same code as an online payment, links it on `onboardings.receipt_id`, closes the open online order so the family cannot pay twice, and raises `payment.captured` with the receipt in the dedupe key. Student creation then applies that advance to the admission bill exactly as for an online payment, and the bill payment carries the real method and reference. A request ID makes a retried form submit safe.
13. **Admission at the desk (066).** A family who walks in gets a case on the spot from **Admissions → Admit a walk-in**, with no lead to create by hand. Behind it the system still makes a lead (source Walk-in, the same id as the case) and a won "Admission" deal, so Deals, reports and the one-case rule hold for every route. The case row is written in the same request and marked `origin='Desk'`, so staff can go on at once; nothing is sent to the family. Entering a family that already enquired (same mobile and student name) opens their lead's case instead of a second one, and two people entering the same family at once are serialised by a lock on the mobile number. Any open case can name the class section the student joins (`onboardings.section_id`); a full section or one of another class or year is refused, and if the chosen section fills up before the student is created, the student joins the emptiest section with room and the history says so.
14. **One student per lead, enforced by the database.** `onboardings.student_id` is set in the same transaction as the enrolment. The enrolment's unique `enquiry_id` prevents a second student for the same lead, so a repeated payment event or a retried job finds the student and continues. Two cases have the same student only when a child who left comes back (072).
15. **Staff decide who is the same person (072).** A first name or a shared mobile number is no proof, so likely matches are questions on the case and nothing is merged automatically. A family is the children who share a parent record; there is no separate family record. See 1.7.

## 1.4 The onboarding workflow

```mermaid
stateDiagram-v2
  [*] --> Invited: lead.won (deal Won) or staff start
  Invited --> Collecting: link opened
  Invited --> Collecting: application.saved
  Collecting --> Verifying: application.submitted
  Verifying --> AwaitingPayment: verification.passed and fee due
  Verifying --> CreatingStudent: verification.passed and no fee
  Verifying --> Review: verification.exceptions
  Review --> AwaitingPayment: review.approved and fee due
  Review --> CreatingStudent: review.approved and no fee
  Review --> Corrections: review.corrections
  Corrections --> Verifying: application.submitted
  AwaitingPayment --> CreatingStudent: payment.captured
  CreatingStudent --> Activating: student.created
  Activating --> Completed: accounts.activated
  Invited --> Cancelled: staff cancel
  Collecting --> Cancelled: staff cancel or family withdraws
  Cancelled --> Invited: the family returns
  Rejected --> Invited: a manager opens it again
  Review --> Rejected: review.rejected
  Completed --> [*]
```

| State | What happens on entry | Timers | Who acts |
| --- | --- | --- | --- |
| Invited | Create the case and reference (`ADM-2027-000014`), prefill from the lead, issue a link, queue the invitation | Reminder after 2 and 5 days, link expiry (14 days by default), SLA 7 days | Family |
| Collecting | Nothing; the family saves drafts and uploads | Reminders, SLA | Family |
| Verifying | Run the automated checks | Retry on failure | Automation |
| Review | Open a review task for admissions staff, tell the family nothing yet | SLA 2 days, escalate to CRM Admin | CRM Admin, CRM Manager, Admin |
| Corrections | Queue a "corrections needed" message listing each document and reason | Reminders | Family |
| AwaitingPayment | Quote the fee, create a payment order, queue the payment link | Reminders after 1 and 3 days, order expiry (7 days) then a new order | Family, gateway, or Accounts recording an office payment |
| CreatingStudent | Create the student, guardians, Student ID, bill and apply the advance, place in a section when one has room, mark the lead Admitted | Retries | Automation |
| Activating | Create the Parent and Student sign-ins, issue the digital ID card, queue the confirmation with receipt and Student ID, and a message with the sign-in details | Retries | Automation |
| Completed, Cancelled, Rejected | Close open tasks and timers, update the CRM lead | none | none |

Conditional branching is in the transitions: `when: { fact: "fee.net", op: "gt", value: 0 }` sends the case to payment, otherwise straight to student creation. **Always review** (on by default) sends every case through the Review checkpoint even when every check passes; a school that trusts its automated checks can turn it off.

## 1.5 The workflow engine

Tables in `029_workflow_engine.sql`, all keyed by `(school_id, id)` with forced row security:

| Table | Purpose |
| --- | --- |
| `workflow_definitions` | `key`, `version`, `definition` JSON, `active`. Unique per school, key and version. |
| `workflow_instances` | One per subject and workflow (`UNIQUE(school_id, workflow, subject_id)`), so starting twice returns the same instance. Holds `state`, `status` (Running, Waiting, Paused, Failed, Completed, Cancelled), `facts` JSON for conditions, `state_since`, `sla_due`, `escalated`, `version`. |
| `workflow_events` | The inbox. Written by triggers and handlers in the same transaction as the change. `UNIQUE(school_id, dedupe)` makes every event idempotent. Processed once by the worker. |
| `workflow_jobs` | Actions and timers. `run_at`, `attempts`, `max_attempts`, `status` (Queued, Running, Done, Failed, Skipped), `last_error`, and `UNIQUE(school_id, instance_id, key)` so the same action for the same state entry is queued once. Each job remembers the state entry (`entry`) it belongs to; a timer whose state has since been left is skipped. |
| `workflow_history` | Append-only. Every transition, action result, message, decision, payment event, error and manual step with the actor. No update or delete grant exists. |
| `workflow_tasks` | Manual checkpoints: state, allowed roles, assignee, due time, outcome. Open tasks feed the "needs a person" queue. |

The worker step `runWorkflows` runs per school. The database announces new events and jobs when they commit (migration 078, `campus_work`), so it starts at once, and it also looks every second in case an announcement is lost. It repeats steps 1 and 2 until nothing is left, so an approval reaches the created student in one go. Messages are sent by a separate loop, so a slow email provider does not hold up a case.

1. **Route events.** Claim unprocessed events. For each, find the instance (or start one for a start event), evaluate the transitions from the current state whose `on` matches, take the first whose `when` holds, record the transition, and queue the target state's entry actions and timers.
2. **Run due jobs.** Claim up to ten due jobs. Run each handler in its own transaction as the automation member. Success marks the job Done and may raise events (for example `verification.passed`). Failure rolls back, then a second transaction records the error and schedules the next attempt with exponential backoff (30 s, 2 min, 8 min, 32 min). After the last attempt the instance becomes **Failed** and appears under **Needs action**. An error that is a rule broken by the data (an HTTP 4xx `Problem`, such as a missing mobile number) fails at once, because retrying cannot fix it.
3. **Check SLAs.** An instance past `sla_due` is marked escalated once, with a history line and a task for the escalation role.

Manual intervention: staff with the definition's manager roles can **Retry** a failed step (requeues the failed job and sets the instance Running), **Pause** and **Resume** (timers and jobs wait while paused), **Move to a state** with a reason (audited; entry actions run again and stay idempotent), and **Cancel**.

To reuse it for staff onboarding, transfers or re-enrolment: add a definition, register handlers under a new prefix, and raise the start event from the domain change that begins the process. Nothing in the engine knows about admissions.

## 1.6 Data model for onboarding

`030_admission_onboarding.sql`:

| Table | Key columns |
| --- | --- |
| `onboarding_settings` | One row per school: Student ID prefix and sequence length, reference prefix, link lifetime, reminder days, payment window, identity code on or off, Always review, retention days, consent text and its version, the admission fee plan rule. |
| `document_requirements` | Name, description, `mandatory`, `formats` (pdf, jpg, png), `max_bytes`, `needs_expiry`, `verification` (Auto, Manual, Provider), applicability: `year` (null = any), `grades` (empty = all), `admission_type` (New, Transfer, Returning, or any). Versioned. |
| `onboardings` | `reference`, `lead_id`, `application_id`, `deal_id`, `year`, `grade`, `admission_type`, `state` (mirrors the instance), the family's `draft` and the `submitted` data as JSON, `identity_number_sealed` and its last four digits, consent (`consent_version`, `consented_at`, `consent_by`), link (`link_version`, `link_expires`, identity code hash and attempts), fee (`fee_quote`, `concession`, `concession_reason`, `fee_net`, `payment_order_id`, `receipt_id`), result (`student_id`, `student_number`, `admission_no`, `completed`). `UNIQUE(school_id, lead_id)`; `returning_student` names the student a case brings back. |
| `onboarding_matches` | One question per possible match: kind (Student or Parent), who it is, the facts that agree, what was compared, the answer, who gave it and a note. |
| `student_returns` | The leaving record of a student who came back: when they left, why, and the case that brought them back. |
| `onboarding_documents` | One row per upload: requirement, file name, type, size, SHA-256, `payload` (sealed), `expires_on`, `status` (Submitted, Verified, Rejected, Correction requested, Superseded), check results, reviewer and reason. A new upload supersedes the earlier one for that requirement. |
| `onboarding_checks` | Each automated check run: kind (completeness, format, expiry, consistency, provider), result (Pass, Fail, Review), detail. Exceptions on the dashboard come from here. |
| `lead_messages` | Outbox of messages to the family, one row per channel tried. See [messaging](messaging.md). |
| `student_id_counters` | `(school_id, prefix, year)` → `last`. |
| `account_activations` | Hash of the one-time link to a family's sign-in details, expiry, when it was opened, wrong tries, and whether its message still has to go out. |

Columns added: `students.student_number` (unique per school, write-once), `payment_orders.onboarding_id`, and `payment_orders.allocations` may be empty when `onboarding_id` is set (the whole amount is an advance).

### Student ID format

`{prefix}-{year}-{sequence}` with the sequence padded to the configured length, for example `SCH-2027-000001`. The year is the admission year of the case, not the calendar year, so a September admission for 2027 numbers in 2027. Prefixes are per school (institution). Changing the prefix or length affects only students admitted afterwards. The number never changes when the student moves class or year.

## 1.7 Automated checks (the verification engine)

Each check is a function with the case and its documents, returning Pass, Fail or Review with a reason:

| Check | Fails or needs review when |
| --- | --- |
| Completeness | A mandatory requirement for this year, class and admission type has no current upload |
| Format | The file type is not one the requirement allows, or the file is larger than allowed. Types are sniffed from the bytes. |
| Expiry | A requirement that needs an expiry date has none, or it is before today, or within 30 days (Review) |
| Consistency | The child's name or birth date differ from the lead or the online application; the guardian mobile differs from the lead |
| Provider | A requirement marked Provider is sent to the configured verification provider. The demo provider is a deterministic sandbox in `integrations/kyc.ts`: identity numbers ending in `0000` fail. A real provider plugs in behind the same interface. |

All Pass → `verification.passed`. Any Fail or Review → `verification.exceptions`, and the Review task lists each exception. Staff decide per document: **Verify**, **Reject** (with a reason, the requirement stays unmet) or **Ask for a correction** (with a reason). **Send back for corrections** moves the case to Corrections and messages the family. **Approve this admission** needs every mandatory requirement Verified and every exception resolved or overridden with a note.

### The same child and the same parent

When the form arrives, and again just before approval and before the student is created, the case is compared with the students and with the other open cases of the school.

**Is this the same child?** is asked when two strong facts agree:

| Facts | Example |
| --- | --- |
| Birth date and a parent's mobile number | Twins, or a child entered twice |
| Full name and birth date | The same child under another number |
| Similar full name and a parent's mobile number | "Ravi Verma" and "R. Verma" |

One fact alone asks nothing. Ravi Verma, Ravi Reddy and Ravi Naidu are three children, and so are two children of one parent with different names and birth dates. Names are compared by all their words, in any order. A CRM Manager or Admin answers:

- **Different child**: both stay separate.
- **Same child**, who is a student or has another open case: this admission is cancelled.
- **Same child**, who left: the child is readmitted. The student record, Student ID, admission number and history continue with a new yearly enrolment, and the earlier transfer certificate stays on record.

**Is this the same parent?** is asked when a mobile number on the form belongs to a parent in the student records. Anyone who handles admissions answers:

- **Same parent**: the child joins that parent's children. No second record is made, and one parent sign-in shows every child.
- **Another parent of this family**: for example a mother who gives the father's number. He is linked to the child too, and she is added without a number.
- **Not related**: the number has to be corrected before the admission can be approved.

Nothing is asked when the name matches and the family confirmed that number with a code from an SMS (a code by email does not count), or when staff chose the parent while entering the number. An answer counts only for what was compared. If the name, birth date or number changes, the question is asked again.

A family is compared under a lock for the school, so two children admitted at the same moment still get one parent.

## 1.8 Event contracts

Events are rows in `workflow_events` with `kind`, `subject_id`, `payload` and `dedupe`.

| Kind | Raised by | Payload | Dedupe key |
| --- | --- | --- | --- |
| `lead.won` | Trigger on `deals` | `lead`, `deal` | `lead.won:<lead>` |
| `onboarding.started` | Staff start | `lead`, `actor` | `lead.won:<lead>` (same as above) |
| `application.saved` | Family saves a draft | `onboarding` | `saved:<onboarding>` (first only) |
| `application.submitted` | Family submits | `onboarding`, `round` | `submitted:<onboarding>:<round>` |
| `verification.passed`, `verification.exceptions` | Check job | `onboarding`, `exceptions` | `verified:<onboarding>:<round>` |
| `review.approved`, `review.corrections`, `review.rejected` | Staff | `onboarding`, `actor`, `reason` | `review:<onboarding>:<round>` |
| `payment.captured` | Trigger on `payment_orders` (status Paid) | `order`, `amount`, `payment` | `paid:<order>` |
| `payment.failed` | Trigger on `payment_orders` (status Failed) | `order`, `reason` | `failed:<order>:<attempt>` |
| `payment.refunded` | Trigger on `payment_refunds` | `order`, `amount` | `refund:<refund>` |
| `student.created` | Student job | `student`, `studentNumber` | `student:<onboarding>` |
| `accounts.activated` | Activation job | `parent`, `student` | `activated:<onboarding>` |
| `onboarding.cancelled` | Staff or family | `reason` | `cancel:<onboarding>` |

## 1.9 API contracts

Staff (session token, CRM admissions roles):

| Endpoint | Who | What |
| --- | --- | --- |
| GET /onboarding | Admissions readers | Dashboard metrics and the case list with queue filters |
| GET /onboarding/:id | Admissions readers | Case, documents, checks, fee, tasks and the full timeline |
| POST /onboarding/start | Admissions staff | `{ lead }`: Win the lead and open its case |
| POST /families/find | Admissions staff | `{ phone, student }`: the parents who use a number with their children, open cases with it, and a student who may be this child |
| POST /onboarding/walk-in | Admissions staff | `{ id, student, guardian, relationship, parents, phone, email, grade, year, section, knownParent }`: open a case at the desk; answers `{ id, existing }` |
| POST /onboarding/:id | Admissions staff, managers for some | `{ action, version, ... }`: approve, corrections, resolve, reject, concession, resend, share, fill_in, place (`section` or null), record_payment, activation (sends new sign-in details), answer_match (`match`, `answer`, `note`), retry, pause, resume, move, cancel, reopen |
| POST /onboarding/:id/documents?requirement=&name=&expires= | Admissions staff | A file added by the school, as `application/octet-stream`, up to 5 MB. After the form is sent, until the case is approved |
| POST /onboarding/:id/documents/:doc | Admissions staff | `{ decision, reason, version }` |
| GET /onboarding/:id/documents/:doc/file | Admissions staff | The decrypted file, `Content-Disposition: attachment`, audited |
| GET, POST /onboarding-settings | Readers, CRM Admin and Admin to change | Settings and document requirements with versions |

Family (public, school from the URL, rate limited per address). These routes run as the school's automation member only after the link's HMAC, its version and expiry, and the family session have been checked in code:

| Endpoint | What |
| --- | --- |
| POST /public/onboarding/:school/open | `{ token }` → the masked mobile number, and the masked email when the code goes there; sends a code when identity checks are on |
| POST /public/onboarding/:school/verify | `{ token, code }` → a two-hour case session |
| GET /public/onboarding/:school/case | Header `x-onboarding-session` → the case for the family: prefilled data, draft, requirements, uploads and their status, consent text, stage, fee and Student ID when done |
| POST /public/onboarding/:school/draft | Save the draft with the version last seen |
| POST /public/onboarding/:school/documents?requirement=&name=&expires= | The file as `application/octet-stream`, up to 5 MB |
| POST /public/onboarding/:school/submit | `{ consent: true, version }` |
| POST /public/onboarding/:school/pay | The open payment order's checkout details, or `{ preparing: true }` while the worker makes a new order |
| POST /public/onboarding/:school/sandbox-pay | Sandbox only: the server signs and handles a `payment.captured` webhook |
| POST /public/family/:school/details/check, /details | The one-time link to new sign-in details. See [family sign-in](family-sign-in.md) |

Gateway: the existing `POST /hooks/:school/Razorpay` webhook settles onboarding orders too.

## 1.10 UI

- **CRM → Admissions** (`/admissions/onboarding`, tab **Admission cases**; **Online applications** is the other tab, `/admissions/applications`): four totals, a table with the tabs **Needs action**, **Pending documents**, **Payment due**, **Admitted**, **Closed** and **All**, and a **What’s next** column that names the missing documents or the fee to collect. A case shows its progress, its documents (**Check** or **View** opens the file beside **Verify** and **Ask to fix**), the checks, the fee and concession, actions, and a timeline merging transitions, messages, checks, decisions and payment events.
- **Onboarding settings** dialog on the same page: Student ID format with a preview, link lifetime and reminders, review policy, retention, consent text, and the document requirements.
- **Family form** (`/apply/<school>/onboard?t=…`, in the portal zone with the other public admission pages): confirm the code, then one form with the child, both parents' names, the main contact, address and previous school, the documents and consent. **Save and finish later** keeps a draft; each upload is saved at once. The page shows each document's status and reason, then the payment step and finally the Student ID, admission number and digital ID card. It works on a phone without sideways scrolling and refreshes itself while the school is working on the case.
- **Sign-in details** (`/family/<school>/details?t=…`): shows ready-made passwords for the new parent and student, once. Staff send a new link from the case with **Send new sign-in details**. See [family sign-in](family-sign-in.md).
- **ID card**: the digital ID card with the Student ID is shown on the case and on the family's confirmation page, ready to print.

## 1.11 Security and compliance

- **Links**: HMAC-signed, expiring, revocable by version, never stored. Five wrong identity codes lock the link until staff resend it.
- **Rate limits**: per address, as for the public admission form.
- **Isolation**: every table is scoped by school with forced row security. Public functions name the school from the URL and the case from the verified token. The family's session covers one case.
- **Roles**: readers see the dashboard; staff decide documents; CRM Admin and Admin change settings, grant concessions above the counsellor limit, and move states.
- **Encryption**: documents and identity numbers are sealed with AES-256-GCM, bound to the school and record. Only the last four digits of an identity number are readable.
- **Private files**: documents are never served by a public address. Staff download through the API with their session; each download is written to the audit log.
- **Parents**: the form asks for the mother's and the father's name as on the birth certificate. Each has **Not available**, so a single parent or another guardian can finish the form. **Main contact** is the mother, the father or a guardian, and only that person's mobile number is required. A second contact is optional, for somebody who wants their own messages and sign-in. The names go to `students.mother_name` and `father_name`, where null means nobody has said and empty means not available. Guardian records stay the people the school contacts, so parent matching works on them as before.
- **Consent**: the family must tick the consent text before submitting. The version, time and the guardian's name are stored. A changed consent text needs new consent.
- **Audit**: every onboarding table has the audit trigger; workflow history is append-only.
- **Retention**: cases that ended without admission are anonymised after the retention period (default 180 days): the draft, the submitted form, the prefill and the sealed identity number are cleared and the document files removed. The row stays because payment orders and the ledger point to it. Admitted students' documents are kept with the student record and their payload is removed after the retention period for documents (default 365 days), keeping the hash and the verification outcome.
- **Children's data**: the case shows the child's data only after the guardian enters their code. Messages never include the birth date, identity number or document details. Logs and history do not contain personal data beyond names.
- **Duplicates**: one case per lead, one student per lead, possible matches answered by staff before approval, one counted submission per round, one payment order open per case at a time, payment events deduplicated by gateway event ID and order.

## 1.12 Failure handling and edge cases

| Situation | Behaviour |
| --- | --- |
| Case cancelled or rejected | Its lead and deal close as Lost with the same reason. |
| Lead corrected after Won | Mobile number and email reach the case until it ends; the names and the class until the family sends the form. A changed number stops the old link. |
| Two people decide one case | The first decision counts. The second person gets 409 and sees the new state. |
| Deal saved as Won twice, or Won → Lost → Won | One case. A deal cannot leave Won while its case is open. Won again after the case was cancelled or rejected opens the same case again, with a new link. |
| Lead edited after the case started | The case keeps its copy. The consistency check compares with the lead at verification time. |
| Link expired or forwarded | Expired links show "ask the school for a new link". A forwarded link still needs the code sent to the lead's mobile or email. |
| Family closes the browser | The draft is saved on each step and when uploading. |
| Same document uploaded twice | The later upload supersedes the earlier; the earlier stays in history. |
| Upload of a renamed file (`.exe` as `.pdf`) | Refused by type sniffing. |
| Verification provider down | The check job retries with backoff, then the case is Failed and staff retry or decide manually. |
| Fee plan missing for the class and year | The case warns before approval and links to a new fee plan for the class. Staff add the plan, and waiting cases work out the fee again by themselves (migration `079`), or tick **Admit without an admission fee**. Approving without either is refused. Where the school lets cases pass without staff review, the student is created and the history says "No admission fee plan … No payment is needed". |
| Payment succeeds twice for one order | The second payment is recorded on the order for a refund in the gateway; no second advance. |
| Webhook before the browser returns, or never | Either path settles once; the browser only reads the state. |
| Payment failed | The case stays in AwaitingPayment, the family is told, and the worker prepares a new order at once for the next attempt. |
| Order expired | A timer creates a new order and sends a new link. |
| Refund before admission | `payment.refunded` cancels the case unless staff move it. |
| Refund after admission | A full refund reverses the applied bill payment, so the bill is due again; the applied advance is not refunded twice. The timeline records `payment.refunded after the case ended`. |
| A data problem in an automated step (for example a lead with no mobile number) | The step fails at once instead of retrying, the case shows the error, and **Start onboarding** retries once the lead is fixed. |
| A family opens the link again on another device | A fresh code is sent; a used code does not hold back the next one. |
| Two workers, or a crash mid-job | `SKIP LOCKED` claims; a crash rolls the job back and it is retried. |
| Student job retried after success | Finds `onboardings.student_id` and continues. |
| The child or a parent may be here already | A question on the case. It cannot be approved before the answer. See 1.7. |
| A brother or sister is admitted after this case was approved | The case goes back to review with the new question. A fee already paid counts, and is not asked again. |
| No section with room | The student is created without a section and the history says "Place in a section". |
| Message provider not set up | The message is Skipped and shown on the timeline; staff can share the link by hand. |

## 1.13 Implementation phases

1. Engine tables, runner, history and tests (029).
2. Onboarding tables, Student ID counters, triggers from deals and payment orders (030).
3. Handlers: invite, checks, quote and order, student creation, activation; messages outbox.
4. Staff API and dashboard; family API and portal; settings.
5. Integration checks (`tests/onboarding-checks.mjs`) and use cases ONB-01 to ONB-07 with browser tests.
6. Manual link sharing, staff review by default and office payments (migration 044, ONB-07).

# Part 2. Using it

## 2.1 Set up onboarding

1. Open **CRM → Admissions** as Admin or CRM Admin and choose **Onboarding settings**.
2. Check the **Student ID** format. The preview shows the next number, for example `MGS-2027-000001`.
3. Set the link lifetime, reminder days and payment window. **Staff review every case** is on by default; turn it off only if passing checks should go straight to the fee. Turn off **Send the form link to the family when a deal is won** if staff want to call the family first and share the link themselves.
4. Add document requirements, for example *Birth certificate* (mandatory, PDF or image), *Address proof* (mandatory, needs an expiry date), *Transfer certificate* (mandatory for Transfer admissions, classes 2–12).
5. In **ERP → Fees**, create an active fee plan for the class and year whose name contains "Admission". Its total (or its first instalment) is the admission fee. Without such a plan staff have to say, when they approve, that the child is admitted without a fee.

## 2.2 One admission case per family

Every student now comes through one admission case, whose id is the family's lead id (and their online application's id, when they applied online). There are four ways in, and all of them open the same case:

- **Win** on the lead page. It moves the lead's deal to Won, or makes a deal called "Admission" if there is none, so **Deals** always agrees with **Admissions**. The lead moves to **Applied** and shows a **Won** badge, and becomes **Admitted** when the case creates the student.
- A deal set to **Won** in **Deals**. The won deal shows **Open admission case →**.
- **Start the admission case** on an online application the family accepted (**Admissions → Online applications**). Interviews, the application fee and the offer stay on the application; the case then carries its details. The application becomes Admitted when the case creates the student.

- **Admit a walk-in** on the Admissions desk, for a family at the office who never enquired. Enter the student, class, parent and mobile number and choose **Open admission case**. The lead is made for you as a Walk-in with a won deal. **Joining in** chooses the academic year. If the family already enquired, their own case opens instead, with the class and year given at the desk.

On any open case, **Class section** sets the section the student joins when the admission completes; leave it on **Any section with room** to let the system pick.

**Edit lead** no longer offers Admitted, and bulk moves never did, so nothing skips the documents, checks and fee. Importing students the school already has (**Import students**) is the one direct path, for school records rather than new admissions.

For a family at the counter, open the case and choose **Fill in with the family**. The form opens in a new tab without a code by SMS (staff check who the guardian is in person), already filled from the lead; the history records who opened it.

Use the same button when the family can't fill in the form online, or sent its documents by email or a message: save the files, open the form with **Fill in with the family**, add the details and the files, and send it. Ask the parent for their consent before you tick it, because it is recorded in their name.

The family's link asks for a code by SMS or email. While no SMS service or email account that reaches the family is connected, choose **Give a code** on the case and tell the code to the guardian by phone, on the number on the case. It works once, for 10 minutes, and the timeline shows who gave it. Never send it together with the link: anyone who has both can open the child's form. Once SMS or email is connected the button goes away and the code goes to the family's phone or mailbox.

## 2.3 What happens after a deal is won

1. A counsellor moves a lead's deal to **Won**. Within seconds the case appears with a reference such as `ADM-2027-000014`, and the family receives the link by the first working channel in the school's [messaging rules](messaging.md). Without a connector (or with **Send the form link** turned off) the case shows **Link not sent yet** under **Needs action**. Open it and press **Copy link**, then paste the link into WhatsApp or an SMS from the office phone. **Send link** sends a fresh link through the connected channels; the old link stops working.
2. The guardian opens the link, enters the code sent to their mobile or email, checks the prefilled details, adds the rest, uploads the documents and gives consent.
3. The checks run, and the case waits under **Needs action** for staff to verify the documents and approve (unless **Staff review every case** is off and every check passed).
4. The family can pay online from the same link, or at the school office. For an office payment, Accounts or Admin opens the case under **Payment** and chooses **Record a payment received at the office**: the method, the UPI, cheque or transfer reference, the date and the amount (the full fee). This posts a fee receipt in Accounts.
5. After the gateway confirms payment, or the office payment is recorded, the student is created with a Student ID, the advance is applied to the admission bill, the lead becomes **Admitted**, and the family receives the confirmation with the receipt number, Student ID, and a second message with a link to the sign-in details of the parent and student.

## 2.4 When the family applies from a reply

The button in a [reply to an enquiry](crm.md#answering-an-enquiry) starts the same case earlier, before a deal is won. The case has the origin `Enquiry`.

1. The family opens the link and gives the child's name, and a mobile number if the school has none. The admission form opens at once. It asks for no code, because the link came to their own mailbox. When the school already holds the child's birth date or address, the usual code is asked first, because the form would show them.
2. Sending the form makes the lead **Applied**. The checks run and staff review the case once. An interview is optional and happens before the approval.
3. **Approve this admission** wins the deal and asks for the fee. A concession from a quotation that is still valid is already taken off. If it ran out, or the admission fee changed since, the timeline says so.
4. Paying is accepting. There is no offer to accept first. The student is created and the lead becomes **Admitted**. Without an admission fee, the approval completes it.

An application on the school's website keeps its own steps, with an offer. See [online admissions](admissions.md).

## 2.5 Review a case

Open a case from the dashboard. Until the form is sent, documents are added in the form, also by staff through **Fill in with the family**. After that, **Add file** or **Replace** beside a document that is missing or not verified yet takes a file the family handed in or emailed, up to the moment the case is approved. It is checked like one from the family, and the timeline says the school added it. If the family should send it themselves, choose **Send back for corrections**, then copy the form link. A document added in the settings later is asked for on open cases too. For each document choose **View**, then **Verify** or **Ask to fix** with a reason the family will see. Each document has a badge, such as **Waiting for verification** or **Verified**, and the family sees the same on their page. Checks that need a person's look come first and are cleared with **Mark a check as reviewed**, which is offered only while one is open and lists only the current round. When every mandatory document is verified choose **Approve this admission**. To return the case to the family choose **Send back for corrections**. In a school with several [branches](schools.md#branches), choose the branch the student joins under **Branch and class section** before you approve. Until then the case waits for review and the student is not created. Counsellors can set a concession up to the limit in settings; larger ones need a manager.

### When the school knows the family

While you enter a mobile number under **Admit a walk-in** or **New lead**, the parent who uses it appears with their children. Choose **Use this parent** to add this child to the family, or **Different person** to go on with the new name.

**Family at this school** on the case shows the same, and the questions to answer before approval. Each one shows what is on the form, who is here already and which facts agree. The effect of an answer is shown before you save it, and it can be changed until the admission is approved. After the admission, the brothers and sisters are listed on the case and on each student record.

To bring back a child who left, admit the child like any other and answer **Same child**. The class can be the one the child left in the same school year, or any class of a later year.

## 2.6 Fix a failed step

Cases with a failed automated step are under **Needs action** with the error. Fix the cause and choose **Retry the failed step**. If the very first step failed (for example the lead had no mobile number), the lead is listed under **Won deals without onboarding** with the error; fix the lead and choose **Retry onboarding**. **Move to another stage** is for managers and needs a reason. A case can't be moved past the family's form before the form is sent: **Checking**, **Needs review** and every later stage are offered only after that. A case that was moved too early before this rule existed says so when you open it; choose **Fill in with the family**, and it goes back to **Filling in** and continues once the form is sent. In the same way, **Activating** and **Admitted** are offered only once the student exists. An older case moved to Admitted by hand shows **No student** under **Needs action**; choose **Open this admission again** and approve it.

# Part 3. Not done yet

- The workflow shape (states and transitions) is edited through the API, not a visual editor.
- The sandbox KYC provider stands in for a real one (for example DigiLocker or a bank-grade KYC vendor). No real provider is called.
- Instalment plans for the admission fee: the first instalment is charged at admission; the rest follows the plan's normal billing.
- Part payments at the office: an office payment must cover the whole admission fee.
- Reminders are scheduled only when the link goes out automatically on Won.
