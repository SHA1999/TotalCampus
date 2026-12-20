# Use cases

This catalogue lists what each person can do in TotalCampus today, with a worked example for each use case. Every use case has a Playwright test with the same ID in [tests/e2e](../tests/e2e). `tests/use-cases.test.mjs` fails when a use case here has no test, or a test has no entry here.

Run the browser tests with `pnpm build` and then `pnpm test:use-cases`. The suite starts its own database and servers, so stop the demo first and leave ports 3001–3005, 3190, 4010 and 55436 free. It runs the use cases in the order below on one fresh database, because later use cases build on records made by earlier ones, the way a school year builds up. To run part of it, add `-- --test-name-pattern="CRM-"`, and expect a use case to need the ones before it. On failure, screenshots are saved under `.local/e2e-failures/`.

All names, numbers and amounts are fictional. The examples follow one family through the year: **Tejas Fernandes** enquires for Class 5 at Maple Grove School, is admitted, corrected to **Tejas A Fernandes** in the ERP, placed in **Class 5 · A**, billed, marked, and followed by his parent in the portal.

## Who uses TotalCampus

| Person | Role in the app | Main apps |
| --- | --- | --- |
| School administrator | Admin | Everything at their school, plus Team access |
| Admissions counsellor | CRM User, Manager or Admin | CRM |
| Office and records staff | ERP Admin | ERP students, sections and fees |
| Accountant | Accounts Manager or Accounts User | ERP fees, accounting, purchasing, stock and assets |
| Teacher | Education User | ERP timetable, attendance and marks, and LMS |
| HR officer | HR Manager, HR User or Leave Approver | HRMS |
| Any staff member | Employee | HRMS → My HR |
| Parent | Parent | Portal and LMS, for children with a verified link |
| Student | Student or LMS Student | Portal and LMS, their own record |

See [App access and school roles](app-access.md) for the full permission table.

## Platform

### PLT-01 Open an app from My apps and move between apps
**Who:** Any staff member. **Where:** My apps at `/`, then **Apps** in the sidebar.
**Example:** The administrator opens TotalCampus and sees cards for CRM, ERP, LMS and HRMS. They open ERP, then use **Apps → HRMS** to check staff, then go back to CRM, and open LMS with the keyboard.
**Checks:** each app opens at its own address and the launcher works by mouse and keyboard.

### PLT-02 Open a page by its address and use reload and back
**Who:** Any staff member. **Where:** any page, for example `/crm/tasks`.
**Example:** A counsellor bookmarks the CRM tasks page. Opening the bookmark goes straight to **Tasks**. Reloading keeps them there, and after opening **Leads**, the browser's back button returns to **Tasks**.

### PLT-03 Choose a dark or light theme that survives a reload
**Who:** Anyone. **Where:** the sun and moon buttons in the header.
**Example:** A teacher working late chooses **Dark theme** on the Leads page. After a reload the page is still dark. They switch back to **Light theme**.

### PLT-04 Use every app on a phone without sideways scrolling
**Who:** Anyone on a phone. **Where:** **Open navigation** (the menu button) on a narrow screen.
**Example:** On a 390-pixel-wide phone, the administrator uses the menu to visit Leads, Follow-ups, Contacts and Tasks in CRM, Students, Fees, Attendance and Timetable in ERP, Learning in LMS, and Staff and Payroll in HRMS. No page scrolls sideways.

### PLT-05 Jump to search with Ctrl+K
**Who:** Any staff member. **Where:** any list with a search box.
**Example:** On Leads, a counsellor presses Ctrl+K and starts typing a name straight away.

### PLT-06 Switch schools and see only that school’s records
**Who:** A person who works at more than one school, or the demo administrator. **Where:** **Switch schools** in the school menu.
**Example:** At Maple Grove, Leads shows 26 enquiries including Aarav Sharma. After switching to Cedar Heights School the count changes and searching for Aarav Sharma finds nothing. Switching back shows Maple Grove's records again.

## CRM: admissions and family communication

### CRM-01 Capture a new admission enquiry
**Who:** Admissions counsellor. **Where:** CRM → **Leads** → **New lead**.
**Example:** Lina Fernandes asks about Class 5 for her son Tejas, who attends Lakeside Primary. The counsellor enters Tejas Fernandes, Lina Fernandes, lina.f@example.org, the previous school and Class 5, and picks 7 May 2030 from the calendar as the follow-up date. Tejas appears in Leads as **New**.
**Checks:** an impossible date such as 31/02/2030 is refused with a message.

