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

Students and parents can use `/m` on a phone and add it to the home screen. The portal links to it on small screens. It is part of `apps/portal` and calls the same API, so access follows the same verified links.

| Person  | Menu                                   | Also                                                                                          |
| ------- | -------------------------------------- | --------------------------------------------------------------------------------------------- |
| Student | Home, Timetable, Lessons and Classwork | Quizzes, attendance, results, school bus, notices, alerts and profile                         |
| Parent  | Home, Attendance, Fees and Results     | Homework, lessons, timetable, school bus, messages, notices, alerts, leave and child switcher |

Only a student's own sign-in hands in work. Only a parent pays, asks for leave or writes messages. Staff and administrators have no phone app.

To try it, run `pnpm dev:local` and `pnpm demo:learning`, open `/m` and sign in as `demostudent` or `demoparent`. The sample password is in [tools/learning-demo.mjs](../tools/learning-demo.mjs).

Each screen has an address, such as `/m?view=fees`, so the phone's back button works. Screens keep what they loaded in memory for one sign-in and refresh it in the background. School records are not stored on the device, and there is no offline mode. Only the chosen child is remembered, until the tab closes.

### Look and motion

- Green (`#0f6b4d` to `#0a4532`) is the only main colour. Icons use the same greens with one gold accent. The profile button shows the first letter of the name.
- The motion rules follow Emil Kowalski's public [design engineering skill](https://github.com/emilkowalski/skills): custom ease-out curves, under 300 ms for controls, a small press on every button, and sheets that follow the finger and close on a flick.
- Menu tabs only fade, because people use them all day. A deeper screen slides in, and back slides the other way.
- With reduced motion set on the phone, fades stay and movement stops.

Code: `apps/portal/src/features/mobile`. `mobile.css` holds the colours and curves, `route.ts` the addresses, `store.ts` the loaded data and `ui.tsx` the shared parts, such as `Sheet`.
