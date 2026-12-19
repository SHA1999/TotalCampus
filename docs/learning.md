# Learning platform

Open **LMS** from My apps. Teachers, students and parents use the same three pages. Use fictional data only.

| Page | Teachers | Students and parents |
| --- | --- | --- |
| LMS | The lecture that is on, today's lectures, work to mark and classes | The lecture that is on, today's lectures, work to do and subjects |
| My classes | Lectures by week, lessons, classwork and student progress for each class | Lessons with progress, lectures by week and classwork for each subject |
| Classwork | Assignments and quizzes, answers, marks and feedback | Work to do, handing in, marks and feedback |

The sample **Learning** page from the first demo stays for the Admin, Moderator, Batch Evaluator and Course Creator roles. It is separate from the platform.

## Try it

With the demo running, `pnpm demo:learning` adds Class 7 LMS to Maple Grove with lessons, classwork and sign-ins for a teacher, two students and a parent. `pnpm demo:learning cedar` does the same for Cedar Heights. The sample password is in [the script](../tools/learning-demo.mjs).

## How the records fit together

- A **class** is one subject for one section. It is read from the ERP timetable and nothing else is stored for it. The timetable also decides which teacher may change it.
- A **lecture** is one timetable period on a real date. It skips weekly days off and holidays. A teacher can add a topic, a note and a lesson. A written lecture stays as it was when the weekly timetable changes later.
- **Units and lessons** belong to a subject, class and academic year. All sections share them, so any teacher of that subject in that class can edit them. Drafts are hidden from students.
- **Classwork** belongs to one class. An assignment takes text or a link. A quiz has questions with one correct option.
- **Progress and answers** belong to the student's annual enrolment.

Students, sections, subjects, rooms, periods, holidays and teachers come from the ERP. See the [school day guide](school-day.md).

## Rules

- A student can change an assignment until the teacher marks it. Late work is accepted and flagged.
- A quiz can be answered once, up to the end of its due date. It is marked at once. The correct answers show after the due date, to students who answered.
- After the first answer, the questions, maximum marks and publishing of that work cannot change.
- A lesson that a student finished or a lecture uses cannot be deleted. Unpublish it instead.
- The server keeps the time rules in India time.

## Who can do what

| Role | Access |
| --- | --- |
| Admin, ERP Admin, Moderator | Every class |
| Education User | Classes the timetable gives them |
| Course Creator | Lessons for every class. No answers or marks |
| Batch Evaluator | Marks for every class. Cannot edit lessons or set work |
| Student | Their own lessons, progress and answers |
| Parent | Reads the same pages for a child with a verified link. Cannot hand in work |

Student and parent sign-ins are linked in the ERP. See the [portal guide](portal.md). When the timetable gives a class to another teacher, the earlier teacher loses access on the next request.

## How access is enforced

Migration 017 adds the tables with forced row security by school and class. Students and parents have no direct access to these tables. They use database functions that work out the caller's own students from the session.

| Endpoint | Use |
| --- | --- |
| GET /learning/teaching | Today's lectures, classes and work for staff |
| GET /learning/classes/:section/:subject | One class and one week |
| POST /learning/units, /lessons, /move, /remove | Change lessons, or delete unused content |
| POST /learning/lectures | Write about one lecture |
| POST /learning/work | Create or edit classwork |
| GET /learning/work/:id, POST /learning/work/:id/marks | Read and mark answers |
| GET /learning/students, /learning/students/:id | The caller's students, and one student's week |
| GET /learning/students/:id/subjects/:subject | Published lessons |
| POST /learning/students/:id/lessons/:lesson | Mark a lesson as done |
| GET, POST /learning/students/:id/work/:work | Read or hand in work |

Covered by [learning checks](../tests/learning-checks.mjs) in both schools and a [browser journey](../tests/learning-browser.mjs).

## Not included

File uploads, live video, discussion, messages, certificates, question banks, timed quizzes and copying last year's lessons. Classwork marks do not change report cards. A class that leaves the timetable is no longer listed, although its records stay.

The ERP has Classes 1 to 12 only. Colleges would need programmes, semesters and elective enrolment in the ERP before they can use this.
