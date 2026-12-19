# Exams and report cards

Open **ERP → Exams**. Use fictional data only.

## Run an exam

1. Add subjects in **Timetable** and place students in sections first.
2. In **Exams → Grades**, check the grade scale. Every school starts with A1 to E. Change it to match the school's policy.
3. Choose **New exam** for a class, then add a paper for each subject with its date, time, maximum and pass mark.
4. From the day of the paper, open a section under **Marks entry**. Enter marks with up to two decimals, or tick Absent. A partly filled list can be saved and finished later.
5. **Results** shows totals and any missing marks. **Publish** is available when every student in the class has a mark or is absent for every paper.
6. Print one report card or the whole list from the published exam.

To correct a published mark, withdraw the results, change the mark and publish again. The earlier report cards stay stored, and the new ones carry the next issue number. There is no screen for earlier issues or mark history yet.

## How results are worked out

- The total adds all papers equally by their marks. There are no weights, terms or combined exams.
- An absent student scores zero for that paper and does not pass it.
- A student passes when they reach the pass mark in every paper. Otherwise the card says **Needs improvement**.
- The grade uses the unrounded percentage. The printed percentage has one decimal.
- Attendance on the card covers the school year up to the moment of publishing, with a half day as half.

Check these rules against the school's and board's policy. There are no ranks, remarks, co-scholastic grades, exam seating or invigilation.

## Roles

| Role | Access |
| --- | --- |
| Admin, ERP Admin | Grades, exams, papers, all marks, publishing and report cards |
| Education User assigned as class teacher | Enter marks in every subject for their section. Open its published report cards |
| Education User teaching the subject in the timetable | Enter marks for that subject and section |
| Other Education User | Read exam papers and grades |
| Accounts and other roles | No access |

## Implementation

Migration `012_exams.sql` adds the tables. Code is in `packages/domain/src/exams.ts`, `packages/contracts/src/exams.ts`, `apps/api/src/exams.controller.ts` and `apps/erp/src/features/exams`. Checks are in [exam-checks.mjs](../tests/exam-checks.mjs) and [exam-browser.mjs](../tests/exam-browser.mjs).

| Boundary | Where it is enforced |
| --- | --- |
| Marks are locked once published | Server check and database row rules |
| Report cards cannot change | Insert-only copies, separate from marks, names and grades |
| Marks stay within the maximum | Server check under a lock. The maximum is fixed once marks exist |
| No lost edits | Versions on grades, exams, papers and each section's marks |
| Kept corrections | Insert-only mark revisions |

## Reference and differences

Compared with the record definitions for Assessment Plan, Assessment Result and Grading Scale in [Education e02f404c](https://github.com/frappe/education/tree/e02f404c9c911a49a334ce50f0af7e801dc8524f/education/education/doctype). Their controllers and a running copy were not checked. No upstream code is used.

| Here | Frappe Education |
| --- | --- |
| One exam holds all papers for a class | One assessment plan for each student batch and subject |
| One grade scale per school | Named grading scales |
| Grades are stored as a starting percentage | A minimum and maximum percentage for each grade |
| Results are published as numbered copies | Each assessment result is a separate record |
