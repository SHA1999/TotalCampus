# AI feature opportunities

Analysed on 21 December 2026 against this repository at branch `claude/determined-fermat-65dicl` (commit e474086). **This is future design. Nothing here is built.** CampusWeave has no AI or language-model code today. Every integration is deterministic, and the demo needs no API keys. Read the [feature gap analysis](feature-gap-analysis.md) alongside this document.

The LMS has the most features in this list, as requested. It also has the most text, files and per-student history for AI to work on. Other apps follow, ordered by value.

## 1. What the project already provides

| Existing asset | Where | Use for AI |
| --- | --- | --- |
| Units, lessons, lectures with topic and note | `learning_units`, `learning_lessons`, `learning_lectures` | Content to generate from, summarise and retrieve |
| Question bank per subject and class, carried over each year | `learning_questions` | Generated questions are added here as drafts |
| Assignments (text, link, files), quizzes, timed attempts | `learning_work`, `learning_submissions`, `learning_attempts` | Feedback drafts, rubric scoring, analysis of misconceptions |
| Lesson progress per annual enrolment | `learning_progress` | Learner model, at-risk signals, recommendations |
| Class discussion and announcements | `learning_posts` | Moderation, question answering, summaries |
| Files in encrypted 4 MB parts in object storage | `learning_files`, `packages/storage` | Transcripts, OCR of handwritten work, accessibility |
| Lecture recording links | `learning_lectures` | Transcripts and chapters for recordings |
| Exams, marks, grade scales, report cards | `exams`, `exam_marks`, `report_cards` | Report card comments, links between results and learning |
| Daily attendance and leave | `attendance_marks`, `student_leave` | Early warning combined with learning data |
| Notifications and family threads | `notifications`, `family_messages` | Weekly parent summaries, reply drafts, translation |
| CRM inbox, call recordings, enquiries | `crm.*`, `integrations/recording.ts` | Call summaries, lead scoring, reply drafts |
| Onboarding documents and KYC sandbox | `onboarding/*`, `integrations/kyc.ts` | Extracting document fields, checking consistency |
| Committed events, worker, workflow jobs | `apps/worker`, `workflow_jobs` | Slow AI calls run here, never inside a request |
| Forced row security, audit log | migrations, `audit_log` | Each AI call sees only one school's data and is recorded |

## 2. LMS features

The priority column uses **P1** for the first release, **P2** for the first term and **P3** for later. **T** means the main user is a teacher, **S** a student and **P** a parent.

### 2.1 Authoring content (teachers and Course Creators)

| # | Feature | User | What it does | Built on | Priority |
| --- | --- | --- | --- | --- | --- |
| L1 | **Lesson plan generator** | T | From a topic, class, board (CBSE, ICSE or a state board) and period length, drafts objectives, an explanation, a worked example, an activity and an exit question. It saves as a **draft** lesson. | Units and lessons with draft status | P1 |
| L2 | **Question generator** | T | Drafts multiple-choice questions with one correct option and plausible wrong options from a lesson, an uploaded PDF or a topic. Each question is tagged with difficulty and Bloom level. A teacher approves each one before it reaches the question bank. | `learning_questions`, files | P1 |
| L3 | **Quiz builder** | T | Chooses questions from the bank with a given mix of difficulty and topics, and avoids questions used recently in the class. | Question bank, copied into quizzes | P1 |
| L4 | **Worksheet and assignment generator** | T | Drafts practice sets at three levels (support, core and stretch) with an answer key. | `learning_work` | P2 |
| L5 | **Rubric generator** | T | Drafts a marking rubric for an assignment. This adds the rubric feature that is listed as missing (gap 15). | New rubric table | P2 |
| L6 | **Lecture notes from a recording** | T | Turns a recording into a transcript, a summary, chapter markers, key terms and a suggested exit quiz. These are attached to the lecture as drafts. | Lecture recording link, object storage | P2 |
| L7 | **Course outline from a syllabus** | T | From a syllabus PDF, drafts the units and lessons of a self-paced course. | `learning_courses`, files | P2 |
| L8 | **Content check** | T | Before publishing, flags reading level that does not suit the class, factual doubts, missing alternative text for images and wrong answer keys. | Publishing a lesson | P2 |
| L9 | **Translation and bilingual lessons** | T, S | Translates a lesson into Hindi or a regional language beside the English text. This supports gap 17. | Lessons | P3 |

### 2.2 Marking and feedback (teachers and Batch Evaluators)

