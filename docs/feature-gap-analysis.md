# Feature coverage and gaps

Compared on 19 December 2026 against Frappe CRM, ERPNext, Frappe Education, Frappe HR, Frappe Learning (LMS) and Moodle 4.x/5.x, using the published feature sets of those products and this repository at branch `claude/project-thread-vpaewl` (commit d10f413 plus the uncommitted digital-learning work). No upstream code was copied. The [reference inventory](reference-inventory.md) pins the Frappe revisions used for earlier modules.

Status words: **Built** means a working, tested demo workflow exists. **Partial** means a simpler version exists. **Missing** means nothing exists yet. **In progress** means another workstream is building it now.

## 1. What CampusWeave already has

| Area | Built today | Closest upstream |
| --- | --- | --- |
| Tenancy and roles | Two isolated schools, forced row security, per-app roles (CRM, ERP, LMS, HRMS, Portal), team access screen | Frappe roles and user permissions |
| CRM and admissions | Enquiries, pipeline board, follow-ups, deals, contacts, tasks, inbox, Gmail, WhatsApp, Twilio and Exotel calls, encrypted recordings, reports, website lead capture | Frappe CRM Lead, Deal, Communication |
| Student records | Permanent student ID, guardians with per-child verification, sections, roll numbers, placements, annual enrolment, promotion and repeat | Education Student, Guardian, Program Enrollment, Student Group |
| School day | Timetable, class teachers, daily attendance (present, absent, late, half day, leave), student leave approval | Education Course Schedule, Student Attendance, Leave Application |
| Exams | Exams with papers, section marks entry, grade scale, published report cards with attendance | Education Assessment Plan, Result, Grading Scale |
| Finance | Chart of accounts, journal entries, reversals, year close, class fee plans, bills, part payments, concessions, printable receipts | ERPNext Journal Entry, Payment Entry; Education Fee Structure, Fee Schedule |
| Supplies | Suppliers, purchase orders, supplier bills, stock with moving average, counts, asset register with straight-line depreciation | ERPNext Buying, Stock, Assets |
| Services | Transport routes and places, hostel rooms and places, their fee bills, staff notices | (no direct ERPNext module) |
| HR and payroll | Staff records, staff attendance, leave types and approvals, salaries, payroll with payslips and ledger postings, self-service "My HR" | Frappe HR Employee, Attendance, Leave, Salary Slip, Payroll Entry |
| Portal | Parent and student sign-in following verified guardian links, child records, leave requests | Education portal, ERPNext portal |
| Learning | Classes from the timetable, dated lectures, units and lessons with drafts, assignments with marking, quizzes, progress per enrolment | Frappe LMS Course, Chapter, Lesson, Quiz, Assignment; Moodle course, assignment, quiz |

## 2. Being built in another workstream (do not duplicate)

The "Build modern school LMS" thread on branch `claude/project-thread-vpaewl` is adding: file uploads for lessons and submissions, live classes, class discussion, question bank and timed tests, and self-paced courses with certificates. Any new workstream that needs uploads, discussion or certificates should reuse that work after it merges.

## 3. Gaps, ranked by importance for a school ERP and LMS

Ranking considers three questions: can a real school go live without it, how many people use it every day, and does other work depend on it.

### Tier 1: blocks a real pilot

| # | Gap | Status | Why it matters | Upstream reference |
| --- | --- | --- | --- | --- |
| 1 | **Secure sign-in and identity**: real staff, parent and student login, password reset, mobile OTP for parents, session expiry, optional two-factor, login and change audit log | Partial (demo selector, sessionStorage token) | Nothing can hold real children's data without it. Every other module sits on it. | Frappe User, 2FA, Activity Log, Version; Moodle authentication plugins |
| 2 | **Online fee collection**: fee schedules with instalments and due dates, late fees, one payment across several bills, payment gateway in sandbox (Razorpay or PayU) with signed callbacks, refunds, fee reminders, parent payment in the portal, daily collection report | Partial (cash receipts against one bill) | Fee collection is the top reason Indian schools buy an ERP. Parents expect to pay online. | Education Fee Schedule, Fees; ERPNext Payment Request, Payment Entry, Dunning; Frappe Payments |
| 3 | **Notifications and family communication**: one notification centre that sends email, SMS, WhatsApp and in-app alerts on events (absence, leave decision, fee due, payment receipt, result published, notice), templates per school, delivery log, parent-teacher messaging | Partial (staff notices, CRM-only messaging) | Daily touchpoint for families. Reuses the existing WhatsApp and Gmail connectors. | Frappe Notification, Email Queue, SMS Settings; Moodle messaging and notifications |
| 4 | **Online admissions and student documents**: public application form with document uploads, application fee, entrance test or interview slot, waitlist, offer and acceptance, returning-student lookup, bulk CSV import of students and staff, printable ID card, bonafide and transfer certificates, withdrawal | Partial (staff-entered enquiries only) | Admission season is the CRM's peak. TCs and certificates are legally required paperwork. Bulk import is needed to onboard any school. | Education Student Applicant, Student Admission; Frappe Data Import, Print Format, Web Form |
| 5 | **Reports, dashboards and pagination**: role dashboards (principal, accountant, teacher), attendance and fee defaulter reports, export to Excel and PDF, paginated lists instead of full-workspace loads | Partial (CRM reports only, unpaginated data) | Management decisions and board reporting depend on it. Current full loads will not scale past a pilot. | Frappe Report Builder, Query Report, Dashboard, Number Card |

