# Transport, hostel and notices

Open **ERP → Transport**, **Hostel** or **Notices**. Use fictional data only.

## Transport and hostel

Both work the same way. A bus route has seats and stops. A hostel room has beds.

1. Add a **route** with its vehicle, driver, seats, stops and times, or a **room** with its building, warden and beds.
2. Set the fee for each bill. Use 0 for no charge.
3. Choose **Add student** to give someone a seat or bed. A student can have one of each at a time. A full route or room takes no more students.
4. Choose **End place** when a student stops. The seat or bed becomes free and the record stays under **Past**. To move a student, end the old place, then add the new one from the next day.

A student who leaves the school keeps their place until someone ends it. A stop cannot be removed while a student uses it.

## Bill the fees

**Issue bills** gives each student with a current place one bill for the full fee. It does not charge part months. Running the same name again bills only students who do not have that bill yet. Bills, payments, concessions and cancellations then work as in [Fee billing](finance.md). Changing a fee affects later bills only.

Transport uses the Transport fees account (4020) by default. There is no hostel income account at the start. Add one in **Accounting → Accounts** or choose another.

## Notices

Write a notice for everyone, for staff, or for families. A notice for families can be limited to one class. It shows from its first day to its last. **Withdraw** hides it at once.

Staff see notices on the home page of each app they use. Families see theirs in the [portal](portal.md). Nothing is sent by email, SMS or WhatsApp.

## Roles

| Role | Access |
| --- | --- |
| Admin, ERP Admin | Manage routes, rooms, places and notices, and issue bills |
| Accounts Manager | Read routes, rooms and places, and issue bills |
| Education User, Accounts User | Read routes, rooms and places |
| Other staff roles | Read current notices for staff and for everyone |

The database enforces the same rules.

## Implementation

Migration `015_services.sql` adds the tables. It lets a fee bill come from a service as well as a fee plan or admission. Code is in `packages/domain/src/{services,notices}.ts`, `packages/contracts/src/services.ts`, `apps/api/src/services.controller.ts` and `apps/erp/src/features/{services,notices}`. Staff notices are drawn by `packages/workspace/src/features/notices`. Checks are in [service-checks.mjs](../tests/service-checks.mjs) and [service-browser.mjs](../tests/service-browser.mjs).

The list shows up to 1,000 places and 200 notices. There is no paging yet.

## Not included

Live bus tracking, fuel and vehicle maintenance, bus or hostel attendance, visitor and gate passes, mess menus, waiting lists, and part-month fees.

ERPNext has fleet records for company vehicles but was not used as a model here. These screens follow common school practice and should be checked with the school's transport and hostel staff.
