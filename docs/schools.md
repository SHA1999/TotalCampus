# Schools and school codes

One installation holds any number of schools. Each school has a permanent ID, such as `maple`, which is part of usernames and web addresses, and a code, such as `MAPLE`, which families type in the [phone app](mobile-app.md). Row security keeps the records of schools apart.

## Add a school

The team that runs CampusWeave adds schools on a screen in the [owner portal](platform.md). The command below does the same from the server.

```
pnpm school add --id green --name "Green Valley School" --admin "Meera Iyer"
pnpm school add --id green --name "Green Valley School" --admin "Meera Iyer" --code GVS2027
```

This creates the school, its code, its classes and default settings, and one administrator, `staff-green`. If any part fails, nothing is kept. With Keycloak it also creates the administrator's account. The first password is in the file that the command names. Hand it over in person. For a demo started with `pnpm dev:local`, add `--local`.

| Command                                                                                    | What it does                                                        |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `pnpm school list`                                                                         | Every school with its codes                                         |
| `pnpm school code --id green --code GVS2028`                                               | Another code for a school. The old one keeps working                |
| `pnpm school drop-code --code GVS2027`                                                     | Stops a code. Phones that already chose the school are not affected |
| `pnpm school server --code OAKS --name "Oaks School" --server https://campus.oaks.example` | A code for a school with a server of its own                        |

A code has 4 to 10 letters or numbers. It is not a secret and gives no access. It only finds the school.

## Branches

A school can have several branches, or campuses, under one account. Each school starts with one, called **Main branch**. While there is only one, no screen asks for a branch.

An administrator adds and renames branches on **My apps → Branches** (`/access/branches`). From the second branch on:

- Every class section belongs to one branch for good. Two branches can each have a 5 A, shown as **A, Kondapur**.
- A lead has a branch, or waits as not decided. The public enquiry and application forms ask families to choose. The walk-in desk always asks.
- An admission case takes the branch of its lead. The branch must be known before the case is approved. Choosing a section of another branch moves the case there.
- A student is at the branch of their section. Moving them to a section elsewhere moves them. Before placement they are at the branch of their admission.
- An uploaded student list needs a `branch` column with the name of the branch.
- Leads and Students can be filtered by branch.
- Each branch has its own place on the map. A bus route and a notice can be for one branch. See [transport and notices](services.md).
- Parents with children at two branches see the branch next to each child.

The first branch cannot be closed. Another branch can be closed once it has no current students. It then keeps its records and takes no new ones.

### Who sees which branch

Staff see every branch until an administrator limits them. **Team access** has a **Branches** list on each person once the school has several. Tick the branches where they work. With none ticked they see all of them. School admins always see the whole school.

Somebody who is limited:

- Sees the leads, admission cases, applications, students, sections, attendance, marks, messages and bills of their branches only. A lead whose branch is not decided is open to everyone, so nobody misses it.
- Cannot add to or move records to another branch. A new lead or section of theirs goes to their branch when they have only one.
- Is told when a family at the desk already has a lead at another branch, and who has it. They cannot open that lead.
- In HRMS, sees only the staff of their branches. See [staff](staff.md#roles).

A lead always belongs to somebody who can open it. Automatic assignment skips people who work elsewhere. When a lead moves to another branch, or a person's branches change, open leads they can no longer see go to the next person who can.

### Fees and accounts

A fee plan is for one branch or for all of them. A plan for one branch takes the place of a plan with the same name, class and year for all branches, so nobody is billed twice. The admission fee comes from the branch's own admission plan when there is one. When the branch of a case changes before the family pays, the fee is worked out again.

There is one set of books, and every line in it belongs to a branch or is **Shared** by the whole school.

| What | Its branch |
| --- | --- |
| Fee bill, payment, concession, refund, uniform and book sale | Where the student was when the bill was made. It stays there when the student moves |
| Advance of an admission | The branch of the case |
| Salary | The branch of the staff member. Somebody who works everywhere is Shared |
| Order, supplier bill, owned asset, stock issue and count, journal line | Somebody chooses a branch or Shared |
| Payment to a supplier, disposal, depreciation | The branch of the bill or asset |

- **Accounting** can show one branch, or Shared, in the journal. **Income and expenditure** puts the branches side by side.
- The trial balance, balance sheet, GST, bank accounts, stock and voucher numbers are for the whole school. A branch has no balance sheet of its own. Transport and hostel lists are shared as well.
- Accounts staff limited to branches see and post only the money of those branches. Shared entries, payroll postings, depreciation and closing a year need somebody who works at every branch.
- An entry that covers two branches is reversed by somebody who sees both.

For branches with separate legal books, add separate schools.

### In the code

Migration `068_school_branches.sql` adds `campus.branches` and puts existing records in the main branch. `GET` and `POST /school/branches` list and save them. Only an administrator can save. Migration `069_branch_access.sql` adds `campus.staff_branches`, the restrictive row security policies `own_branches`, and `fee_plans.branch_id`. Migration `070_branch_lookup.sql` keeps adding many leads or students at once quick. Migration `108_branch_accounts.sql` adds `branch_id` to journal lines, fee bills, orders, supplier bills and assets. In a school with one branch everything old goes to it. In a school with several, old fees and the goods sold with them get their branch, and so does a payroll whose people all work at one branch. Other old costs stay Shared. The code is `costBranch` in `packages/domain/src/branches.ts`, and the checks are [branch-account-checks.mjs](../tests/branch-account-checks.mjs). A new table about a lead or a student needs an `own_branches` policy too, and a new `SECURITY DEFINER` function that reads one must ask `campus.sees_student` or `campus.opens_lead`. The [branch checks](../tests/branch-checks.mjs) cover the rules.

## The directory

`GET /public/schools/:code` answers with the school's name, code and server, or 404. It works like a phone book: it holds no usernames, passwords or records, and no request lists the schools. `campus.school_directory` has row security with no grants. The API can only ask for one code through `campus.find_school`.

## The logo

An administrator adds the school's logo on **My apps → School profile**. It is on printed papers, emails and the pages around sign-in. A school without one keeps the CampusWeave logo there.

- On a server with one open school, the sign-in page shows that school's logo. A paused or closed school does not count.
- With several open schools, nobody has said yet which one they want, so the page shows the CampusWeave logo. It shows the school's logo once the school is known: from the phone app, a family's sign-in link or the end of a username that was typed.
- The owner portal always shows the CampusWeave logo.

`GET /public/logo` answers without a sign-in, with a picture or 204. It reads through `campus.sign_in_logo` from migration `116_sign_in_logo.sql`.

## Not done yet

- The school's logo in the phone app. It shows the first letter of the name.
- Removing a school.