| # | Feature | User | What it does | Built on | Priority |
| --- | --- | --- | --- | --- | --- |
| L10 | **Feedback drafts for assignments** | T | For each submission, suggests a mark against the rubric, two strengths, one next step and the evidence it used. The teacher edits and sends it. **No mark is saved without a teacher.** | `learning_submissions`, existing marks endpoint | P1 |
| L11 | **Typed and short answers in quizzes** | S, T | Adds the typed quiz answers that are listed as missing. The answer is compared with a model answer and a confidence is given. Answers with low confidence go to the teacher for review. | Quiz attempts | P2 |
| L12 | **Handwritten work** | T | OCR of a photographed answer sheet into text, followed by L10. This is common in Indian schools. | Student uploads (JPEG or PNG) | P2 |
| L13 | **Common mistakes in a class** | T | After a quiz or assignment, groups wrong answers into misconceptions such as "adds denominators". It suggests a ten-minute reteach and a follow-up question. | Attempts and submissions | P1 |
| L14 | **Signs of copied work** | T | Measures how similar submissions in the same class are and finds pasted text that does not match the student's earlier writing. It only alerts the teacher and never accuses a student. A plagiarism check is listed under gap 15. | Submissions | P3 |

### 2.3 Personal learning (students)

| # | Feature | User | What it does | Built on | Priority |
| --- | --- | --- | --- | --- | --- |
| L15 | **Lesson tutor** | S | A tutor in the lesson reader that answers **only from the class's published lessons and files** and cites the lesson. It gives hints step by step and does not give the answer to graded work that is still open. It refuses topics outside the lesson and shows to staff the questions it cannot answer. | Lesson reader, published content | P1 |
| L16 | **Practice that adapts** | S | Extra questions from the bank or generated at the student's level. Difficulty rises after correct answers and falls after wrong ones. These questions are kept apart from graded work. | Question bank, progress | P1 |
| L17 | **Revision before exams** | S | Uses the exam timetable, the lessons not finished and weak quiz topics to give a daily revision plan with short recap cards and flashcards. | Exams, progress, attempts | P2 |
| L18 | **Next step** | S | On the LMS home page, suggests what to do next, such as "Finish Fractions 3 because the quiz is on Friday". | Home page, work due, progress | P1 |
| L19 | **Simpler explanation and read aloud** | S | Explains a lesson again at a lower reading level or in the student's home language, and reads it aloud. This helps inclusion and students with special needs. | Lessons | P2 |
| L20 | **Help with the course test** | S | After a failed course final test, gives a short review of the topics missed before the next try. | Course test | P3 |

### 2.4 Class insight and early warning

| # | Feature | User | What it does | Built on | Priority |
| --- | --- | --- | --- | --- | --- |
| L21 | **Students at risk** | T, class teacher | A weekly list that combines low lesson progress, missed or late work, falling quiz scores and absences, with the reason given in plain words. It is described as a starting point for a conversation and never as a label. It covers the at-risk analytics in gap 15. | Progress, work, attendance | P1 |
| L22 | **Mastery map of topics** | T | A grid of students against topics built from quiz questions tagged with topics. It feeds L13 and L16. | Questions tagged by topic | P2 |
| L23 | **Discussion summary and unanswered questions** | T | A daily summary of class posts, with student questions that remain unanswered and questions the class keeps asking. | `learning_posts` | P2 |
| L24 | **Moderation of discussion** | T | Flags bullying, personal information such as phone numbers, and unsafe content. The teacher acts with the existing remove, which hides the post and keeps it in the database. | Removing posts | P1 |
| L25 | **Weekly learning summary for parents** | P | A short note in plain words: lessons done, marks, what to practise at home. It is sent through the existing notifications in the parent's language. | Notifications, family threads | P2 |
| L26 | **Teaching insight for the principal** | Admin | Lesson coverage against the timetable per subject, and subjects that fall behind the syllabus. | Lectures, timetable | P3 |

## 3. Other apps

### ERP and academics

| # | Feature | What it does | Priority |
| --- | --- | --- | --- |
| E1 | **Report card comments** | Drafts a personal remark for each student from marks, attendance and LMS progress. The teacher reviews it before publishing. Teachers spend most time on this at the end of term. | P1 |
| E2 | **Timetable help** | Suggests substitute teachers when someone is absent, by free period, subject and workload (gap 8). The first version uses fixed rules. AI only explains the choice. | P2 |
| E3 | **Question paper generator** | Draws an exam paper from the question bank with a blueprint of marks by chapter and difficulty. | P2 |
| E4 | **Fee defaulter forecast and reminders** | Predicts bills likely to be paid late and drafts polite reminders in the parent's language. It never changes amounts. | P2 |
| E5 | **Ask the ERP** | A staff question in plain English such as "absent more than 5 days this month in Class 7", turned into a **fixed list of reports with parameters** and not into free SQL, so that row security still holds. Supports gap 5. | P3 |
| E6 | **Reading supplier bills** | Reads a supplier bill PDF into lines in a draft bill for review. | P3 |