### CRM-02 Find enquiries with search, filters, pages and the board
**Who:** Admissions counsellor. **Where:** CRM → **Leads**.
**Example:** The counsellor pages through enquiries eight at a time, filters by **Admitted** to see only admitted families, filters by **Class 5**, searches for "Fernandes" to find one row, and switches to **Board view** to see Tejas in the New lane.

### CRM-03 Follow up an enquiry with a note and a new stage
**Who:** Admissions counsellor. **Where:** CRM → **Follow-ups** → the student → **Note** and **Edit lead**.
**Example:** After phoning Lina, the counsellor saves the note "Called, visit on Saturday", updates her email to lina.fernandes@example.org, adds her phone number and moves the stage to **Contacted**. Leads now shows Tejas as Contacted.

### CRM-04 Admit an enquiry as a student
**Who:** Admissions counsellor or administrator. **Where:** the lead → **Edit lead** → Stage **Admitted** → **Confirm admission**.
**Example:** The family accepts the place. The counsellor admits Tejas. In one step the school gets a student record, a ₹2,500 admission bill and a Class 5 course in LMS, and the enquiry is locked.

### CRM-05 Add a custom contact field and an assignment rule
**Who:** CRM Admin. **Where:** CRM → **CRM settings** → **Fields** and **Rules**.
**Example:** The admissions head adds a contact field "Sibling in school" and a rule that gives new website enquiries to Maya Roy with the task "Arrange visit".

### CRM-06 Keep an organisation and a contact up to date
**Who:** Admissions counsellor. **Where:** CRM → **Contacts** → **Organisations** and **People**.
**Example:** The counsellor creates the organisation "Alumni network", then edits Aarav Sharma's guardian: adds guardian@example.org, answers the custom field, links the organisation, and records that the guardian opted in to WhatsApp and agreed to call recording.

### CRM-07 Email a guardian from a template
**Who:** Admissions counsellor. **Where:** CRM → **Contacts** → **Message** the guardian.
**Example:** The counsellor picks the **Visit invitation** template for Ravi Sharma and sends it. The thread shows "Hello Ravi Sharma, when would you like to visit our campus with Aarav Sharma?". Sending is simulated in the demo.

### CRM-08 Hold a WhatsApp conversation with a guardian
**Who:** Admissions counsellor. **Where:** the guardian's conversation → **WhatsApp**.
**Example:** Ravi asks "Could we come in this Saturday?" (simulated as incoming). The counsellor replies "Yes, the campus tour is at 10 am." Both messages appear as chat bubbles.

### CRM-09 Add notes and files to a conversation in the inbox
**Who:** Admissions counsellor. **Where:** CRM → **Inbox**.
**Example:** The counsellor starts the note "Meet at reception.", looks at Activity, comes back to find the draft kept, and saves it. They attach visit.txt, then press Delete file and cancel at the confirmation, so the file stays.

### CRM-10 Make, record and answer demo calls
**Who:** Admissions counsellor. **Where:** the conversation → **Call**, and CRM → **Calls**.
**Example:** With the guardian's consent the counsellor records a demo call, ends it and plays back demo-tone.wav. Then a simulated incoming call is answered and ended. Both appear in **Calls**.

### CRM-11 Plan, complete and reopen a task
**Who:** Admissions counsellor. **Where:** CRM → **Tasks** → **New task**.
**Example:** The counsellor adds "Call about transport" for a lead, marks it completed, finds it under **Completed**, reopens it, and sees it back under **Open**.

### CRM-12 Turn an enquiry into a deal and admit it when won
**Who:** Admissions counsellor. **Where:** the lead → **Convert to deal**, then CRM → **Deals**.
**Example:** Aarav Sharma's family is considering Class 4. The counsellor creates the deal "Class 4 enrolment" worth ₹45,000. When the family agrees, the deal is set to **Won**. Leads offers **Review leads**, the profile shows "Awaiting admission", and **Review admission** admits Aarav. Deals then shows Admitted.

