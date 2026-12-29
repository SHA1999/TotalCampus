# Accounting and fee billing

Open **ERP → Fee billing** to bill a class and record what families pay. Open **ERP → Accounting** for the journal, trial balance, income and expenditure, balance sheet and chart of accounts. Use fictional data only. The app records payments. Online collection through a sandbox gateway, instalments, late fees and refunds are in the [online fees guide](online-fees.md).

## Bill a class

1. Place students in a section from **Students**. A bill goes to each student in the plan's class and academic year. Students who have already moved up to the next year are included, so a class can move up early and still be billed for the rest of this year. Students who have left are not.
2. In **Fee billing** choose **New fee plan**. Enter the class, the academic year and each charge with its income account. In a school with several [branches](schools.md#fees-and-accounts), the plan is for one branch or for all.
3. Choose **Issue bills**, name the term or month, and set the bill and due dates. Running the same term again bills only students who joined later.
4. Open a bill to record a payment or give a concession. Part payments are allowed. An amount above the balance is rejected.
5. Use **Print receipt** beside a payment. Use **Reverse** to correct a mistake. A bill can be cancelled once its payments and concessions are reversed.

A fee can include uniforms or books for each student to collect. See [selling uniforms and books](supplies.md#sell-uniforms-and-books).

The admission charges of earlier versions appear as **Admission** bills. The admission case bills new families from a fee plan. Imported students are not billed. **Fee billing** is the one page for all of them.

## Enter what families already owed

A school that starts here in the middle of its life has families with unpaid fees. In **Fee billing**, under **Bills**:

- **Add previous dues** adds one amount for one student.
- **Import previous dues** reads a CSV file with `admissionNo` and `amount` in rupees. `student`, `dueDate` and `for` may be added. When `student` is filled, the name must match the number. Nothing is saved while any row has a mistake.

**Balance as on** is the day the amounts were true, normally the first day of the financial year. **Was due on** can be earlier, so the dues show their real age. A student can have several, each with a different name.

The dues become ordinary bills. They are collected, paid online, reminded and reported like any other. They are credited to the General fund (3000) and not to income, because they were earned before. To correct one, cancel the bill and add it again. If a journal entry already put these amounts in the accounts, reverse that entry first. Money that families had paid in advance is not covered.

What the school owed its suppliers is entered under [Purchasing](supplies.md#enter-what-the-school-already-owed).

## Keep the accounts

- **New journal entry** records income and spending that does not come from a fee bill. Debits and credits must match.
- Posted entries cannot be edited or deleted. A reversal posts the opposite entry on today's date and links to the original.
- In **Journal**, search by entry number or details and pick an account. Each entry shows who posted it.
- **From** and **To** limit the journal, trial balance, income and expenditure, and balance sheet to days inside the chosen financial year. What came before the first day is in the opening balance. The balance sheet is at the last day.
- Choose an account in any report to see its entries for the same days.
- In a school with several [branches](schools.md#fees-and-accounts), each line of a journal entry has a branch or is Shared. The journal can show one branch, and income and expenditure shows them side by side.
- Financial years run from 1 April to 31 March. Entries can be dated in the current or previous year, never in the future.
- **Close year** appears for a past year with open records. It moves the year's result into the General fund and blocks later entries in that year. Earlier years must be closed first. There is no reopening.
- Fees receivable (1200) changes only through fee bills, payments and concessions, so it always equals the unpaid bills.
- Supplier bills, stock and assets post their own entries. See the [supplies guide](supplies.md). Manual journals cannot use their accounts.

| Event                                   | Debit                                  | Credit                                   | Voucher |
| --------------------------------------- | -------------------------------------- | ---------------------------------------- | ------- |
| Fee bill                                | Fees receivable                        | Income account of each charge            | FB      |
| Previous dues of a family               | Fees receivable                        | General fund                             | FB      |
| Payment in cash                         | Cash in hand                           | Fees receivable                          | RC      |
| Payment by UPI, bank transfer or cheque | Bank account                           | Fees receivable                          | RC      |
| Concession                              | Fee concessions                        | Fees receivable                          | CN      |
| Journal entry                           | As entered                             | As entered                               | JV      |
| Reversal or cancellation                | Opposite of the original               | Opposite of the original                 | RV      |
| Year close                              | Income, and General fund for a deficit | Expenses, and General fund for a surplus | CL      |

Voucher numbers run in sequence for each school, type and financial year, for example `RC/2026-27/0001`.

## Roles

Admin, ERP Admin and Accounts Manager can post. Accounts User can read. Other roles have no access, and the database enforces the same rule. CRM staff who confirm an admission raise its charge without gaining any access to the ledger.

## Chart of accounts and payroll months

- **Accounting → Accounts** groups the accounts into what the school has, what it owes, funds, income and expenses, with a total for each group. What it has and owes is counted to today, or to the end of a past year. Income and expenses are for the chosen year.
- Accounts without entries are hidden. **Show more accounts without entries** lists them. A new account shows at once. People limited to a branch see every account without amounts.
- **Accounting → Payroll** says which month waits to be posted or paid, and compares each month's salaries with the month before.

## Implementation

### GST

- A school that enters its GST number under **School profile** can give a rate to each charge in a fee plan, each uniform or book, and each bus route or room. Rates on offer are 0, 5 and 18%.
- Prices include the tax, so a rate never changes what a family pays. Without a GST number no tax is taken out, whatever the rates say.
- The tax inside an amount is `amount × rate ÷ (100 + rate)`, split in equal halves of CGST and SGST. The bill credits it to account 2400 GST payable, and the rest to income. A cancelled bill reverses both.
- **Print bill** gives a tax invoice when the bill has GST in it. **Collections** adds up taxable amount, CGST and SGST by rate for the chosen dates.
- Not covered: GST paid on purchases, HSN and SAC codes, IGST, and credit notes. A concession does not lower the tax. Ask an accountant which fees are exempt.

Migration `107_previous_dues.sql` adds previous dues and `campus.moved_up()`, which lists the enrolments that closed because a student moved up or repeats. Previous dues are fee bills whose service is `Previous`. Code is in `packages/domain/src/previousDues.ts` and checks are in [previous-dues-checks.mjs](../tests/previous-dues-checks.mjs).

Migration `065_school_rules.sql` adds the rates. Migration `010_accounting.sql` adds the tables, imports existing admission charges and receipts, and gives every school a starting chart of accounts. Amounts are integer paise.

| Boundary                            | Where it is enforced                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| Balanced entries                    | Deferred database trigger at commit, plus a check in the domain                             |
| Posted entries are permanent        | No update or delete grants. Lines can join an entry only in the transaction that created it |
| One school at a time                | Composite keys and forced row security on every table                                       |
| Closed years                        | Database trigger on new entries                                                             |
| No double posting                   | A request UUID with a payload hash. The same request returns the same result                |
| No overpayment                      | A per-school lock covers the balance check and the posting                                  |
| One bill per student, plan and term | Partial unique index that ignores cancelled bills                                           |

Code lives in `packages/domain/src/{ledger,accounting,billing}.ts`, `packages/contracts/src/finance.ts`, `apps/api/src/finance.controller.ts` and `apps/erp/src/features/{billing,accounting}`. Shared form and report helpers are in `packages/workspace/src/features/forms`. Checks are in [finance-checks.mjs](../tests/finance-checks.mjs) and [finance-browser.mjs](../tests/finance-browser.mjs).

| API under `/erp`                                                      | Purpose                               |
| --------------------------------------------------------------------- | ------------------------------------- |
| GET `ledger?year=&from=&to=`                                          | Account balances for a financial year |
| GET `journal?year=&account=&q=&from=&to=&page=`                       | Entries, with optional filters        |
| POST `journal`, `journal/:id/reverse`                                 | Post or reverse a manual entry        |
| POST `accounts`                                                       | Add, rename or turn off an account    |
| POST `fiscal-years/:year/close`                                       | Close a past year                     |
| GET `billing?q=&status=&page=`, `bills/:id`                           | Plans, totals, ageing and bills       |
| POST `fee-plans`, `fee-plans/:id`, `fee-plans/:id/issue`              | Create, archive or bill a plan        |
| POST `previous-dues`                                                  | Add what a student owed before        |
| POST `bills/:id/payments`, `bills/:id/cancel`, `payments/:id/reverse` | Settle or correct a bill              |

## Reference and differences

The workflow was compared with record definitions in [ERPNext 8c6e8065](https://github.com/frappe/erpnext/tree/8c6e80651d9d1a312ae61e6b6a18d40948a0b6ed/erpnext/accounts/doctype) (Account, Fiscal Year, Journal Entry, GL Entry, Payment Entry, Period Closing Voucher) and [Education e02f404c](https://github.com/frappe/education/tree/e02f404c9c911a49a334ce50f0af7e801dc8524f/education/education/doctype) (Fee Structure, Fee Schedule). Their controllers and a running copy were not checked. No upstream code is used.

| Here                                                                    | Frappe apps                                      |
| ----------------------------------------------------------------------- | ------------------------------------------------ |
| Flat list of accounts                                                   | Account tree with groups                         |
| One receipt can settle several bills. See [online fees](online-fees.md) | One payment can be split across several invoices |
| Concession entered on a bill                                            | Pricing rules and student categories             |
| Rupees only                                                             | Multiple currencies                              |

## Decisions for the school's accountant

- The chart of accounts, and whether concessions should show as an expense or reduce income.
- Whether fee income should be spread over the term. It is recognised in full on the bill date.
- TDS is not built. Late fees and refunds of online payments are in [online fees](online-fees.md).
- Voucher numbering and receipt wording before any real use.
