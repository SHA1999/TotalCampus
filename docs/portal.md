# Portal for parents and students

Open **Portal** from My apps after signing in with a Parent or Student role. Use fictional data only.

## Give someone access

1. A school administrator opens **Team access → New member** and creates a sign-in with the **Parent** or **Student** role.
2. An ERP Admin opens the student in **ERP → Students** and verifies the guardian.
3. On that guardian, choose **Link sign-in** and pick the parent's sign-in. For a student's own access, choose **Link student sign-in** at the top of the record.

A guardian linked to several children sees each child whose link is verified. One sign-in belongs to one guardian or one student. Nothing is matched by name, phone or email.

Access ends on the next request when someone revokes the guardian, unlinks the sign-in, removes the role or disables the account. Revoking keeps the sign-in linked, so verifying the guardian again restores access. Linking and unlinking are kept in the student's change history.

A member of staff who is also a parent can hold both kinds of role. A school administrator has no portal without a Parent role.

## What families see

| Page | Content |
| --- | --- |
| Overview | Attendance so far, fees to pay, the next exam, notices, and the bus or hostel place |
| Attendance | This year's marks and leave. A parent can request leave and cancel a request until the school decides. Students can only read |
| Timetable | Lessons by day with teacher and room, and coming holidays |
| Exams | Coming papers and published report cards, which can be printed |
| Fees | Bills, payments, concessions and balances |
| Messages | Conversations with the child's teachers or the school office. Parents can start one |
| Alerts | School alerts for every linked child, and the parent's alert settings. See the [notifications guide](notifications.md) |

Class teachers see a parent's request in **ERP → Attendance → Leave** with the others.

Exam dates show as soon as a paper is added. Marks show only after results are published, and disappear while results are withdrawn. A student who has left keeps read access to their last year until the school unlinks them.

The same sign-ins open the [learning platform](learning.md) for lessons and classwork.

## How access is enforced

Migration 016 adds the sign-in links and the database functions that return family data. Each function works out the caller's students from the session. The portal has no direct access to the school's tables, and a restrictive rule also closes the early CRM and admission tables to family sign-ins.

| Endpoint | Use |
| --- | --- |
| GET /portal | The caller's students and notices |
| GET /portal/students/:id | One student's record |
| POST /portal/students/:id/leave | Request leave |
| POST /portal/students/:id/leave/:leave/cancel | Cancel a pending request |
| GET /erp/portal-logins | Sign-ins that can be linked, for ERP Admin |

Covered by [portal checks](../tests/portal-checks.mjs) in both schools and a [browser journey](../tests/portal-browser.mjs).

## Not included

Online payment, messages to teachers, email or SMS alerts, password reset by the family, and consent records. The demo sign-in is not secure enough for real families. See [app access](app-access.md).

## Phone app

Students and parents also have a phone app. It is a project of its own, `apps/mobile`, and shows the same records under the same rules. See the [phone app guide](mobile-app.md). The portal links to it on small screens.