### CRM-13 Review admissions reports and export them
**Who:** CRM Admin. **Where:** CRM → **Reports** → **Export CSV**.
**Example:** The admissions head sees ₹45,000 in won deals and downloads `<school>-admissions.csv` with student, guardian, source, stage, owner, response time, deal value and open tasks for each enquiry, including Tejas Fernandes.

## ERP: students and guardians

### STU-01 Correct a student’s name and date of birth
**Who:** ERP Admin or administrator. **Where:** ERP → **Students** → the student's name → **Edit student details**.
**Example:** The birth certificate shows Tejas's full name. The office corrects it to Tejas A Fernandes and enters 04/02/2015 as his birth date. The change is kept after a reload. Fees, placements and progress stay with the same student.

### STU-02 Verify a guardian and add another one
**Who:** ERP Admin. **Where:** the student record → **Verify guardian** and **Add guardian**.
**Example:** After checking Lina's identity, the office verifies her. They add Tejas's aunt, Demo Aunt, mobile 9000000002, as a second guardian, whose link starts as **Pending**.

### STU-03 Link a sibling to a guardian already on file
**Who:** ERP Admin. **Where:** another student's record → **Link existing guardian**.
**Example:** The aunt is also the mother of Anaya Gupta. The office copies her guardian ID from Tejas's record and links her to Anaya as Mother. Her card shows "Linked to 2 students". Verifying and then revoking the link for Anaya does not affect Tejas, and the revoked link can be restored.

### STU-04 Create a class section with a seat limit
**Who:** ERP Admin. **Where:** ERP → **Students** → **Create section**.
**Example:** The office creates section A of Class 5 for 2026 with two seats.
**Checks:** a name with symbols such as "A?" is refused.

### STU-05 Place a student in a section with a roll number
**Who:** ERP Admin. **Where:** the student's row → **Assign placement** or **Edit placement**.
**Example:** Tejas is placed in Class 5 · A with roll number 7, which is corrected to 8. He no longer appears under **Pending placement**, and **View students in Class 5 · A** lists him alone.

### STU-06 Record a payment for the admission fee
**Who:** ERP Admin or Accounts Manager. **Where:** ERP → **Fees** → **Record payment**.
**Example:** Lina pays the ₹2,500 admission fee at the counter. The office records it and Tejas's row shows **Paid**. The payment is simulated.

## ERP: fees and accounting

### FIN-01 Set up a fee plan for a class
**Who:** Accounts Manager. **Where:** ERP → **Fee billing** → **New fee plan**.
**Example:** The accountant creates "Day scholar" for Class 5 in 2026 with Tuition ₹12,000 and Bus ₹3,000.50 credited to Transport fees. The total shows ₹15,000.50.
**Checks:** an amount in words such as "twelve" is refused.

### FIN-02 Issue term bills to every student in the plan
**Who:** Accounts Manager. **Where:** **Issue bills for** the plan.
**Example:** The accountant issues "Term 1" bills to the one placed Class 5 student, Tejas. Trying "term 1" again is refused because those students already have that bill.

### FIN-03 Take a part payment and print the receipt
**Who:** Accounts Manager. **Where:** the bill → **Record payment** → **Print receipt**.
**Example:** Lina pays ₹5,000 by UPI with reference DEMO-1. The bill shows **Part paid** with ₹10,000.50 still due, and the printed receipt shows ₹5,000.
**Checks:** ₹20,000, more than the balance, is refused.

### FIN-04 Give a concession on a bill
**Who:** Accounts Manager. **Where:** the bill → **Give concession**.
**Example:** The accountant waives ₹0.50 with the reason "Rounding". The bill lists "Concession · ₹0.50".

### FIN-05 Reverse a payment entered by mistake
**Who:** Accounts Manager. **Where:** the bill → **Reverse** next to the receipt.
**Example:** The ₹5,000 receipt was entered twice by mistake. The accountant reverses it with the reason "Entered twice". The receipt shows **Reversed** and the bill is back to ₹15,000 outstanding.

### FIN-06 Post and reverse a balanced journal entry
**Who:** Accounts Manager. **Where:** ERP → **Accounting** → **New journal entry**.
**Example:** The accountant records the electricity bill: debit 5020 Rent and utilities ₹1,500, credit 1010 Bank account ₹1,500. Later they reverse it with the reason "Wrong month".
**Checks:** a ₹1,400 credit against a ₹1,500 debit is refused until both sides match.

