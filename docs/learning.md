# Learning platform

Open **LMS** from My apps. Teachers, students and parents use the same five pages. Use fictional data only.

| Page       | Teachers                                                                                                               | Students and parents                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| LMS        | What is waiting, the lecture that is on, today's lectures, work to mark, questions to answer, quiz results and classes | What to do next, lessons finished, the lecture that is on, today's lectures, work to do, announcements and subjects |
| My classes | Lectures by week, lessons, classwork, student progress, discussion and the question bank for each class                | Lessons with progress, lectures by week, classwork and discussion for each subject                                  |
| Library    | Add books, documents, videos, audio and articles for a range of classes, and read them                                 | Browse, search and sort what is for the student's class, read or watch it online, and save it for later             |
| Classwork  | Assignments and quizzes, answers, marks and feedback                                                                   | Work to do, handing in, marks and feedback                                                                          |
| Courses    | Mandatory and optional courses, their videos, slides, questions and final test, and who is behind                      | Mandatory courses to finish, optional courses to choose, progress and certificates                                  |

## Try it

With the demo running, `pnpm demo:learning` adds Class 7 LMS to Maple Grove with lessons, a worksheet, classwork, a timed quiz, an optional course and a mandatory one, three library items and sign-ins for a teacher, two students and a parent. It also adds a mother, `demomother`, with a child in Class 8 and one in Class 5. `pnpm demo:learning cedar` does the same for Cedar Heights. The sample password is in [the script](../tools/learning-demo.mjs).

## How the records fit together

- A **class** is one subject for one section. It is read from the ERP timetable and nothing else is stored for it. The timetable also decides which teacher may change it.
- A **lecture** is one timetable period on a real date. It skips weekly days off and holidays. A teacher can add a topic, a note and a lesson. A written lecture stays as it was when the weekly timetable changes later.
- **Units and lessons** belong to a subject, class and academic year. All sections share them, so any teacher of that subject in that class can edit them. Drafts are hidden from students.
- **Classwork** belongs to one class. An assignment takes text, a link or files. A quiz has questions with one correct option. It can have a time limit and a different question order for each student.
- A quiz can belong to one **lesson**. It shows at the end of that lesson, and handing it in finishes the lesson. A lesson has one quiz in each class.
- **Quiz results** are counted from the answers: who took it, the average, highest and lowest marks, how marks spread, and which wrong option was chosen most.
- **Files** are stored once, in encrypted parts of 4 MB, and attached to lessons, lectures, classwork or answers. The parts are in [object storage](object-storage.md).
- The **online class** settings hold one meeting link for a class and say whether its students may post. A lecture can have its own link and a recording link.
- The **question bank** belongs to a subject and class, and carries over each year. A quiz copies its questions, so a later change in the bank does not alter it.
- A **course** has its own units and lessons for a range of classes, outside the timetable. Progress carries over when a student moves to the next class.
- **Progress and answers** belong to the student's annual enrolment.

Students, sections, subjects, rooms, periods, holidays and teachers come from the ERP. See the [school day guide](school-day.md).

## Mandatory and optional courses

A course works like training in a company. A teacher writes it as a draft, then chooses **Publish**.

- **Mandatory** gives it to every student it is for, with an optional last day. It shows on the student's LMS home page until it is finished.
- **Optional** lists it under Optional courses for students to choose.

Both can be for a range of classes, or only for some sections in it. A lesson is one of three kinds:

| Kind    | What it holds                                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Video   | An uploaded MP4 or WebM, with captions if you have them, or a link. A YouTube video plays inside the lesson. Another site opens in a new tab  |
| Slides  | Slides typed in the app with text, a picture and a colour, or a PDF whose pages become slides. Save a PowerPoint or Google Slides deck as PDF |
| Reading | Text, a link and files                                                                                                                        |

Any lesson can hold questions. A video stops at the time the teacher gives, and slides stop at the question, until the student gets it right. A wrong answer can be tried again. **Preview as a student** plays a lesson without saving anything.

The **Students** tab lists everyone a mandatory course is for, including students who never opened it, and everyone who started an optional one. It can show only the overdue ones.

## Captions

An uploaded video can have captions for people who cannot hear it. Once the video is uploaded, **Add captions** under it takes a .vtt or .srt file of up to 500 KB, in a course lesson, a subject lesson, a lecture, classwork and the library. The player then shows its captions button. Captions belong to the video, so they are saved at once, before the form is. Whoever uploaded the video or may change what shows it can replace or remove them.

An .srt file is turned into WebVTT, which browsers read. The result is an encrypted object like the video, named in `campus.learning_captions` (migration 115), and only people who can open the video can read it. CampusWeave does not write captions from the sound. YouTube and many phones can make an .srt file to correct. The installed phone app plays the video without these captions. Its website at `/m` shows them.

## Library

The library holds what students can open at any time, outside a subject's lessons. Quizzes stay in classwork and courses.

