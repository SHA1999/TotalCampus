# Portal for parents and students

Open **Portal** from My apps after signing in with a Parent or Student role. Use fictional data only.

## Give someone access

1. A school administrator opens **Team access → New member** and creates a sign-in with the **Parent** or **Student** role.
2. An ERP Admin opens the student in **ERP → Students** and verifies the guardian.
3. On that guardian, choose **Link sign-in** and pick the parent's sign-in. For a student's own access, choose **Link student sign-in** at the top of the record.

A guardian linked to several children sees each child whose link is verified. One sign-in belongs to one guardian or one student. Nothing is matched by name, phone or email.

If the guardian has no sign-in yet, choose **Invite parent** instead of steps 1 and 3. This makes a sign-in such as `parent-482913` with the Parent role only, and a message with a link to send by WhatsApp or email. The parent chooses their own password from the link. It works once, for 14 days. **New link** makes another and ends the one before. Only the hash of a link is stored.

Access ends on the next request when someone revokes the guardian, unlinks the sign-in, removes the role or disables the account. Revoking keeps the sign-in linked, so verifying the guardian again restores access. Linking and unlinking are kept in the student's change history.

A member of staff who is also a parent can hold both kinds of role. In the phone app they switch between **My children** and **My work**, and they pay for their own children online like every parent. Link their own sign-in instead of inviting them. A school administrator has no portal without a Parent role.

## What families see

| Page       | Content                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Overview   | Attendance so far, fees to pay, the next exam, notices, and the bus or hostel place                                           |
| Attendance | This year's marks and leave. A parent can request leave and cancel a request until the school decides. Students can only read |
| Timetable  | Lessons by day with teacher and room, and coming holidays                                                                     |
| Exams      | Coming papers and published report cards, which can be printed                                                                |
| Fees       | Bills, payments, concessions and balances                                                                                     |
| Messages   | Conversations with the child's teachers or the school office. Parents can start one                                           |
| Alerts     | School alerts for every linked child, and the parent's alert settings. See the [notifications guide](notifications.md)        |

### Several children

A parent of two or more children starts on a **Home** for all of them: whether each child is at school, homework, fees and the next exam. Fees, Messages and Alerts are for the whole family too. One payment can cover the bills of all children, and one leave request can name several. If one of them can't be saved, none is.

**All children** at the top changes to one child, and the tabs above then show that child. The portal and the LMS remember the choice in that browser tab until it closes. The phone app has its own choice, and keeps it. A child who left the school has no card on Home, but stays in the list with last year's records.

The family is every child whose link to the same parent record is verified. No screen joins children by name or phone. See [admission onboarding](admission-onboarding.md) for how the office joins two records of the same parent.

Class teachers see a parent's request in **ERP → Attendance → Leave** with the others.

Exam dates show as soon as a paper is added. Marks show only after results are published, and disappear while results are withdrawn. A student who has left keeps read access to their last year until the school unlinks them.

The same sign-ins open the [learning platform](learning.md) for lessons and classwork.

## How access is enforced

Migration 016 adds the sign-in links and the database functions that return family data. Each function works out the caller's students from the session. The portal has no direct access to the school's tables, and a restrictive rule also closes the early CRM and admission tables to family sign-ins.

| Endpoint                                      | Use                                                 |
| --------------------------------------------- | --------------------------------------------------- |
| GET /portal                                   | The caller's students and notices                   |
| GET /portal/students/:id                      | One student's record                                |
| GET /portal/today                             | Today for every child                               |
| GET /portal/bills                             | The bills of every child                            |
| POST /portal/leave                            | Request leave for one or more children, all or none |
| POST /portal/students/:id/leave               | Request leave for one child, for older apps         |
| POST /portal/students/:id/leave/:leave/cancel | Cancel a pending request                            |
| GET /erp/portal-logins                        | Sign-ins that can be linked, for ERP Admin          |

Migration `073_family_home.sql` lets a payment hold up to 60 bills. Which child is open is kept by `packages/workspace/src/lib/child.ts` for all apps.

Covered by [portal checks](../tests/portal-checks.mjs) and [family checks](../tests/family-checks.mjs) in both schools and a [browser journey](../tests/portal-browser.mjs).

## Not included

Password reset by the family, and consent records. The demo sign-in is not secure enough for real families. See [app access](app-access.md).

## Phone app

Students and parents also have a phone app. It is a project of its own, `apps/mobile`, and shows the same records under the same rules. See the [phone app guide](mobile-app.md). The portal links to it on small screens.