### FIN-07 Read the trial balance, income statement and balance sheet
**Who:** Accounts Manager or Accounts User. **Where:** **Accounting** → **Trial balance**, **Income and expenditure**, **Balance sheet**.
**Example:** The bursar checks that 1200 Fees receivable appears in the trial balance, sees the surplus for the year, and confirms that total assets equal liabilities and funds.

### FIN-08 Add an account to the chart of accounts
**Who:** Accounts Manager. **Where:** **Accounting** → **Accounts** → **New account**.
**Example:** The accountant adds 5100 Sports for sports day costs. Cedar Heights School keeps its own chart and does not see it.

## ERP: the school day

### SD-01 Add the subjects and rooms the school uses
**Who:** Administrator or ERP Admin. **Where:** ERP → **Timetable** → **Subjects** and **Rooms**.
**Example:** The timetable coordinator adds Mathematics and the room Science lab.
**Checks:** adding "mathematics" again is refused as already a subject.

### SD-02 Build the weekly timetable and view a teacher’s week
**Who:** Timetable coordinator. **Where:** **Timetable** → **Week**.
**Example:** Monday period 1 for Class 5 · A becomes Mathematics with Ananya Rao in the Science lab. Choosing **Teacher · Ananya Rao** shows her week with that lesson.

### SD-03 Set the school day, working days and holidays
**Who:** Timetable coordinator. **Where:** **Timetable** → **School day**.
**Example:** The coordinator makes every day a working day for the demo and moves period 2 to start at 09:45, so it runs 09:45–10:20. They add Founders day on 1 January 2030 and then remove it.
**Checks:** period 2 starting at 09:30, before period 1 ends, is refused.

### SD-04 Give a section its class teacher
**Who:** Administrator. **Where:** **Timetable** → **Class teachers**.
**Example:** Ananya Rao becomes class teacher of Class 5 · A, which lets her take its register and decide its leave.

### SD-05 Record and approve a student’s leave
**Who:** Class teacher or administrator. **Where:** ERP → **Attendance** → **Leave** → **Record leave**.
**Example:** Lina tells the class teacher Tejas will miss school for a family function. The teacher records the leave and approves it.
**Checks:** saving without a student keeps the form open.

### SD-06 Take the daily attendance register
**Who:** Class teacher. **Where:** **Attendance** → **Register** → **Take attendance for Class 5 · A**.
**Example:** Tejas is already marked **Leave** because his leave was approved. He arrives at lunch, so the teacher changes him to **Half day** with the arrow keys and saves. The day shows "1 of 1 section marked".
**Checks:** leaving with unsaved marks asks for confirmation.

### SD-07 Check each student’s attendance percentage
**Who:** Class teacher or administrator. **Where:** **Attendance** → **Summary**.
**Example:** After one half day, Tejas shows 50%.

## ERP: exams and report cards

### EX-01 Create an exam and add a paper
**Who:** Exams coordinator. **Where:** ERP → **Exams** → **New exam** → **Add paper**.
**Example:** The coordinator creates "Half yearly" for Class 5 and adds a Mathematics paper out of 80 with a pass mark of 27.
**Checks:** a pass mark of 90, above the maximum, is refused.

### EX-02 Enter marks for a section
**Who:** Class or subject teacher. **Where:** the exam → **Marks for Mathematics, section A**.
**Example:** Results cannot be published yet because one mark is missing. The teacher enters 64.5 for Tejas and saves, and the paper shows "A · 1 of 1".
**Checks:** 81, above the maximum of 80, is refused, and leaving with unsaved marks asks first.

### EX-03 Publish results and print a report card
**Who:** Exams coordinator. **Where:** the exam → **Results** → **Publish**.
**Example:** The coordinator publishes Half yearly. Report cards show Tejas at 80.6%, and his printed report card shows 64.5. Marks for that paper are then locked.

### EX-04 Review the grade scale
**Who:** Exams coordinator. **Where:** **Exams** → **Grades**.
**Example:** The coordinator checks the scale from A1 downwards and tries to make the lowest grade start at 5%.
**Checks:** the scale must start at 0%, so the change is refused.

## HRMS: staff and payroll

### HR-01 Add a staff member and link their sign-in
**Who:** HR Manager. **Where:** HRMS → **Staff** → **New staff member**.
**Example:** Before a record exists, My HR says the sign-in is not linked. HR adds Ananya Rao, staff number T-1, Principal in the Office department, joined 01/04/2020, and links her sign-in.
**Checks:** a staff number like "T 1" is refused with the hint "such as T-014".