- An item is a **book** (PDF or EPUB), a **document** (PDF, Office, text or a picture), a **video** (MP4 or WebM), **audio** (MP3 or WAV) or an **article** typed into the form. All except articles can be a link instead of a file. A YouTube link plays on the page. Other links open in a new tab.
- Each item is for a range of classes and can name a subject. Students and parents see published items for the student's own class. Drafts are hidden from everyone who cannot edit them.
- PDF and EPUB files open in a reader in the browser. The EPUB reader has contents, five text sizes and three page colours. The PDF reader has zoom and a page number. Both can read the text aloud.
- The first page of a PDF, the cover of an EPUB or a frame of a video becomes the cover. It is made in the teacher's browser when the file is chosen.
- The place where a person stopped, and what they saved for later, belong to their own sign-in. Teachers and parents do not see them.
- An EPUB is shown from a list of allowed tags. Its scripts, styles and outside addresses are never used. A book with copy protection does not open.
- Deleting an item removes it for everyone. Its file goes at the next daily cleaning.

## Rules

- The teacher chooses where an assignment is handed in. **At school** is the usual choice: the child takes it to school, and the teacher ticks who brought it. **Tick everyone** ticks the rest of the class. Marks and feedback are optional, and a tick with marks cannot be taken away. **In the app** asks for a written answer, a link or files. A quiz is always answered in the app. The choice cannot change after the first answer or tick.
- Homework for school is on the to-do list until its day. After that a family reads "Not ticked yet" until the teacher ticks it. A tick is never late.
- A parent can hand in an assignment, and open the link of an online class, for a child up to Class 5. The teacher sees that a parent did. **School profile** sets another class, or never. Quizzes, lessons, courses and the discussion stay with the student. A course page tells a parent that only the student can answer.
- A student can change an assignment until the teacher marks it. Late work is accepted and flagged.
- A quiz can be answered once, up to the end of its due date. It is marked at once. The correct answers and the reasons show after the due date, or at once if the teacher chose that, and only to students who answered.
- A lesson with an open quiz is finished by handing in the quiz, so the pages do not offer Mark as done for it.
- After the first answer, the questions, maximum marks and publishing of that work cannot change.
- A lesson that a student finished or a lecture uses cannot be deleted. Unpublish it instead.
- The server keeps the time rules in India time.
- A timed quiz starts when the student presses Start. The server keeps the clock and the saved answers. When the time ends, the saved answers are handed in, even if the page is closed. It never runs past the end of the due date.
- Staff can upload files up to 200 MB and students up to 25 MB, with ten in one place. PDF, EPUB, PNG, JPEG, MP4, WebM, MP3, WAV, text and current Office files are accepted. The server checks the first bytes as well as the name.
- An upload that is never attached is deleted after a day.
- The Join button shows from 15 minutes before a lecture until it ends. A student receives the link only on that day, and so does a parent who may help the child. Other parents see that the lecture is online, without the link.
- Everyone in the class and its teachers can read the discussion. Parents see announcements only. A removed post is hidden and stays in the database. A student can write 30 posts an hour.
- When a subject has no lessons this year, a teacher can copy last year's units, lessons and files. The old ones stay as they were.
- A course needs a published lesson before it can be published. Only a mandatory course has a last day. Work after the last day still counts, and is marked late.
- A lesson with questions is finished only after each one is answered correctly. In a mandatory course the student must also go through at least 90% of an uploaded video or the slides, and the player does not skip ahead. A linked video may not report how far it got, so only its questions are enforced.
- The place in a video or slides is reported by the student's browser, so it guides honest students and is not proof. The questions are checked on the server, which sends an answer only once the student has it right.
- **Open lessons one after another** locks a lesson until the ones before it are finished. A locked lesson shows its title only.
- A course limited to sections stays limited when those sections are deleted or the year ends. Choose the new sections under **Change who takes it**. The list has the sections of this school year and later ones, with the year beside each name, because students admitted for next year are already in next year's sections.
- The publish form shows how many students the choice reaches now. It warns when a section is chosen for one year and a later year of the same class has students but no chosen section. The teacher can still save. Teachers get these numbers from `campus.class_sizes()` (migration 105), not the enrolments.
- A course ends with a certificate after every lesson is finished and the final test is passed. Without a test, the lessons are enough. The test can be repeated.

## Who can do what

| Role                        | Access                                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin, ERP Admin, Moderator | Every class and library item                                                                                                                                     |
| Education User              | Classes the timetable gives them, and the courses and library items they create                                                                                  |
| Course Creator              | Lessons and question banks for every class, every course and every library item. No answers or marks                                                             |
| Batch Evaluator             | Marks for every class. Cannot edit lessons or library items, or set work                                                                                         |
| Student                     | Their own lessons, progress and answers                                                                                                                          |
| Parent                      | Reads the same pages for a child with a verified link. Hands in assignments and joins lectures only up to the class the school set. Cannot answer a quiz or post |

