# What one school can try

> Start at **My apps → CRM → Admissions**. See [app access](app-access.md) for current roles, sample pages and remaining gaps.

> This document describes the initial admissions milestone. See the [CRM release guide](crm.md) for later changes to roles, communications, assignments and reports.

The working demo uses fictional Maple Grove and Cedar Heights administrators. Both can be selected freely. These accounts exercise school boundaries in the API and database. They do not verify who is using the browser. A school must never use this environment for real records.

## Trace one admission

| Staff action | What the application does | Boundary or policy still to decide |
| --- | --- | --- |
| Add an enquiry | Stores a student, guardian, mobile, class, source, date and note. A repeated ID with different data triggers a conflict. | Playgroup, Nursery, LKG, UKG and Classes 1–12. No interest in multiple years. Families can apply online and check progress; documents are listed by name only. |
| Follow up | Sorts open enquiries by date in India. The counter includes today and overdue items. Board cards open the same editor as list rows. | Staff can change between open stages and admit directly. Online applications add interview slots, a waitlist and offers; see [admissions](admissions.md). |
| Confirm admission | Locks the enquiry, checks the submitted version, clears the follow-up, creates a class enrolment and one ₹2,500 fee, and records an event in the same transaction. | The price is illustrative. Admission numbers use a shared sequence. A production school needs its own numbering policy. |
| [Place a student](erp.md) | An administrator selects a section in the admitted class and assigns a roll. The school can limit seats and change placements. | Placement follows admission. A full section blocks assignment while the enrolment, fee and course remain active. |
| View students | Uses the permanent student name for the roster, fee and course views. Admin and ERP Admin can correct the student profile and manage guardian relationships. | Each admission creates a separate student. Returning-student matching, annual progression and family sign-in are still planned. |
| Record payment | The Fees screen settles the remaining admission charge in cash and posts it to the ledger. The worker adds one activity entry. [Fee billing](finance.md) covers class bills, part payments, concessions and receipts. | No money moves. Online payment runs in a sandbox, see [online fees](online-fees.md). No taxes. |
| Open a lesson | Class placement determines access. One worked maths example and question are selected by grade band. The server marks the answer. Only a correct answer saves completion. | Staff can simulate a learner. No student credentials, teacher authoring, deadlines, proctoring or school marks. |
| Change schools | Fetches a new demo session and clears the old filters. The server sets school and actor inside every application transaction. | Password, two-step and parent mobile sign-in exist (see [security](security.md)). Turn the public demo selector off with `TC_DEMO_SELECTOR=0` and add school-host verification before any deployment. |

## Relevant Frappe concepts

See the [pinned source inventory](reference-inventory.md) for the definitions and controller names. No Frappe services are running in this prototype.

| Reference | Product decision |
| --- | --- |
| CRM Lead and CRM Deal | Track the family's application as a single enquiry until admission. Keep acquisition source, status, follow-up and recent activity. Evaluate duplicates, allocation, email and telephony separately. |
| Education Student Applicant, Student, Guardian and Program Enrollment | Start with a class placement. Design academic year, student and household separately before allowing readmission. Never deduplicate people solely by mobile number. |
| Education Fee Schedule and ERPNext Sales Invoice and Payment Entry | Validate the handoff from admission to fees using one nominal amount. Choose whether the school needs an accounting export, an ERPNext connector or a full ledger before estimating finance delivery. |
| LMS Course, LMS Enrollment and LMS Batch Enrollment | Infer access from the enrolment for the demo. Production needs an explicit student identity, course versions, teacher allocation and revocation on transfer. |

## Recommended development order

1. **Staff sign-in and permissions.** Use an authenticated session, verified school membership, scoped staff roles and a school switch restricted to active memberships. Test a removed member, a clerk who cannot mark a lesson and a teacher who cannot post a payment. Replace full-workspace reads with paged, role-specific responses.
2. **Student records and admissions.** Separate the permanent student ID, guardian links, academic year, class, section and enrolment. Test two siblings with one phone, duplicate imports, last-seat contention and a returning student. Include waitlist, withdrawal and audit history.
3. **Finance.** Agree the school fee structure and ledger boundary. Implement instalments, concessions, payment orders and signed gateway callbacks in a sandbox. Reconcile duplicates, refunds and daily totals before using real money.
4. **Learning and teaching.** The first version is in the [learning guide](learning.md). The original goal: add a real learner session, content ownership, publication, roster changes, attempts and assignment feedback. Test that leaving a class revokes access and history survives. Keep official exam results separate.
5. **Pilot preparation.** Rehearse a synthetic import and single-school restore. Test attendance peaks and reporting load, document backup and deletion policies, review children's data obligations for India and confirm operational support.

## Running future cloud sessions

A task can continue while the user is away for the duration of its cloud run. This repository contains no timer or always-on development service. For each new session, begin with the current Git branch, README and a single acceptance goal. The first goal above is the recommended next one. Use synthetic data, run `pnpm verify`, and save a commit with the scope, validation result and remaining limitations. Only the tracked source and project instructions are portable. Database contents and credentials stay with the local workspace.