### HR-02 Ask for leave as an employee
**Who:** Any employee with a linked sign-in. **Where:** HRMS → **My HR** → **Request leave**.
**Example:** Ananya has 12 of 12 casual leave days. She asks for a half day for a dentist visit, leaving 11.5 days.

### HR-03 Approve staff leave and manage leave types
**Who:** HR Manager or Leave Approver. **Where:** HRMS → **Staff leave**.
**Example:** HR approves Ananya's 0.5-day request. **Balances** shows 11.5 of 12. Under **Types**, HR changes Sick leave to 8 days a year.

### HR-04 Mark daily staff attendance
**Who:** HR User. **Where:** HRMS → **Staff attendance**.
**Example:** Ananya's approved half day is shown already. HR uses **Mark the rest present**, sets her to Half day and saves.
**Checks:** saving stays disabled until everyone is marked.

### HR-05 Set a staff member’s monthly salary
**Who:** HR Manager. **Where:** HRMS → **Payroll** → **Salaries**.
**Example:** Payroll first warns that Ananya has no salary and cannot be finalised. HR sets a basic of ₹50,000 and a Provident fund deduction of ₹1,800.50, so her net pay is ₹48,199.50.

### HR-06 Run the month’s payroll and print payslips
**Who:** HR Manager. **Where:** **Payroll** → **Payslips** → **Finalise payroll**.
**Example:** Her half day was paid leave, so Ananya is paid in full. HR finalises the month, prints her payslip showing "Net pay ₹48,199.50", and Ananya sees the same amount under My HR → Payslips.

### HR-07 Post payroll to the accounts and pay it
**Who:** Accounts Manager. **Where:** ERP → **Accounting** → **Payroll**.
**Example:** The accountant posts the month's payroll, records the salary payment, and later reverses the payment with the reason "Wrong date", which makes the payroll payable again.

## ERP: purchasing, stock and assets

### SUP-01 Add a stock item with a reorder level
**Who:** Accounts Manager. **Where:** ERP → **Stock** → **New item**.
**Example:** The store keeper adds A4 paper, code PAP-A4, counted in reams, with a warning at 5. With none in stock it shows "Low, reorder at 5".
**Checks:** a code with a space, "PAP A4", is refused.

### SUP-02 Order stock and an asset from a supplier
**Who:** Accounts Manager. **Where:** ERP → **Purchasing** → **New supplier** and **New order**.
**Example:** The bursar adds Scholar Supplies and orders 10 reams of A4 paper at ₹300 and a projector at ₹24,000.50, ₹27,000.50 in total. The order shows "A4 paper: 0 of 10 reams".

### SUP-03 Enter the supplier’s bill for what arrived and close the order
**Who:** Accounts Manager. **Where:** the order → **Enter bill**, then **Close**.
**Example:** Six reams and the projector arrive with bill INV-77, plus a ₹200 delivery charge to Other expenses. The order shows **Part received**. The rest will not come, so the bursar closes the order.
**Checks:** a bill without the supplier's bill number is refused.

### SUP-04 Pay part of a supplier bill
**Who:** Accounts Manager. **Where:** **Purchasing** → **Bills** → **Open bill INV-77** → **Record payment**.
**Example:** The bursar pays ₹10,000. The bill shows **Part paid** with ₹16,000.50 still owed.
**Checks:** ₹30,000, more than the school owes, is refused.

### SUP-05 Issue, count and correct stock
**Who:** Store keeper (Accounts Manager). **Where:** ERP → **Stock**.
**Example:** Two reams go to Class 5, leaving stock worth ₹1,200. A shelf count finds 3 reams, so the value drops to ₹900. The history shows the count was a mistake, so it is undone with the reason "Counted twice" and the value returns to ₹1,200.

### SUP-06 Keep the asset register and post depreciation
**Who:** Accounts Manager. **Where:** ERP → **Assets**.
**Example:** The projector from INV-77 is already in the register. The bursar adds the school bus, bought 01/04/2024 for ₹12,00,000 with a useful life of 10 years, and posts this year's depreciation. The projector has no useful life and is skipped. Later the projector is scrapped. Accounting shows the bill and the balance sheet shows accumulated depreciation.

