# CampusWeave ERP

## Manage student and guardian records

Open **ERP → Students** as Admin or ERP Admin. Select a student's name. The permanent student ID stays the same when you correct the name, date of birth, section or roll. The admission number identifies the enrolment. The original lead remains available in CRM with its original details.

1. Use **Edit student details** to correct the student's name or birth date. The roster, fees and learning views use the ERP name. Charges, receipts, course progress and placements remain attached to the same enrolment.
2. Review the guardian imported at admission. Each imported relationship starts **Pending**. Use **Add guardian** for a different person. Each guardian has a school-specific ID.
3. For siblings, copy the existing guardian ID, open the other child, then choose **Link existing guardian** and enter the relationship. Check the person's identity before verifying. Each admission gets its own initial contact even when names or numbers match. Review any redundant link and revoke it if appropriate.
4. Changes to shared contact details apply to every linked child. Verification applies only to the selected child's relationship. A changed relationship needs fresh verification. A revoked relationship can return to pending review. History is retained.

Verification records an administrator's decision in the demo. It grants no login, pickup authority, payment access or communication consent. The demo has no identity-proofing service. Use fictional details only.

### Record lifecycle

Migration 008 backfills a distinct student and guardian for each existing enrolment. A database trigger on enrolment creation applies the same rule to future admissions in the admission transaction. The source enrolment links back to the original enquiry. ERP takes a one-time snapshot of relevant names, contact information, relationship and birth date. Subsequent changes are independent of CRM. No automatic matching by name, phone or email takes place.

| Operation | Boundary |
| --- | --- |
| GET /students | One page of current students. Roster readers receive the permanent student ID alongside the enrolment ID. Student rows exclude birth dates and guardian records. |
| GET /erp/students/:id | Admin and ERP Admin can load a student by permanent ID, including guardian contacts, shared link counts and verification state. |
| POST /erp/students/:id | The same roles can correct a profile, create or link a guardian, update a contact, or change a relationship. The session supplies the school and actor. |

Use a fresh request UUID per intended write and reuse it only to retry the same command. Versions protect the student, shared contact and individual relationship separately. After a conflict, reload and review the current details before retrying. The audit trail records the actor and mutation without copying raw form payloads. See the [contracts](../packages/contracts/src/students.ts) and [integration checks](../tests/student-record-checks.mjs).

## Try student placement

