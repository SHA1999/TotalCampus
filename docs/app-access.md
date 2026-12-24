# App access and school roles

Open **My apps** at `/`. Choose **Team access → New member**, enter fictional credentials, choose one or more roles, and save. Sign out, then sign in as `login@school`, for example `asha@maple`. [Keycloak](keycloak.md) asks for a new password the first time. Each role here is also a Keycloak role, and both sides must allow access. In `pnpm dev:local` the school menu signs in as the member instead, and its demo selector gives anyone on loopback a school admin session, so it cannot establish a secure identity.

## Authority

Each account belongs to a school. There is no cross-school administrator in the product. The bootstrap administrator and the current user are protected against edits through the staff command. Only a school administrator can grant roles, create or disable accounts and reset passwords. An app admin cannot promote themselves. Changes increment the membership revision, so the next API request with an old token fails. Sign-in returns to the page that was asked for. The browser holds only an HttpOnly cookie, and signing out ends every app. The built-in sign-in of `pnpm dev:local` keeps its bearer token in sessionStorage, where scripts on that origin can read it, so it is for local use only.

[Framework permissions](https://docs.frappe.io/framework/user/en/basics/users-and-permissions) combine multiple roles, document permissions and user restrictions. [ERPNext user management](https://docs.frappe.io/erpnext/adding-users) distinguishes system administration from operational roles. CampusWeave applies the same principle inside one school. Grants combine across apps. Within CRM, choose one operational level per account for clarity. CRM User plus Viewer retains the owner restriction. A Manager or Admin grant removes it. Contractor adds a separate task-only view when there is no broader CRM grant.

| Area | Assignable role | Effective access |
| --- | --- | --- |
| School | School admin (Admin) | CRM, ERP, LMS, HRMS and Team access at this school |
| CRM | CRM Admin | Manager capabilities plus settings, connector sync, export, [lead download](lead-import.md) and file deletion |
| CRM | CRM Manager | School-wide enquiries, admissions, communications, files, deals, tasks, contacts and reports. Can [upload lists of leads](lead-import.md) |
| CRM | CRM User | Own contacts and linked enquiries, deals, tasks, files, interactions and admission onboarding cases. Shared organisations and templates. New enquiries belong to the creator. Can admit a student and trigger the normal invoice and course assignment |
| CRM | CRM Viewer (Viewer) | School-wide read access to CRM records and reports, excluding media, settings and mutations |
| CRM | CRM Contractor | Only assigned task titles, due dates and completion states. No contact list or mutations |
| ERP | ERP Admin | Manage student profiles, guardian contacts and per-child verification, create sections, set placements and rolls, view fees and record simulated receipts |
| ERP | Education User | Read enrolled student names and IDs, courses, sections, placements and the timetable. As a class teacher, mark attendance, decide leave and enter exam marks for that section. A subject teacher in the timetable can enter that subject's marks. Private student details and guardian contacts require an administrator role |
| ERP | Accounts Manager | Fee list, fee plans, bills, payments, journal entries, year close, uniforms and books, purchasing, stock and assets. Read transport and hostel places and issue their bills |
| ERP | Accounts User | Read fees, bills, uniforms and books, accounts, purchasing, stock and assets |
| ERP | Driver | Their own bus routes in the phone app: stops, how many students get on at each, and starting and finishing trips. No names, no website and no other records |
| LMS | Moderator, Batch Evaluator | Learning roster, lesson previews and recording demo completion. A Moderator runs every class and course. A Batch Evaluator marks every class |
| LMS | Course Creator | Learning roster, lesson previews, and lessons and courses for every class |
| LMS | LMS Student | Sample catalogue only. No staff roster or personal records |
| HRMS | HR Manager | Staff records, attendance, leave, salaries and payroll. Accounts posts and pays payroll |
| HRMS | HR User | Read staff, mark attendance and record leave requests |
| HRMS | Leave Approver | Read and decide staff leave, except their own |
| HRMS | Employee | Their own leave, attendance and payslips, once HR links their sign-in |
| Portal | Parent | Students whose guardian link is verified, and leave requests for them. See the [portal guide](portal.md) |
| Portal | Student | Read their own record |

HRMS works with the records described in the [staff guide](staff.md). LMS examples sit alongside the existing working enrolment, demo fee and lesson flows. Education User, ERP Admin, Parent and Student also open LMS for their own classes. See the [learning guide](learning.md). A role that grants only sample content never needs school records for that content.

## Frappe references and local choices

The [source inventory](reference-inventory.md) pins the discovery baseline for Framework e3c5247f, CRM 77a694a4, Education 322c01dc, ERPNext d2275897, LMS 85fd526c and HRMS 89e50d1d. The following mapping uses published documentation and upstream definitions. It is a local policy, without a Frappe runtime or a claim of full DocType parity.

- [CRM team roles](https://docs.frappe.io/crm/inviting-your-team) describe Admin, Manager and Sales User. CRM User corresponds to Sales User. CRM Viewer and Contractor are local restrictions. The legacy Counsellor maps to CRM Manager when edited. Assign a contact to a CRM User before expecting its thread to appear. Assign a task directly to a contractor for a limited handoff.
- [ERPNext Payment Entry](https://github.com/frappe/erpnext/blob/develop/erpnext/accounts/doctype/payment_entry/payment_entry.json) informs the accounts roles. ERP Admin, the roster scope and manager-only receipt rule are school decisions. Admission still creates a single ₹2,500 simulated invoice and a class course in one transaction.
- [Learning roles](https://docs.frappe.io/learning/roles) distinguish Moderator, Course Creator, Batch Evaluator and LMS Student. The demo maps these to available preview and completion actions only.
- [Frappe HR Employee](https://docs.frappe.io/hr/employee) distinguishes HR Manager, HR User, employees and individual approvers. Our previews model these audiences. An actual approval would require checking the employee’s designated approver.

## Implementation and upgrade

The shell owns paths, navigation, pending transitions, themes and the session. The domain computes permissions from the active membership on the server. The workspace omits unrelated enquiries, contacts, directory entries, fee fields, progress and enquiry links. Data remains unpaginated within each authorised scope. Next pages contain no protected records. Each app server answers a page outside the person's roles with status 403 and an access message, and API handlers check the operation separately.

Migration 005 adds nullable profiles to existing school memberships. Legacy rows fall back to access_role. The save function derives the old CRM write tier for existing SQL policies and worker checks. Restrictive policies limit assigned CRM records. School isolation continues to use transaction-local context and forced row security. The database role is shared across API requests, so domain checks remain essential. Apply during a quiet window because ALTER TABLE takes a table lock and the staff function signature changes. Deploy API and database together. Recover a failed migration by rolling back its transaction, and repair an applied version with a forward migration.

Migration 040 links a verified Keycloak issuer and subject to a membership and opens the same session boundary. School subscription entitlements and independently deployed frontends remain future work.