## ERP: transport, hostel and notices

### SVC-01 Set up a bus route with stops
**Who:** Transport officer (administrator). **Where:** ERP → **Transport** → **New route**.
**Example:** The officer creates North route on vehicle TS 00 AB 1234 with 1 seat and a ₹1,500 fee per bill, with stops Lake View (07:30 pickup, 15:45 drop) and Old Market (07:40, 15:35).
**Checks:** a second stop named "Lake view" is refused because stop names must differ.

### SVC-02 Give a student a bus place and bill the riders
**Who:** Transport officer. **Where:** **Transport** → **Add student**, **Routes** → **Issue bills**.
**Example:** A student is given a seat from Old Market, so the route shows 1 of 1 seats used. The officer issues "Bus, April" bills, which appear in Fee billing.

### SVC-03 Give a student a hostel bed and end the place
**Who:** Hostel warden (administrator). **Where:** ERP → **Hostel**.
**Example:** The warden adds room 101 in Block A with 2 beds, gives a student a bed, and later ends the place. The stay is kept under **Past**.

### SVC-04 Publish a notice to everyone
**Who:** Administrator. **Where:** ERP → **Notices** → **New notice**.
**Example:** The office posts "Sports day" with "Wear house colours. Gates open at 8." for Everyone. It shows on the ERP home and, in POR-02, in the parent portal.

## Portal: parents and students

### POR-01 Give a parent and a student their portal sign-ins
**Who:** Administrator. **Where:** **Team access** → **New member**, then the student record → **Link sign-in** and **Link student sign-in**.
**Example:** The office creates Portal Parent (portalparent) with the Parent role and Portal Student (portalstudent) with the Student role. Before linking, the parent sees "No student is linked to your sign-in yet." After the office links both to Tejas, whose guardian is verified, the parent sees "Tejas A Fernandes · Class 5 A".

### POR-02 See a child’s overview and school notices as a parent
**Who:** Parent. **Where:** Portal → **Overview**.
**Example:** Lina signs in and sees Tejas's class and the Sports day notice.

### POR-03 Ask for and cancel a child’s leave as a parent
**Who:** Parent. **Where:** Portal → **Attendance** → **Request leave**.
**Example:** Lina asks for 10 to 11 March 2027 for a family wedding. The request shows **Pending**. Plans change, so she cancels it.
**Checks:** a last day before the first day is refused.

### POR-04 Check timetable, exam results and fees as a parent
**Who:** Parent. **Where:** Portal → **Timetable**, **Exams**, **Fees**.
**Example:** Lina sees Mathematics on Monday, the Half yearly result and the Term 1 bill. On her phone the page fits the screen and still says whose record it is.

### POR-05 Read their own record as a student
**Who:** Student. **Where:** Portal.
**Example:** Tejas signs in and sees his own class and the leave request his mother made. He cannot request leave himself.

### POR-06 Remove a family member’s access
**Who:** Administrator. **Where:** the student record → **Unlink sign-in**.
**Example:** The office unlinks the parent sign-in. On her next page load, the parent sees "No student is linked to your sign-in yet."

## LMS: teaching and learning

LMS-02 onwards use the sample Class 7 LMS that `pnpm demo:learning` adds: teacher Leela Menon, students including Tanvi Rao and Rehan Gill, and Tanvi's parent Suresh Rao.

### LMS-01 Try the sample lesson for a newly admitted student
**Who:** Administrator or Moderator. **Where:** LMS → **Learning**.
**Example:** Tejas's row shows the Class 5 Foundations course from his admission. The administrator opens the lesson, answers 8 (wrong, with a message) and then 7. The lesson shows **Completed**.

### LMS-02 See today’s lectures and work to mark as a teacher
**Who:** Teacher. **Where:** LMS home.
**Example:** Leela signs in and sees the lecture that is on now, her two classes, and one answer waiting to be marked.

### LMS-03 Plan next week’s lecture as a teacher
**Who:** Teacher. **Where:** LMS → the class → **Lectures** → **Next week**.
**Example:** In Science for Class 7 LMS, Leela sees this week's note "Bring a torch and a ruler.", moves to next week and links the first lecture to the lesson Shadows. The topic fills in as Shadows and the lecture is saved.