### CRM and admissions

| # | Feature | What it does | Priority |
| --- | --- | --- | --- |
| C1 | **Call summary** | Transcribes a call recording into a summary, next action and suggested follow-up date. | P1 |
| C2 | **Reply drafts** | Drafts email and WhatsApp replies from templates and the enquiry, with the school's fees and dates from the database. | P1 |
| C3 | **Enquiry scoring** | Ranks open enquiries by how likely they are to convert, based on source, response time and stage history, and explains why. | P2 |
| C4 | **Reading onboarding documents** | Extracts fields from birth certificates and transfer certificates and checks that they agree with the application. The KYC provider stays the authority. | P2 |
| C5 | **Admission questions chatbot** | Answers questions on the website lead form about fees, dates and documents from the school's own settings. Leads go to the existing capture endpoint. | P3 |

### HRMS, portal and platform

| # | Feature | What it does | Priority |
| --- | --- | --- | --- |
| H1 | **Recruitment screening** | Summarises CVs against a job opening. It shows evidence only and gives no automatic rejection (gap 10). | P3 |
| H2 | **Policy question answering** | Staff ask about leave and pay policy and get answers from the school's own documents, with the source cited. | P3 |
| F1 | **Message help for parents** | Translates messages between parents and teachers, and suggests a tone for staff replies. | P2 |
| X1 | **Search across apps** | Searches by meaning across lessons, notices and records the user is allowed to see. The search index has the same row security as the tables. | P3 |

## 4. Rules for every AI feature

These follow AGENTS.md and the architecture that exists.

1. **Provider code goes in `packages/integrations/src/ai.ts`.** It has one interface (`generate`, `embed`, `transcribe`, `ocr`) and a **deterministic sandbox provider by default**, like `kyc.ts`. The demo and `pnpm verify` then still need no API keys and no network. A real provider is set up per school in settings, as the connectors are.
2. **Rules go in `packages/domain`.** This covers who may call which feature, consent, limits per school and per student, and the rule that AI output is a **draft** until a person accepts it. Inputs and outputs are defined with Zod in `packages/contracts`.
3. **Slow calls run in `apps/worker`** from committed events, such as a submission handed in or a recording attached. Results are stored in a new `ai_suggestions` table with the school, the subject (submission, lesson and so on), the model, the prompt version, a hash of the input, the output, its status (draft, accepted or discarded) and who accepted it. The table has forced row security, like every table, in a new numbered migration.
4. **Each school is separate.** One AI request contains data from one school only. It never sends a school's content for model training. Embeddings or search indexes carry `school_id` and row security.
5. **Children's data.** The Digital Personal Data Protection Act, 2023 in India needs verifiable parental consent for anyone under 18. It restricts tracking and behavioural monitoring of children and forbids targeted advertising at them. The DPDP Rules exempt some processing by educational institutions for teaching and safety. Confirm the exact scope with counsel before a pilot. Student features (L15 to L20) and parent summaries need the school and parent to turn them on. Risk scores (L21) are shown only to staff, with reasons, and are never automatic decisions. Names and contact details are left out of prompts where they are not needed.
6. **A person stays in charge** of marks, report cards, admission decisions, discipline and money. AI never writes to `exam_marks`, `learning_submissions` marks, `fee_bills` or the ledger directly.
7. **Every call is recorded** in `audit_log`, with a usage count per school, so that cost can be capped.
8. **Fictional data only** in the demo, which this repository already requires. Tests use the sandbox provider in both schools and check that one school's data never appears in another school's request.

## 5. Recommended order

| Step | Features | Why first |
| --- | --- | --- |
| 1. Foundation | AI provider interface with a sandbox, `ai_suggestions` migration, settings and consent, audit | Every later feature uses it |
| 2. Save teacher time | L2, L1, L10, L13, E1 | The largest daily time saving. Everything is a draft a teacher reviews, so risk is low |
| 3. Student support | L15, L16, L18, L24 | The largest improvement in learning. Depends on moderation and consent |
| 4. Insight | L21, L22, L23, L25 | Needs questions tagged by topic from steps 2 and 3 |
| 5. Wider | L6, L11, L12, C1, C2, then the rest | Needs transcription and OCR providers |

Each step follows the workflow in AGENTS.md: contracts, domain rules, a migration with row security, a worker job, tests in both fictional schools, and `pnpm verify`.
