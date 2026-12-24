# Schools and school codes

One installation holds any number of schools. Each school has a permanent ID, such as `maple`, which is part of usernames and web addresses, and a code, such as `MAPLE`, which families type in the [phone app](mobile-app.md). Row security keeps the records of schools apart.

## Add a school

```
pnpm school add --id green --name "Green Valley School" --admin "Meera Iyer"
pnpm school add --id green --name "Green Valley School" --admin "Meera Iyer" --code GVS2027
```

This creates the school, its code, its classes and default settings, and one administrator, `staff-green`. If any part fails, nothing is kept. With Keycloak it also creates the administrator's account. The first password is in the file that the command names. Hand it over in person. For a demo started with `pnpm dev:local`, add `--local`.

| Command | What it does |
| --- | --- |
| `pnpm school list` | Every school with its codes |
| `pnpm school code --id green --code GVS2028` | Another code for a school. The old one keeps working |
| `pnpm school drop-code --code GVS2027` | Stops a code. Phones that already chose the school are not affected |
| `pnpm school server --code OAKS --name "Oaks School" --server https://campus.oaks.example` | A code for a school with a server of its own |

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

The first branch cannot be closed. Another branch can be closed once it has no current students. It then keeps its records and takes no new ones.

All staff see all branches. Fee plans, accounts, receipt numbers and admission numbers are shared by the whole school. For branches with separate books, add separate schools.

Migration `068_school_branches.sql` adds `campus.branches` and puts existing records in the main branch. `GET` and `POST /school/branches` list and save them. Only an administrator can save. The [branch checks](../tests/branch-checks.mjs) cover the rules.

## The directory

`GET /public/schools/:code` answers with the school's name, code and server, or 404. It works like a phone book: it holds no usernames, passwords or records, and no request lists the schools. `campus.school_directory` has row security with no grants. The API can only ask for one code through `campus.find_school`.

## Not done yet

- A screen for adding schools, and billing for them. The command needs access to the server.
- A logo for each school. The app shows the first letter of the name.
- Removing a school.
