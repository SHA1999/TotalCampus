# Staff, leave and payroll

Open **HRMS**. Use fictional data only. Do not enter real bank or tax numbers in a test school. There is no field for Aadhaar, on purpose.

## Set up

1. In **Staff**, add each person with a staff number, role, department and joining date. Category, employment type, manager, work contact and probation dates are optional. In a school with several branches, choose the branch where they work, or the whole school.
2. Link a sign-in if the person should see their own record. They also need the **Employee** role in Team access.
3. In **Staff leave → Types**, check the yearly allowances. Every school starts with 12 days of casual leave, 10 of sick leave and unpaid leave with no limit.
4. In **Payroll → Salaries**, set monthly earnings and deductions and the month they start. A new salary starts in a later month and keeps the old one for earlier months.

5. Open a person by name to see the **profile**. **Edit personal details** holds the date of birth, gender, blood group, marital status, personal contact, addresses and up to two emergency contacts. **Bank and tax numbers** holds the account holder, bank account, IFSC, PAN, UAN and ESI number; see [below](#bank-and-tax-numbers). Qualifications, documents, promotions and ID cards are described under [Career and documents](#career-and-documents).

A role or department that is already in use keeps its first spelling, so "maths" joins **Maths**. **Import staff** accepts category, employment, branch, workPhone and workEmail as extra columns.

Working days and holidays come from **ERP → Timetable → School day**.

## Every day

- **Staff attendance:** mark everyone Present, Late, Absent or Half day. Late counts as a full day at work and costs no pay. Two branches can mark the same day without stopping each other. Full-day approved leave is filled in. Each save keeps the earlier version. There is no screen for this history yet.
- **Staff leave:** HR records a request, or the person asks in **My HR**. An approver approves or rejects it. Only a school administrator can decide their own leave.

Leave counts working days from April to March. Pending requests use the balance too. There is no carry forward, encashment or part-year allowance.

The **HRMS** home page opens with four figures for HR: people at work today and how many are still to mark, staff, people on leave today, and the last payroll. The payroll figure shows only to people who manage payroll. Below them it lists what waits: attendance that is not complete today, leave to decide, probations that end within 30 days, contracts and documents to renew, people without a salary and profiles with something missing.

## When someone leaves

Enter their last day in **Staff**. From the next day the worker turns off the linked sign-in, within a minute after midnight. A last day in the past turns it off at once. A person who is also a parent or a student here keeps that part. The first administrator account of a school (`staff-<school>`) is never turned off. It happens once for each last day, so an administrator can turn the sign-in on again in Team access.

## Reports

**Staff reports** (`/hrms/reports`) works out each report when it is opened.

| Report | Shows |
| --- | --- |
| Staff strength | Staff by department, category, employment type and branch, and students for each teacher |
| Attendance register | Each day of a month for each person |
| Absence and lateness | Absent days, half days, late arrivals and leave in a month |
| Leave balances | Taken and left for each type of leave in a year from April to March |
| Joiners and leavers | People who joined or left in a year, and the attrition rate: leavers divided by the average of the staff at the start and the end |
| Probation | Everyone with an end of probation and no confirmation date |
| Teacher workload | Periods a week, sections, subjects and classes led, from this year's timetable |
| Contracts and documents | What has expired or ends within 90 days, and contract staff without a current contract |
| Salary register | Every payslip line of a month with totals |
| Payroll comparison | Net pay against the month before, and why it changed |
| Salary cost | Pay by department and branch |

The last four are for HR managers. A month that is not final shows what payroll would be now and says so. Payslips made before migration 102 do not hold a department or branch, so those reports use the person's current one. A school administrator can download a report as CSV, which is written in the audit log.

## Every month

1. In **HRMS → Payroll**, choose the month and check the draft. People without a salary are listed and left out.
2. **Finalise payroll** fixes the payslips. Later changes to attendance, leave or salaries do not alter them.
3. In **ERP → Accounting → Payroll**, accounts posts the month and then records the payment. This records a payment made elsewhere. It does not send money.
4. To correct a month, accounts reverses the payment and the payroll, HR cancels it, and then HR finalises it again.

## How pay is worked out

- Each earning is multiplied by days paid and divided by the calendar days in the month, then rounded to the nearest paisa.
- An absence costs a day and a half day costs half, unless approved paid leave covers it. Unpaid leave costs the days taken.
- Days before joining or after leaving are not paid. Weekly days off and holidays are paid.
- A working day without a mark or leave counts as worked. The draft shows how many there are.
- Deductions are fixed amounts and are not reduced. Payroll cannot be finalised if they exceed someone's pay. They are skipped when nothing was earned.

PF, ESI, professional tax and TDS are **not calculated**. Enter the amounts you have worked out. Employer contributions, arrears, bonuses, loans, bank files and statutory returns are not included. Have an accountant check these rules before using them for real pay.

## Accounting entries

| Step | Debit | Credit |
| --- | --- | --- |
| Post payroll (PR) | 5000 Salaries | 2100 Statutory dues for all deductions, 2200 Salaries payable |
| Record payment (PY) | 2200 Salaries payable | 1000 Cash or 1010 Bank |

In a school with several branches, each branch is charged for its own staff. See [branches](schools.md#fees-and-accounts).

If a deduction is not a statutory due, such as an advance, move it with a journal entry. Manual journals cannot use 2200, so it always matches payroll.

## Roles

| Role | Access |
| --- | --- |
| Admin, HR Manager | Staff records with personal details and bank and tax numbers, reports, leave, attendance, salaries and payroll. HR Managers cannot post to accounts |
| HR User | Read staff, mark attendance, record leave requests and read the reports without pay. No personal details, no bank or tax numbers and no pay |
| Leave Approver | Read and decide staff leave |
| Employee | Their own leave, attendance, payslips and details, read only, with bank and tax numbers masked |
| ERP Admin, Accounts Manager | Payroll totals for each month, posting and payment. No payslips |
| Accounts User | Read payroll totals |

HR staff who are limited to branches in Team access see the people of those branches only, in every screen and report. People who work for the whole school, such as a principal, stay with HR staff who have no limit. A payroll covers every branch, so somebody with a limit can set salaries for their own people and cannot finalise or cancel a payroll.

The audit log says which personal details changed, and never what they were or are.

The database enforces the same boundaries. With one person on the payroll, the monthly total is that person's salary, so accounts can work it out.

## Career and documents

- **Qualifications and experience** holds the subjects a person can teach, their qualifications and their earlier jobs. Teaching experience is worked out from the earlier teaching jobs and, for people in the Teaching category, the time here. Days that belong to two jobs count once. HR User can read all this.
- **Documents and contracts** holds contracts, certificates and other papers with their dates and one file each: PDF, JPG or PNG up to 5 MB. The dates can be saved without a file. Only Admin and HR Manager see them, and the person sees those marked **can open it in My HR**. Each time HR opens a file, the audit log gets a **Viewed** entry.
- **Reminders:** from 30 days before the end, and until it is renewed, a document is listed on the HRMS home page for HR managers and marked on the profile. No email or message is sent. **Renew** adds the new one and ends the reminders for the old one, which stays in the list. Documents of people who have left are not listed.
- **Promote or transfer** changes the role, department, branch or manager from a day up to today and keeps what it was before. Use **Edit work details** only to correct a mistake, because that leaves no history here. Pay does not change by itself. Removing an entry leaves the staff record as it is.
- **ID cards** prints the people in the list, or one person from the profile, in the size of a bank card. Blood group and emergency phone come from the personal details.

Removing a document deletes its file from [object storage](object-storage.md). Files are encrypted like other private files.

## Bank and tax numbers

- Only Admin and HR Manager can add, change or open them, and only for people of their branches. The person sees their own under **My HR**, masked. HR User and accounts staff see nothing.
- Screens show the last four characters. **Show numbers** and **Edit numbers** load them in full, and each time is written in the audit log as **Viewed** with who looked and at whose record. A look that cannot be logged fails.
- The audit log says which numbers were added, changed or removed, and never what they were or are.
- PAN, UAN and ESI number belong to one person in the school. Another staff member's number is refused, also when they work at another branch. Two people can be paid into one bank account; **Show numbers** says so.
- The formats are checked: 9 to 18 digits typed twice for the account, 11 characters for the IFSC, a PAN whose fourth letter is P, 12 digits for the UAN and 10 for the ESI number. Whether a number exists or belongs to the person is not checked.
- The HRMS home page counts people who have a salary and no bank account.
- The numbers are not on payslips, in reports or in CSV downloads, and **Import staff** does not read them.

The API encrypts them together with AES-256-GCM before they reach the database, with `media.key`, tied to the school and the person. The database holds a keyed fingerprint of each number to find one that is used twice. **Without `media.key` the numbers cannot be opened again**, so back it up separately from the database. There is no tool to rotate it.

## Implementation

Migration `013_staff.sql` adds the tables and account 2200. It stops with a message if a school already uses that code or the name Salaries payable. It also makes 2100 and 5000 active accounts that cannot be turned off.

Code is in `packages/domain/src/{staff,payroll}.ts`, `packages/contracts/src/staff.ts`, `apps/api/src/staff.controller.ts`, `apps/hrms/src/features` and `apps/erp/src/features/accounting/PayrollView.tsx`. Checks are in [staff-checks.mjs](../tests/staff-checks.mjs) and [staff-browser.mjs](../tests/staff-browser.mjs).

Migration `102_staff_profiles.sql` adds the work fields, `campus.employee_details`, the branch rules, `campus.close_leavers()` and the Late mark. Existing staff get the only branch of the school, or the one branch of their sign-in; check the rest in a school with several branches. Anyone whose last day had passed loses their sign-in when the worker first runs after the update. Reports are in `packages/domain/src/staffReports`, and the checks in [staff-profile-checks.mjs](../tests/staff-profile-checks.mjs).

Migration `103_staff_pay_details.sql` adds `campus.employee_pay_details` with its audit trigger, and the functions that log a look and find a number used twice. The code is in `packages/domain/src/payDetails.ts`.

Migration `104_staff_records.sql` adds `campus.employee_background`, `employee_documents` and `employee_moves`. The code is in `packages/domain/src/staffRecords.ts`, and the checks in [staff-record-checks.mjs](../tests/staff-record-checks.mjs).

Not built: bank transfer files, statutory payroll and returns, and reminders by email.

## Reference and differences

Compared with the record definitions for Leave Type, Leave Application, Attendance, Salary Structure, Salary Slip and Payroll Entry in [Frappe HR b8067cd7](https://github.com/frappe/hrms/tree/b8067cd75d514fc4e6f362cbd1998990b79d7eba). Their controllers and a running copy were not checked. No upstream code is used.

| Here | Frappe HR |
| --- | --- |
| One yearly allowance for each type of leave | Leave allocations, policies, carry forward and earned leave |
| Fixed monthly amounts | Components with formulas, conditions and tax slabs |
| HR finalises, and accounts posts separately | Payroll Entry creates and submits slips and the accounting entry |
