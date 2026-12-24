# Timetable, attendance and student leave

Open **ERP → Timetable** and **ERP → Attendance**. Use fictional data only.

## Set up the school day

1. In **Timetable → School day**, choose the working days, set the period times and add holidays. Every school starts with Monday to Saturday and eight periods.
2. Add **Subjects** and **Rooms**. One that is no longer used can be turned off, and existing lessons keep it.
3. In **Class teachers**, assign a staff member to each section. Only active staff with the Admin, ERP Admin or Education User role can be chosen. A teacher leads one section a year, unless **School profile** allows more.
4. In **Week**, choose a class and fill its periods. A teacher or room cannot be in two sections in the same period. The same screen shows a teacher's week.

The timetable is the current weekly plan for the academic year. It has no history, substitutions or dated exceptions. A working day or period cannot be removed while it still has lessons.

## Mark attendance

1. In **Attendance → Register**, choose a date and a section. Mark every student Present, Absent, Late, Half day or Leave, then save. **Mark the rest present** fills the gaps.
2. Open a saved register to correct it. Each save keeps the complete earlier version with the person and time. There is no screen for this history yet.
3. **Summary** counts each student's days in a date range. Late counts as attended, a half day as half, and leave as not attended. Check this rule against the school's policy.

Attendance is taken once a day for a section, not for each period. Future dates, holidays, non-working days and dates outside the section's academic year are refused. A student appears from their admission date. If a student changes section after being marked, the mark stays with the first section for that day.

## Record leave

In **Attendance → Leave**, record the dates and reason a family gives, then approve or reject the request. Approved leave is filled in when the register is opened, and the teacher can still change it. Approving leave never changes a saved register. Guardians cannot send requests themselves, because there is no parent login.

## Roles

| Role | Access |
| --- | --- |
| Admin, ERP Admin | All settings, registers and leave |
| Education User assigned as class teacher | Read the timetable. Mark attendance for their section for today and the last 7 days. Record and decide its leave |
| Other Education User | Read the timetable and school day |
| Accounts and other roles | No access |

The database enforces the same boundaries. A class teacher cannot read another section's marks or leave.

## Implementation

Migration `011_school_day.sql` adds the tables. Code is in `packages/domain/src/{timetable,attendance}.ts`, `packages/contracts/src/schoolDay.ts`, `apps/api/src/schoolDay.controller.ts` and `apps/erp/src/features/{timetable,attendance}`. Checks are in [school-day-checks.mjs](../tests/school-day-checks.mjs) and [school-day-browser.mjs](../tests/school-day-browser.mjs).

| Boundary | Where it is enforced |
| --- | --- |
| No teacher or room clash | Unique keys on year, weekday, period and teacher or room |
| One mark per student per day | Primary key on the student's annual enrolment and date |
| The register matches the class | The server compares the submitted list with the current class and rejects a difference |
| No lost edits | Version on registers, subjects, rooms, class teachers and leave. A fresh ID on every timetable slot |
| Kept corrections | Insert-only revisions. No delete grant on registers or marks |
| No overlapping leave | Checked under a lock for each school |

## Reference and differences

Compared with the record definitions in [Education e02f404c](https://github.com/frappe/education/tree/e02f404c9c911a49a334ce50f0af7e801dc8524f/education/education/doctype) for Student Attendance, Student Leave Application and Room. Their controllers and a running copy were not checked. No upstream code is used.

| Here | Frappe Education |
| --- | --- |
| Present, Absent, Late, Half day, Leave | Present, Absent, Leave |
| Attendance for each section and day | Attendance by batch or by subject schedule |
| Leave needs approval and prefills the register | A leave application record can be linked to attendance |
