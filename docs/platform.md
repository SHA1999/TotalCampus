# Owner portal

The owner portal at `/platform` is for the company that runs CampusWeave. It shows every school account: size, plan, state, invoices and who looks after it. Schools never see it, and it gives no way into a school's records.

## Opening it

The demo has a portal with the owner Neha Kapoor (`staff-platform`). In `pnpm dev:local`, choose **CampusWeave (owner portal)** in the school menu. The demo selector gives anyone on loopback this session, as it does for schools, so it is for local use only.

On a real server, run this once after the migrations:

```
pnpm auth:apply
pnpm platform setup --name "Your company" --owner "Your name"
```

`auth:apply` adds the portal to Keycloak. `platform setup` creates the first owner, `staff-platform@platform`, with a password to change at first sign-in, in the file that the command names. It refuses to run twice. Add everybody else under **Team**. The portal is one more web server, `apps/platform` on port 3006, behind the same address as the other apps.

## The pages

| Page            | What it is for                                                                                                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview        | All schools by number of students, what the active ones are worth a month, what needs attention, new students by month and sign-ins as a calendar of weeks                                                      |
| Schools         | Every account with its plan and price, students against the plan’s limit, how many of its people used it this week and what to look at. Open one for its figures, connected services, invoices and history      |
| Plans           | A fixed price, a price per student, or both, before GST, and an optional limit on students                                                                                                                      |
| Invoices        | What is overdue, still to come and received this financial year. Issue an invoice for 1 to 12 months, print it, record its payment or cancel it. Unpaid ones come first. Numbers run without gaps for each year |
| Deployments     | Every server, the release it runs and whether it is well. Set up a server for a school from one form, update servers in groups, approve, pause and roll back. See [school servers and updates](fleet.md)        |
| Team            | The people who use the portal and their roles                                                                                                                                                                   |
| Activity        | Every change the team made. No line can be edited or deleted                                                                                                                                                    |
| Portal settings | Your company's name, address and GSTIN on invoices, the GST rate, the length of a trial and the time to pay                                                                                                     |

## Lists and figures

Use these rules for a new list on these pages, so that no page fills up with zeros:

- The heading says the finding, worked out from the data, such as "54 new students this month". The line below compares it.
- Time starts at the first month or week that has something. A picture carries its numbers, so it needs no table beside it.
- A number stands beside what it should be compared with: students of the plan's limit, people who used it of all people, days until an invoice is due.
- What needs someone comes first.

`Joined` and `SignIns` in `shared/Trends.tsx`, `Limit` and `Use` in `schools/Limit.tsx` and `Services` in `schools/Services.tsx` are the parts to reuse.

## Roles

| Role    | May                                                                                                                      |
| ------- | ------------------------------------------------------------------------------------------------------------------------ |
| Owner   | Everything, including the team, the settings, closing a school or opening it again, adding servers and approving updates |
| Manager | Add and pause schools, change plans and accounts, handle invoices, ask for updates and roll back                         |
| Viewer  | Look at everything and change nothing                                                                                    |

There is always at least one owner. The database refuses to remove the last one.

## The life of a school account

**Trial**, **Active**, **Paused** and **Closed**. **Add school** asks whether to give a free trial first. It is off unless you tick it:

- **With a trial** the school starts on the company's own server, and the screen shows its first sign-in once.
- **Without a trial** the account is active at once and has no sign-in here. The school's page then offers **Set up its server**, for an owner. Its code and ID are kept for it, but they open nothing until its own server is ready. The portal does not count its students, staff or sign-ins, so an invoice has the fixed price only.

A school added with `pnpm school add` starts on trial, as before. When the trial ends, or a school grows past its plan, nothing stops working. The overview says so and a person decides.

**Pause** stops staff, parents and students at their next request, on the web and in the phone app, and closes the public forms. They see that the account is paused. Nothing is deleted. Reports from payment providers about money already paid are still recorded, and the background worker continues with work it has begun. **Close** does the same for a school that has left, and only an owner can undo it.

## What the team can see

Only numbers leave a school: how many students, staff and family accounts, branches, leads and files, how many people signed in and when, and the name of the provider for payments, email, messages and AI. No names, keys or records.

The portal is itself an account named `platform`, which holds no school data. Its functions in migration `093_owner_portal.sql` count across schools with `SECURITY DEFINER`, and each one first asks `campus.platform_role()`, which is empty for everybody outside the team. The other tables of the portal have forced row security with the same check.

## In the code

`apps/platform`, `packages/domain/src/platform.ts`, `packages/contracts/src/platform.ts`, `apps/api/src/platform.controller.ts` and `tools/platform.mjs`. The [checks](../tests/platform-checks.mjs) cover roles, counts, invoices, pausing and what a school can reach, and the [use cases](use-cases.md#owner-portal-running-campusweave-for-many-schools) cover the screens.

## Not done yet

- Schools signing up and paying for CampusWeave by themselves. Invoices are recorded by hand and printed, not emailed.
- Limits that switch features on or off by plan.
- Opening a school's records to help its staff. That needs the school's approval and a record of each visit.
- Exporting or deleting everything a school has when it leaves.