Use the [local demo](../README.md#start) with fictional data. Open **ERP → Students** as Admin or ERP Admin. Existing admissions start pending placement.

1. Pick a student's class from the roster. Select **Create section** and enter the academic start year, that class, a name such as A, and the seat limit.
2. Choose **Assign placement** on the student's row. Pick the section. The form fills in the next roll number, one after the highest in use. Keep it or enter another unused number, then save. Refresh to verify the assignment.
3. Create a second section in the same class. Use **Edit placement** to move the student. The previous seat becomes available. A conflicting roll, full destination or stale edit leaves the previous placement intact. Refresh after another staff member's change.
4. Choose **Manage section** on the section's card, or **Edit section** when the roster shows one section. Rename it or change its seats under **Details**. Under **Students**, add everyone who is waiting for a section, move several students to another section, or remove them.
5. Check **Fees** and **Students**. The admission invoice, payment state and course stay the same. Switch schools to see a separate roster and independent sections.

Education User can inspect the roster and section availability. Accounts profiles see fee information only. An account with several roles receives their combined access. See the [role matrix](app-access.md).

## Preschool classes

Every school has Playgroup, Nursery, LKG and UKG before Class 1. They work like any other class in leads, online applications, document rules, sections, promotion, fee plans, attendance, the timetable, exams, notices, transport and the LMS. UKG is promoted to Class 1. A school that has no preschool leaves them unused: public forms show only the classes the school ticks.

- They are stored as -4 to -1, so ordering and ranges need no special case. 0 is never a class. Lists use it for a lead whose class is not known. Take names, options and the next class from `packages/contracts/src/classes.ts`, or `campus.class_title()` in SQL.
- A new grade column needs `CHECK(campus.is_class(grade))` or a foreign key to `campus.courses`.
- Imported lists also understand names such as Pre-KG, Jr. KG, KG 1 and PP2. "KG" alone could be LKG or UKG, so the lead keeps the text in its note and has no class.
- Migration `055_preschool.sql` widened assignment rules for Classes 1 to 12 to every class, because that range meant any class before.
- The four names are fixed. A school that calls them Junior KG or PP1 cannot rename them yet.

## Architecture and ownership

Keep one transactional backend. The school is the current organization boundary. Session validation, active memberships, role checks, database context and the browser API client already exist. Reuse those for ERP. The Next.js product at port 3002 also runs through the launcher. Its home derives counts and simulated balances from the authorized workspace.

| Owner | Data and change boundary |
| --- | --- |
| CRM | Leads, sales contacts and acquisition activity. The existing admission transaction locks the lead and creates an enrolment and invoice. ERP owns subsequent student and guardian corrections. |
| School ERP | Sections, seat limits and placements. Each placement references a school enrolment. A section belongs to one start year and class. The class still determines LMS access. |
| Shared platform | Sessions, scoped transactions, permissions, validation and API transport. Password, two-step and parent mobile sign-in, revocable sessions and the audit log are in the [security guide](security.md). The demo selector cannot verify a person's identity and is turned off with `TC_DEMO_SELECTOR=0`. |
| Finance | Fee plans, bills, payments and a balanced ledger in integer paise. The admission charge is imported as a bill. See the [finance guide](finance.md). |
| Online fees | Instalments, late fees, one receipt across several bills, parent payment through a Razorpay-style sandbox with signed callbacks, refunds and collection reports. See the [online fees guide](online-fees.md). |

Migration `007_academic_placements.sql` adds sections, current placements and append-only academic events. Migration `053_section_editing.sql` allows section changes and records them as events. Composite foreign keys enforce school and grade agreement. Forced row security applies to all three tables. The worker has no academic table grants. Academic activity stays separate from CRM communication history.

| API | Contract |
| --- | --- |
| GET /workspace and GET /students | Roster readers receive sections with the seats taken, and optional placement per enrolment. Absence means pending. |
| POST /erp/sections | Supply a stable UUID, starting year (2000–2100), class (1–12, or -4 to -1 for preschool), alphanumeric name (1–12 characters) and capacity (1–999). Names normalize to uppercase. Reusing a name within a school, year and class with a different ID conflicts. |
| POST /erp/sections/:id | Rename a section or change its capacity. Supply the last observed version. Capacity cannot go below the seats taken, closed enrolments included. |
| POST /erp/sections/:id/delete | Delete a section that no student was ever left in and that has no lessons, registers, marks or classwork. The academic history keeps its description. |
| POST /erp/sections/:id/students | Add, move or remove up to 200 students. All of them change or none do. New roll numbers follow the highest one, in name order. A moved student keeps a roll number that is free in the new section. A removed student returns to pending placement. |
| POST /students/:id/placement | The path identifies an enrolment. Supply sectionId, roll (1–999) and the last observed version, initially zero. Roll numbers are unique within a section. Capacity counts occupied seats independently of roll values. |

Both writes derive school and actor from the session. Retrying the latest successful request does not duplicate history. The current placement can be corrected, including its year. This is one placement per enrolment. A correction does not promote a student or create a new annual enrolment. The class and year of a section are fixed after creation.

The [pinned inventory](reference-inventory.md) records Education 322c01dc and ERPNext d2275897. Student, Program Enrollment and Student Group inform the school boundary. Sales Invoice and Payment Entry inform the planned finance boundary. This implementation uses the existing TypeScript stack. No Frappe runtime is required.

## Feature registry and delivery order

| Stage | Status | Scope and completion check |
| --- | --- | --- |
| School context and staff permissions | Implemented for demo | Both schools use scoped transactions. Replace demo identity selection before real use. |
| Secure sign-in and audit log | Tested in demo | Hashed passwords with lockout, reset by mobile code, parent mobile sign-in through a sandbox SMS adapter, revocable sessions with idle and absolute expiry, optional two-step sign-in, and an append-only audit log of sign-ins and record changes. See the [security guide](security.md). Covered by [security checks](../tests/security-checks.mjs). |
| CRM handoff | Implemented | One admission produces one enrolment, course and nominal charge even under competing requests. |
| Section setup and placement | Tested in demo | Two schools, last-seat contention, retries, transfers and role filtering passed [academic checks](../tests/academic-checks.mjs). The [browser journey](../tests/browser.mjs) covers setup, validation, assignment, filtering and mobile editing. |
| Student and guardian records | Tested in demo | Upgrade and fresh admission tests cover permanent IDs, independent CRM details, shared guardians, per-child verification and restricted reads. The browser journey covers desktop and mobile records. |
| Annual enrolment | Tested in demo | Promotion and repeat years keep the student ID, earlier placements and admission charge. Covered by [progression checks](../tests/progression-checks.mjs). |
| Organization setup | Planned | Add branch scope, fiscal calendars, academic term dates and school numbering policies. Test branch access and closed years before posting transactions. |
| Accounting and fee plans | Tested in demo | Balanced permanent journal entries, reversals, year close and class fee plans. Existing demo charges reconcile to the ledger. Covered by [finance checks](../tests/finance-checks.mjs). |
| Online fee collection | Tested in demo | Instalments, late fees, multi-bill receipts, sandbox gateway orders, webhooks, advances and refunds. Every step reconciles to the ledger. See the [online fees guide](online-fees.md). Covered by [online fee checks](../tests/online-fee-checks.mjs). |
| Collections and receipts | Tested in demo | Part payments, concessions, overpayment checks and numbered printable receipts. One payment settles one bill. |
| Daily operations | Tested in demo | Class teachers, timetable, daily attendance and student leave. See the [school day guide](school-day.md). Covered by [school day checks](../tests/school-day-checks.mjs). |
| Exams and report cards | Tested in demo | Papers, marks by section, grade scale and published report cards. See the [exam guide](exams.md). Covered by [exam checks](../tests/exam-checks.mjs). |
| Staff and payroll | Tested in demo | Staff records, attendance, leave, salaries, payslips and their accounting entries. See the [staff guide](staff.md). Covered by [staff checks](../tests/staff-checks.mjs). |
| Uniforms and books | Tested in demo | Items with sizes and prices, sales billed to a student's fees, items included in fee plans, handing over, exchanges and returns. See the [supplies guide](supplies.md#sell-uniforms-and-books). Covered by [shop checks](../tests/shop-checks.mjs). |
| Purchasing, stock and assets | Tested in demo | Suppliers, orders, bills, payments, stock and an asset register with depreciation. See the [supplies guide](supplies.md). Covered by [supply checks](../tests/supply-checks.mjs). |
| Transport, hostel and notices | Tested in demo | Routes, rooms, places, their fee bills and staff notices. See the [services guide](services.md). Covered by [service checks](../tests/service-checks.mjs). |
| Online admissions and certificates | Tested in demo | Public application form, interview slots, waitlist, offers, family answers and handoff to admission; students who leave, bonafide and transfer certificates, ID cards and CSV imports. See the [admissions guide](admissions.md). Covered by [admission checks](../tests/admission-checks.mjs). |
| Guardian access | Tested in demo | Parent and student sign-ins follow verified links. See the [portal guide](portal.md). Covered by [portal checks](../tests/portal-checks.mjs). |
| Notifications and family messages | Tested in demo | Alerts on absence, leave decisions, fees due, receipts, results, notices and staff replies, with per-school templates, a delivery log and parent opt-outs. Parents and staff write to each other about one child. See the [notifications guide](notifications.md). Covered by [notification checks](../tests/notification-checks.mjs). |
| Later modules | Deferred | Automation and GST integration each need a separate business workflow and approval. |

Keep each iteration independently testable. Update this registry when a workflow changes. The first finance milestone ends when a school can enrol a student, issue the applicable charges, record a payment, reproduce its receipt and reconcile balanced postings. That milestone is in place for the demo.

## Next migration plan

1. Applications now show possible earlier records for review (migration 022). Next: readmit a returning student under the same permanent student ID with a new enrolment.
2. Guardian accounts, password and mobile-code sign-in are in place for the demo. Turn the demo selector off, configure a live SMS sender and serve over HTTPS before real families use it.
3. Add academic periods and bind each annual enrolment to a period. Resolve pending records before enforcing the new constraint. Preserve existing placement events, invoice IDs and course progress. A returning student reuses the student key and receives a new enrolment.
4. Move the existing nominal invoice behind a school billing policy. Use one billable source key per enrolment, charge and installment. Replaying a source event must return the same invoice. Reconcile the before-and-after school totals before enabling the policy.
5. Add a general ledger with organization, fiscal period, account, document and posting lines. Require equal debit and credit totals in paise within one transaction. Use a linked reversal for corrections. Reject cross-school allocations and duplicate receipt references. Keep external payment processing disabled until reconciliation and recovery tests pass.