### Tier 2: expected within the first term

| # | Gap | Status | Upstream reference |
| --- | --- | --- | --- |
| 6 | **Academic terms and gradebook**: terms within the year, weighted assessment groups (unit tests, half-yearly, annual), CBSE-style co-scholastic grades, classwork marks feeding report cards, report card templates per board | Partial (one exam, equal weights) | Education Academic Term, Assessment Group, Assessment Criteria; Moodle gradebook |
| 7 | **School calendar and events**: holidays and events visible to staff and families, parent-teacher meeting slots, exam timetable publishing | Missing | Frappe Event, Holiday List; Moodle calendar |
| 8 | **Timetable operations**: teacher substitution when someone is absent, subject-wise attendance option, room booking, workload view | Partial | Education Course Schedule, Room |
| 9 | **Library**: book catalogue, copies, issue and return, due dates, fines into fees, barcode | Missing | Older Frappe Education library module |
| 10 | **HR depth**: recruitment (openings, applicants, interviews), onboarding checklists, leave policies with carry forward, salary components with formulas, PF, ESI, professional tax and TDS, expense claims, staff appraisal | Partial | Frappe HR Job Opening, Job Applicant, Interview, Appraisal, Leave Policy, Salary Structure, Expense Claim |
| 11 | **Student welfare records**: health and medical records, discipline and counselling log, achievements | Missing | Education Student Log, Student Health |

### Tier 3: valuable later

| # | Gap | Upstream reference |
| --- | --- | --- |
| 12 | Accounting depth: account tree, cost centres, budgets, bank reconciliation, GST invoices, multi-branch | ERPNext Accounts |
| 13 | Supplies depth: purchase approvals, quotations, warehouses. Selling uniforms and books to students is built, see [supplies](supplies.md) | ERPNext Buying, Stock, POS |
| 14 | Transport and campus: bus attendance, GPS tracking, vehicle maintenance, visitor and gate passes, hostel attendance and mess | ERPNext Vehicle; common school practice |
| 15 | Moodle-style learning extras not in the LMS workstream: rubrics, competencies and learning outcomes, badges, activity completion rules, at-risk analytics, SCORM and H5P, plagiarism checks | Moodle core and plugins |
| 16 | CRM depth: Outlook and IMAP, Facebook lead forms, territories, business-hour SLAs, ERPNext sync | Frappe CRM |
| 17 | Platform: Hindi and regional language UI, configurable workflows and approvals, custom fields, installable mobile app (PWA) with push, backups and restore | Frappe Translation, Workflow, Custom Field; Moodle app |
| 18 | Colleges: programmes, semesters, electives, credits | Education Program, Course Enrollment |

## 4. Recommended workstreams now

These avoid the LMS workstream's scope. Each runs on its own branch in its own git worktree so they never share a working tree.

| Workstream | Covers gaps | Depends on | Reserved migration number |
| --- | --- | --- | --- |
| A. Secure sign-in and audit log | 1 | none | 019 |
| B. Online fee collection | 2 | A for parent payment sign-in (can start with demo session) | 020 |
| C. Notifications and family messages | 3 | none; uses existing connectors | 021 |
| D. Online admissions, bulk import and certificates | 4 | uploads from the LMS workstream for documents | 022 |
| Later. Reports and pagination, academic terms and gradebook | 5, 6 | B and the LMS workstream merged | after the above |

The digital-learning work already uses migration 018. If a workstream merges after another, it renumbers its migration to the next free number before merging; applied checksums are immutable.

Every workstream follows AGENTS.md and the skills in `.agents/skills`: `frappe-analysis` to trace the upstream feature, `database-design` and `multi-tenant-security` for schema, `nestjs-development` for the API, `nextjs-development` and `ui-design-system` for screens, `accounting-validation` where money moves, `automated-testing` and `code-review` before finishing.
