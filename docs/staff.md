# Staff, leave and payroll

Open **HRMS**. Use fictional data only. Do not enter real bank, tax or identity numbers; there are no fields for them.

## Set up

1. In **Staff**, add each person with a staff number, role, department and joining date. Add a last day when someone leaves.
2. Link a sign-in if the person should see their own record. They also need the **Employee** role in Team access.
3. In **Staff leave → Types**, check the yearly allowances. Every school starts with 12 days of casual leave, 10 of sick leave and unpaid leave with no limit.
4. In **Payroll → Salaries**, set monthly earnings and deductions and the month they start. A new salary starts in a later month and keeps the old one for earlier months.

Working days and holidays come from **ERP → Timetable → School day**.

## Every day

- **Staff attendance:** mark everyone Present, Absent or Half day. Full-day approved leave is filled in. Each save keeps the earlier version. There is no screen for this history yet.
- **Staff leave:** HR records a request, or the person asks in **My HR**. An approver approves or rejects it. Only a school administrator can decide their own leave.

Leave counts working days from April to March. Pending requests use the balance too. There is no carry forward, encashment or part-year allowance.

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

If a deduction is not a statutory due, such as an advance, move it with a journal entry. Manual journals cannot use 2200, so it always matches payroll.

## Roles

| Role | Access |
| --- | --- |
| Admin, HR Manager | Staff records, leave, attendance, salaries and payroll. HR Managers cannot post to accounts |
| HR User | Read staff, mark attendance and record leave requests. No pay |
| Leave Approver | Read and decide staff leave |
| Employee | Their own leave, attendance and payslips |
| ERP Admin, Accounts Manager | Payroll totals for each month, posting and payment. No payslips |
| Accounts User | Read payroll totals |

The database enforces the same boundaries. With one person on the payroll, the monthly total is that person's salary, so accounts can work it out.

## Implementation

Migration `013_staff.sql` adds the tables and account 2200. It stops with a message if a school already uses that code or the name Salaries payable. It also makes 2100 and 5000 active accounts that cannot be turned off.

Code is in `packages/domain/src/{staff,payroll}.ts`, `packages/contracts/src/staff.ts`, `apps/api/src/staff.controller.ts`, `apps/hrms/src/features` and `apps/erp/src/features/accounting/PayrollView.tsx`. Checks are in [staff-checks.mjs](../tests/staff-checks.mjs) and [staff-browser.mjs](../tests/staff-browser.mjs).

## Reference and differences

Compared with the record definitions for Leave Type, Leave Application, Attendance, Salary Structure, Salary Slip and Payroll Entry in [Frappe HR b8067cd7](https://github.com/frappe/hrms/tree/b8067cd75d514fc4e6f362cbd1998990b79d7eba). Their controllers and a running copy were not checked. No upstream code is used.

| Here | Frappe HR |
| --- | --- |
| One yearly allowance for each type of leave | Leave allocations, policies, carry forward and earned leave |
| Fixed monthly amounts | Components with formulas, conditions and tax slabs |
| HR finalises, and accounts posts separately | Payroll Entry creates and submits slips and the accounting entry |