### LMS-04 Organise units and lessons as a teacher
**Who:** Teacher or Course Creator. **Where:** the class → **Lessons**.
**Example:** Leela adds the unit Sound and the lesson Echoes, visible to students, linking https://example.com/echo. She moves Sound up. Deleting Sound is refused while it still has lessons.
**Checks:** a unit needs a title, a lesson needs text, a link or a file, and a link must start with https://.

### LMS-05 Follow each student’s progress as a teacher
**Who:** Teacher. **Where:** the class → **Students**.
**Example:** Leela sees that Tanvi Rao has finished 1 of 4 lessons.

### LMS-06 Set a quiz as a teacher
**Who:** Teacher. **Where:** the class → **Classwork** → **New classwork**.
**Example:** Leela creates the quiz "Sound quiz" with the question "An echo is" and the options Reflected sound and A bright light.
**Checks:** two identical options are refused.

### LMS-07 Mark an assignment and give feedback as a teacher
**Who:** Teacher or Batch Evaluator. **Where:** LMS → **Classwork** → **To mark**.
**Example:** Leela opens "Draw a shadow experiment", marks Rehan Gill 8.5 of 10 with the feedback "Clear and careful.". Work with answers cannot be deleted.
**Checks:** 11 out of 10 is refused.

### LMS-08 Read lessons and track progress as a student
**Who:** Student. **Where:** LMS home → the subject.
**Example:** Tanvi sees "Light check" in Work to do. Opening Science takes her to her first unfinished lesson, Shadows. She marks it done (2 of 4), changes her mind (1 of 4), goes back to How light travels, and reads this week's lecture note.

### LMS-09 Take a quiz as a student
**Who:** Student. **Where:** the subject → **Classwork** → the quiz.
**Example:** Tanvi answers Straight lines using the arrow keys. Handing in with one question blank asks first, so she cancels, answers A book and hands in, scoring 5 of 5. The correct answers stay hidden until the due date.

### LMS-10 Hand in and change an assignment as a student
**Who:** Student. **Where:** the subject → **Classwork** → the assignment.
**Example:** Tanvi hands in "My first try", then uses **Change answer** to hand in "A bigger shadow near the torch." before it is marked.
**Checks:** an empty answer is refused.

### LMS-11 Follow a child’s classwork as a parent
**Who:** Parent. **Where:** LMS home and **My classes**.
**Example:** Suresh Rao sees "Fractions worksheet" and that Tanvi has not handed it in, without a Hand in button. In Science they see which lessons are not finished, without a Mark as done button.

### LMS-12 Switch between teaching and family views
**Who:** A teacher who is also a parent. **Where:** LMS home → **Teaching** and **Family**.
**Example:** Nila Das has the Education User and Parent roles. With no classes or linked children yet, both views say so, and she can switch between them.

## Team access and sign-in

### ACC-01 Add a team member with app roles
**Who:** Administrator. **Where:** My apps → **Team access** → **New member**.
**Example:** The administrator creates Test Employee (testemployee) with only the Employee role.
**Checks:** saving with no role is refused with "Choose at least one app role."

### ACC-02 Sign in with a username and see only permitted apps
**Who:** Any member. **Where:** **Switch schools** → **Sign in with a username**.
**Example:** Test Employee signs in and sees only HRMS, and inside it only My HR, not Staff. Opening `/crm/tasks` directly shows an access message, also after a reload.

### ACC-03 Sign out
**Who:** Any signed-in member. **Where:** **Switch schools** → **Sign out**.
**Example:** Test Employee signs out. After a reload the sign-in form shows again.

## Not covered by browser tests yet

| Capability | Why | Where it is tested instead |
| --- | --- | --- |
| Promote a student or repeat a class | The API supports it but no screen opens the annual history dialog yet | `tests/progression-checks.mjs` |
| Close a financial year | Needs an earlier financial year with postings, which the fresh demo does not have | `tests/finance-checks.mjs` |
| CRM Viewer, Contractor and restricted ERP, HR and accounts roles | Role filtering is checked at the API | `tests/app-roles.test.mjs`, `tests/journey.test.mjs` and the module checks |
| Live Gmail, WhatsApp, Twilio and Exotel connectors | The demo sends nothing outside the machine | `tests/crm-checks.mjs` with simulated providers |
| Secure sign-in, online fee payment, notifications and online admissions | Being built on their own branches | Add use cases and tests here when each merges |