Student and parent sign-ins are linked in the ERP. See the [portal guide](portal.md). When the timetable gives a class to another teacher, the earlier teacher loses access on the next request.

## How access is enforced

Migration 017 adds the tables with forced row security by school and class. Students and parents have no direct access to these tables. They use database functions that work out the caller's own students from the session. Migration 018 adds files, online classes, discussion, the question bank, timed quizzes and courses under the same rules. Migration 052 adds the library. Migration 075 adds where homework is handed in, the ticks and the parent limit. Migration 057 adds mandatory courses, sections, lesson kinds, questions inside lessons and each student's place. Students and parents can read published library items for their own classes directly, under a row policy.

A video player cannot send the session header. The API therefore gives a signed address that opens one file for four hours. It checks the person's access again on every request, so the address stops working when access ends. Anyone who receives the address can use it until then.

| Endpoint                                                                                                 | Use                                                    |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| GET /learning/teaching                                                                                   | Today's lectures, classes and work for staff           |
| GET /learning/classes/:section/:subject                                                                  | One class and one week                                 |
| POST /learning/units, /lessons, /move, /remove                                                           | Change lessons, or delete unused content               |
| POST /learning/lectures                                                                                  | Write about one lecture                                |
| POST /learning/work                                                                                      | Create or edit classwork                               |
| GET /learning/work/:id, POST /learning/work/:id/marks                                                    | Read and mark answers                                  |
| GET /learning/students, /learning/students/:id                                                           | The caller's students, and one student's week          |
| GET /learning/students/:id/subjects/:subject                                                             | Published lessons                                      |
| POST /learning/students/:id/lessons/:lesson                                                              | Mark a lesson as done                                  |
| GET, POST /learning/students/:id/work/:work                                                              | Read or hand in work                                   |
| POST /learning/students/:id/work/:work/start, /answers                                                   | Start a timed quiz and save its answers                |
| POST /learning/files, /learning/files/:id/parts/:part                                                    | Upload a file in parts                                 |
| GET /learning/files/:id, /learning/media/:ticket                                                         | Get the signed address of a file, and read it          |
| POST /learning/files/:id/captions, /captions/remove                                                      | Save or remove the captions of a video                 |
| GET /learning/media/:ticket/captions                                                                     | Read the captions, as WebVTT                           |
| POST /learning/rooms                                                                                     | Online link and discussion setting of a class          |
| GET /learning/classes/:section/:subject/posts, POST /learning/posts, /learning/posts/:id/remove          | Discussion for teachers                                |
| GET, POST /learning/students/:id/subjects/:subject/posts, POST /learning/students/:id/posts/:post/remove | Discussion for students, and announcements for parents |
| GET /learning/classes/:section/:subject/questions, POST /learning/questions                              | Question bank                                          |
| POST /learning/copy                                                                                      | Copy last year's lessons                               |
| GET, POST /learning/courses, GET /learning/courses/:id                                                   | Courses for staff                                      |
| GET /learning/courses/:id/learners?q=&status=&page=&size=                                                | Who a course is for and how far they are               |
| POST /learning/students/:id/lessons/:lesson/place, /lessons/:lesson/answer                               | The place in a course lesson, and one answer inside it |
| GET /learning/students/:id/courses, /courses/:course, POST /courses/:course/test                         | Courses for a student, and the final test              |
| GET /library?q=&kind=&subject=&grade=&student=&shelf=&sort=&page=&size=                                  | One page of the library                                |
| GET /library/subjects, /library/:id                                                                      | Subjects for the form, and one item                    |
| POST /library, /library/:id/remove                                                                       | Add, change or delete an item                          |
| POST /library/:id/place, /library/:id/saved                                                              | Keep the caller's place, and save for later            |

Covered by [learning checks](../tests/learning-checks.mjs), [online learning checks](../tests/online-learning-checks.mjs) and [library checks](../tests/library-checks.mjs) in both schools and a [browser journey](../tests/learning-browser.mjs).

Teachers can draft quizzes and lessons with [AI](ai.md).

## Not included

- Uploaded files are not scanned for viruses. A live school needs this before students share files.
- Meetings run in Google Meet, Zoom or Teams. A teacher pastes the link. CampusWeave does not create meetings, import recordings or take attendance from them.
- Pages need an internet connection. There is no offline copy of lessons or books.
- The phone app does not have the library yet. Phones can open it in the LMS pages.
- The phone app does not show courses, and nobody is alerted about a last day. Phones can open courses in the LMS pages.
- PowerPoint files are not read as slides. Save them as a PDF. SCORM packages are not supported.
- Private messages, a fixed start time for a test and typed quiz answers.

Classwork marks do not change report cards. A class that leaves the timetable is no longer listed, although its records stay.

The ERP has Playgroup to Class 12 only. Colleges would need programmes, semesters and elective enrolment in the ERP before they can use this.
