# Use cases

This catalogue lists what each person can do in CampusWeave today, with a worked example for each use case. Every use case has a Playwright test with the same ID in [tests/e2e](../tests/e2e). `tests/use-cases.test.mjs` fails when a use case here has no test, or a test has no entry here.

Run the browser tests with `pnpm build` and then `pnpm test:use-cases`. The suite starts its own database and servers, so stop the demo first and leave ports 3001–3006, 3190 and 4010 free. The database takes a free loopback port unless `TC_DB_PORT` is set. It runs the use cases in the order below on one fresh database, because later use cases build on records made by earlier ones, the way a school year builds up. To run part of it, add `-- --test-name-pattern="CRM-"`, and expect a use case to need the ones before it. On failure, screenshots are saved under `.local/e2e-failures/`.

The use cases run with the built-in sign-in (`pnpm dev:local`). With [Keycloak](keycloak.md), people sign in on the Keycloak page instead of SEC-03, SEC-04 and ACC-02, and everything after sign-in is the same. [Keycloak tests](keycloak.md#tests) cover that part.

All names, numbers and amounts are fictional. The examples follow one family through the year: **Tejas Fernandes** enquires for Class 5 at Maple Grove School, is admitted, corrected to **Tejas A Fernandes** in the ERP, placed in **Class 5 · A**, billed, marked, and followed by his parent in the portal.

## Who uses CampusWeave

| Person                   | Role in the app                       | Main apps                                          |
| ------------------------ | ------------------------------------- | -------------------------------------------------- |
| School administrator     | Admin                                 | Everything at their school, plus Team access       |
| Admissions counsellor    | CRM User, Manager or Admin            | CRM                                                |
| Office and records staff | ERP Admin                             | ERP students, sections and fees                    |
| Accountant               | Accounts Manager or Accounts User     | ERP fees, accounting, purchasing, stock and assets |
| Teacher                  | Education User                        | ERP timetable, attendance and marks, and LMS       |
| HR officer               | HR Manager, HR User or Leave Approver | HRMS                                               |
| Any staff member         | Employee                              | HRMS → My HR                                       |
| Parent                   | Parent                                | Portal and LMS, for children with a verified link  |
| Student                  | Student or LMS Student                | Portal and LMS, their own record                   |
| Owner portal team        | Owner, Manager or Viewer              | Owner portal, with no access to a school’s records |
| Applying family          | No sign-in                            | The public application form and status page        |

See [App access and school roles](app-access.md) for the full permission table.

## Platform

### PLT-01 Open an app from My apps and move between apps

**Who:** Any staff member. **Where:** My apps at `/`, then the app tabs across the top.
**Example:** The administrator opens CampusWeave and sees cards for CRM, ERP, LMS and HRMS. They open ERP, then use **Home → HRMS** to check staff, then go back to CRM, and open LMS with the keyboard.
**Checks:** each app opens at its own address and the launcher works by mouse and keyboard.

### PLT-02 Open a page by its address and use reload and back

**Who:** Any staff member. **Where:** any page, for example `/crm/tasks`.
**Example:** A counsellor bookmarks the CRM tasks page. Opening the bookmark goes straight to **Tasks**. Reloading keeps them there, and after opening **Leads**, the browser's back button returns to **Tasks**.

### PLT-03 Choose a dark or light theme that survives a reload

**Who:** Anyone. **Where:** the sun and moon buttons in the header.
**Example:** A teacher working late chooses **Dark theme** on the Leads page. After a reload the page is still dark. They switch back to **Light theme**.

### PLT-04 Use every app on a phone without sideways scrolling

**Who:** Anyone on a phone. **Where:** **Open navigation** (the menu button) on a narrow screen.
**Example:** On a 390-pixel-wide phone, the administrator uses the menu to visit Leads, Follow-ups, Contacts and Tasks in CRM, Students, Fee billing, Attendance and Timetable in ERP, Learning in LMS, and Staff and Payroll in HRMS. No page scrolls sideways.

### PLT-05 Jump to search with Ctrl+K

**Who:** Any staff member. **Where:** any list with a search box.
**Example:** On Leads, a counsellor presses Ctrl+K and starts typing a name straight away.

### PLT-06 Switch schools and see only that school’s records

**Who:** A person who works at more than one school, or the demo administrator. **Where:** the school name at the top left (**Switch schools**).
**Example:** At Maple Grove, Leads shows 26 enquiries including Aarav Sharma. After switching to Cedar Heights School the count changes and searching for Aarav Sharma finds nothing. Switching back shows Maple Grove's records again.

### PLT-07 See what needs doing on the ERP home page

**Who:** Any staff member with ERP access. **Where:** ERP home at `/erp`.
**Example:** The administrator opens ERP in the morning. The tiles show how many students are in school, what was received today and what is outstanding. **To do** lists the sections with no register, leave to decide, family messages, overdue fees and stock running low, and each line opens its page. A new school is told to create its first class section and to add its address.
**Checks:** each person sees only the parts their role covers.

### PLT-08 Move between apps with the tabs and fold the sidebar to icons

**Who:** Any staff member. **Where:** the tabs in the header (**Home**, **CRM**, **Operations** for ERP, **HR** for HRMS, **LMS**), and the sidebar button at the top left, on pages that have a sidebar.
**Example:** A counsellor in CRM presses **Operations** and ERP opens, with the line now under Operations. They fold the sidebar to icons for more room on the Students page. Pointing at an icon shows its name. The sidebar is still folded after opening **HR**, until they press the button again. On a phone the same tabs sit in a row under the school name.
**Checks:** a person sees tabs only for the apps their roles allow, no tab is marked on the school settings pages, and the header fits a 320-pixel screen.

## CRM: admissions and family communication

### CRM-01 Capture a new admission enquiry

**Who:** Admissions counsellor. **Where:** CRM → **Leads** → **New lead**.
**Example:** Lina Fernandes asks about Class 5 for her son Tejas, who attends Lakeside Primary. The counsellor enters Tejas Fernandes, Lina Fernandes, lina.f@example.org, the previous school and Class 5, and picks 7 May 2030 from the calendar as the follow-up date. Tejas appears in Leads as **New**.
**Checks:** the form asks how the family found the school, and an impossible date such as 31/02/2030 is refused with a message.

### CRM-02 Find enquiries with search, filters, pages and the board

**Who:** Admissions counsellor. **Where:** CRM → **Leads**.
**Example:** The counsellor pages through enquiries eight at a time, filters by **Admitted** to see only admitted families, filters by **Class 5**, searches for "Fernandes" to find one row, and switches to **Board view** to see Tejas in the New lane.

### CRM-03 Follow up an enquiry with a note and a new stage

**Who:** Admissions counsellor. **Where:** CRM → **Follow-ups** → the student → **Note** and **Edit lead**.
**Example:** After phoning Lina, the counsellor saves the note "Called, visit on Saturday", updates her email to lina.fernandes@example.org, adds her phone number and moves the stage to **Contacted**. Leads now shows Tejas as Contacted.

### CRM-04 Win an enquiry to open its admission case

**Who:** Admissions counsellor or administrator. **Where:** the lead → **Win**, then **Open admission case**.
**Example:** Tejas's family agrees to join. The counsellor presses **Win**: the lead gets a won deal and an admission case with a reference like ADM-2027-000003. Edit lead no longer offers Admitted; the case collects the form, documents and fee and then creates the student.

### CRM-05 Add a custom contact field, an assignment rule and a stage automation

**Who:** CRM Admin. **Where:** CRM → **CRM settings** → **Fields**, **Rules** and **Automation**.
**Example:** The admissions head adds a contact field "Sibling in school", a load-balanced rule "Walk-in rota" that shares walk-in enquiries across the counsellors in its pool (here Maya Roy), checks it with **Test with a lead**, and adds an automation that creates the task "Arrange visit" when a lead is new.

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
**Example:** The counsellor adds "Call about transport" for a lead, marks it completed, finds it under **Completed**, reopens it, and sees it back under **Open**. After its due date is moved to a day that has passed, the task is marked **Overdue** and counted on the **Overdue** tab.

### CRM-12 Turn an enquiry into a deal and open its admission case when won

**Who:** Admissions counsellor. **Where:** the lead → **Convert to deal**, then CRM → **Deals**.
**Example:** Aarav Sharma's family is considering Class 4. The counsellor creates the deal "Class 4 enrolment" worth ₹45,000. When the family agrees, the deal is set to **Won**, and **Open admission case →** on the deal opens Aarav's case on the Admissions desk.

### CRM-13 Review admissions reports and export them

**Who:** CRM Admin. **Where:** CRM → **Reports** → **Export CSV**.
**Example:** The admissions head opens Reports before the Monday meeting. It shows ₹45,000 won, how many enquiries were admitted and which families to call first. They choose one counsellor and the last 30 days to see that person's results, go back to all leads and download `<school>-admissions.csv` with student, guardian, source, stage, owner, response time, deal value and open tasks for each enquiry, including Tejas Fernandes.

### CRM-14 Share new enquiries across counsellors and cover someone who is away

**Who:** CRM Admin or CRM Manager. **Where:** CRM → **CRM settings** → **Rules** → **Team availability**.
**Example:** Maya Roy is away today. The admissions head marks her away, sees that a walk-in enquiry would now go to the school administrator, names Ananya Rao as the rule's backup owner, then marks Maya available again when she is back.

### CRM-15 Close a lead as lost and give it a new owner

**Who:** Admissions counsellor. **Where:** the lead → **Change owner** and **Edit lead**.
**Example:** A walk-in enquiry for Kavya Iyer goes to Maya Roy by the "Walk-in rota" rule. The family asks to deal with the office, so the counsellor moves it to Ananya Rao with that reason, which shows in the owner history. Later the family moves away, so the counsellor closes the lead as **Lost** with the reason "Moved to another city".

### CRM-16 Merge a lead that was entered twice

**Who:** Admissions counsellor. **Where:** CRM → **Contacts** → **Duplicates** → **Merge**.
**Example:** Ishaan Menon's mother calls twice and two counsellors each add a lead. The lead form warns about the possible duplicate. The counsellor opens Duplicates, keeps the first lead and merges the second into it, so the calls, tasks and files sit on one lead and the copy closes as lost.

### CRM-17 Count response deadlines in office hours and check alerts

**Who:** CRM Admin. **Where:** CRM → **CRM settings** → **Rules** → **Response hours**, and the **Alerts** button.
**Example:** The office is open Monday to Saturday, 9:00 to 17:00. The admissions head turns on office hours, so a Saturday evening enquiry is due on Monday morning, not at midnight. They open Alerts to see leads assigned to them and families who replied, scroll the list, close it with Escape or a click elsewhere, then turn office hours off again.

### CRM-18 Take enquiries from the school website and ads

**Who:** CRM Admin, then a family. **Where:** CRM → **CRM settings** → **Lead capture**, then `/apply/<school>/enquire`.
**Example:** The admissions head opens the enquiry form and makes a webhook key for Google Ads. Rhea Das's father clicks a Facebook ad for the open day and fills in the short form. A new lead for Rhea appears with source Website, campaign "Open day" and "facebook" under Came from, already owned by a counsellor.

### CRM-19 Move or reassign many leads at once

**Who:** CRM Admin or CRM Manager. **Where:** CRM → **Leads** → tick leads → **Change stage**, **Change owner** or **Send message**.
**Example:** After the open day the admissions head ticks two leads, moves them to Contacted in one step, then gives both to Ananya Rao.

### CRM-20 Compare campaigns by cost per admission

**Who:** CRM Admin or CRM Manager. **Where:** CRM → **CRM settings** → **Campaigns**, then **Reports**.
**Example:** The school spent ₹25,000 on Facebook ads for its open day. The admissions head adds the "Open day" campaign with that spend. Rhea Das's lead, which came from the ad, counts towards it, and Reports shows the campaign's leads, admissions and cost per lead.

### CRM-21 Book a campus visit and follow up automatically

**Who:** CRM Admin, then an admissions counsellor. **Where:** CRM → **CRM settings** → **Automation** → **New sequence**, then the lead → **Book visit**.
**Example:** The admissions head sets up a "Visit follow-up" sequence that sends a WhatsApp thank-you on the day of the visit. A counsellor books a campus tour for Zara Khan with Maya Roy. The lead moves to Visit scheduled and the sequence starts. The family calls to say they will join, so the counsellor stops the sequence, then records the visit as Attended. A visit that is still to come cannot be marked, so for a family that came early they first enter the real day. That raises Zara's lead score.

### CRM-22 Pay a referral reward when a referred family joins

**Who:** Admissions counsellor, then CRM Admin. **Where:** the lead form → **Referred by**, then the lead → **Mark reward given**.
**Example:** Asha Nair, a Class 5 parent, refers Kabir Sen. When Kabir is admitted the reward becomes due and the admissions head records it as given.

### CRM-23 Save a filtered view of leads

**Who:** Admissions counsellor. **Where:** CRM → **Leads** → filters → **Save view**.
**Example:** Each morning a counsellor checks new Website leads. They filter Leads by source Website, show 25 rows a page and save the view as "Website leads". The next day they pick it from **Saved views** instead of setting the filters again, and delete it when the open day is over.

### CRM-24 Install CampusWeave as an app

**Who:** Any staff member or family. **Where:** the browser's **Install app** or **Add to Home Screen**.
**Example:** The admissions head installs CampusWeave on her phone. It opens in its own window with the CampusWeave icon, starting at the workspace.

### CRM-25 Add photos of a child and a guardian to a lead

**Who:** CRM User, Manager or Admin. **Where:** a lead → the round photo beside the child's or guardian's name.
**Example:** The counsellor adds a photo of the child and one of the guardian. They replace the initials in the lead list, the inbox and **Contacts**, and follow the child into the student record on admission.

### CRM-26 Choose how messages reach families

**Who:** Admin or CRM Admin. **Where:** CRM → **CRM settings** → **Messaging**.
**Example:** Maple Grove wants email first and SMS second, and no WhatsApp. The administrator sets that order, picks MSG91 for SMS and pastes the school's review link. They then open the **Review request**, read the preview of what a family gets, and turn it on for five days after an admission, by SMS only. Wording that drops the review link is refused.

### CRM-27 Send a message by hand when no channel can

**Who:** CRM User, Manager or Admin. **Where:** CRM → **Tasks** → **Needs sending**.
**Example:** Zoya Merchant's deal is won, and the school has no channel connected. The finished message with the form link waits in the list. The counsellor presses **Open WhatsApp**, sends it from the office phone and presses **Mark as sent**.

### CRM-28 Upload a list of leads and undo it

**Who:** CRM Admin or CRM Manager. **Where:** CRM → **Leads** → **Upload leads**.
**Example:** After an education fair the admissions head gets a list with only names and mobile numbers. They paste it, check the columns and see that one number is too short. The two good rows become leads in New from "Pune education fair". The list turns out to be last year's, so they open **Past uploads** and undo it.

### CRM-29 Download leads

**Who:** CRM Admin. **Where:** CRM → **Leads** → **Download**.
**Example:** The admissions head filters Leads by source Website and downloads them for a mail merge. The download is recorded in the audit log with their name and IP address.

### CRM-30 See who did what on a new lead and what to do next

**Who:** Admissions counsellor. **Where:** CRM → **Leads** → the lead.
**Example:** Nisha Rao phones about Class 4 for her son Dev. The lead shows the note with its author and time, when the first reply is due, that no follow-up date is set and how the score of 30 adds up. The counsellor has already phoned Nisha from the office, so they press **Mark as replied**. Under **Next steps** the counsellor presses **Set a follow-up date** and corrects the note. **Activity** shows what changed, who changed it and when.

### CRM-31 See only the channels the school has set up

**Who:** CRM Admin. **Where:** CRM → **Inbox**.
**Example:** The school has connected no accounts yet, so the Inbox offers only **Note** and a link to **Set up channels**. Once Gmail is connected, **Email** appears. WhatsApp and Call stay hidden.

### CRM-32 Keep writing to one family while others get in touch

**Who:** Admissions counsellor. **Where:** CRM → **Inbox**.
**Example:** The counsellor is writing to one family when another conversation moves to the top of the list. The open conversation and the draft stay where they are, so the message cannot reach the wrong family. The owner filter lists only staff, never the automation.

### CRM-33 Edit the same lead from two desks

**Who:** Two admissions counsellors. **Where:** CRM → **Leads** → the lead → **Edit lead**.
**Example:** Both open Dev Rao's lead. One adds the city and the other the relationship, and both changes are kept. When both change the city, the second counsellor is told, keeps what they typed, and saves again to use it. **Cancel** keeps the first counsellor's change, and the page behind shows it.

### CRM-34 Close a lead by losing its deal, and reopen it

**Who:** Admissions counsellor. **Where:** CRM → **Deals** → **Edit deal**.
**Example:** Rohan Pillai's family chooses a school nearer home. The counsellor sets the deal to **Lost** with the reason. The lead closes as Lost with the same reason, so it leaves the call list and counts in the reports. When the family returns, moving the deal back to **Qualified** reopens the lead as Contacted.

### CRM-35 Change one deal, task and owner from two desks

**Who:** Two admissions counsellors. **Where:** CRM → **Leads** → the lead.
**Example:** Both open Tanvi Kulkarni's deal. One changes the value and the other the probability, and both changes are kept. When both rename the same task, the second counsellor is told, keeps what they typed, and saves again to use it. When both give the lead to someone, the second is told who has it now.

### CRM-36 Add the same family from two desks

**Who:** Two people at the front desk. **Where:** CRM → **Leads** → **New lead**.
**Example:** Mita Bose has phoned and then walks in, so two people type Ishaan Bose at the same time. One lead is saved. The other person is told that Ishaan is already a lead and who has it. This also works when that lead belongs to a counsellor whose leads they cannot open.

### CRM-37 Enquire for a second child of the same family

**Who:** Parent. **Where:** the school's enquiry form, `/apply/<school>/enquire`.
**Example:** Leena Thomas asks about Class 1 for Neil. On the thank-you page they press **Enquire for another child**, and only type Nora's name and class. The school gets two leads. If Leena asks about Neil again, no third lead appears: Neil's lead shows **Enquired again** with the new question.

### CRM-38 Add a connector account from the settings

**Who:** School administrator. **Where:** CRM → **CRM settings** → **Connectors**.
**Example:** The connectors are grouped as **Email**, **Calls and SMS** and **Live messaging**, each with a note about what it turns on. The administrator presses **Configure** on Gmail, enters the client ID, client secret and refresh token, and saves. Gmail then shows as on, and nobody changes the server.

### CRM-39 Start the day from the CRM home

**Who:** Counsellor, manager or administrator. **Where:** CRM, its first page, and CRM settings → **Rules** → **Requests from families**.
**Example:** The counsellor sees how many emails are new, which parent requests are open, what is due today and what is overdue, with the most pressing first and the day's visits beside it. A press on **Due today** shows only that. A manager switches to **Everyone**. The administrator changes the time to resolve a request to two school days and back.

## ERP: students and guardians

### STU-01 Correct a student’s name and date of birth

**Who:** ERP Admin or administrator. **Where:** ERP → **Students** → the student's name → **Edit student details**.
**Example:** The birth certificate shows Tejas's full name. The office corrects it to Tejas A Fernandes and enters 04/02/2015 as his birth date. The change is kept after a reload. Fees, placements and progress stay with the same student.

### STU-02 Verify a guardian and add another one

**Who:** ERP Admin. **Where:** the student record → **Verify guardian** and **Add guardian**.
**Example:** After checking Lina's identity, the office verifies her. They add Tejas's aunt, Demo Aunt, mobile 9000000002, as a second guardian, whose link starts as **Pending**.

### STU-03 Link a sibling to a guardian already on file

**Who:** ERP Admin. **Where:** another student's record → **Link existing guardian**.
**Example:** The aunt is also the mother of Anaya Gupta. On Anaya's record the office searches for Tejas, picks Demo Aunt from the matches and links her as Mother. Her card shows "Linked to 2 students". Verifying and then revoking the link for Anaya does not affect Tejas, and the revoked link can be restored.

### STU-04 Create a class section with a seat limit

**Who:** ERP Admin. **Where:** ERP → **Students** → **Create section**.
**Example:** The office creates section A of Class 5 for 2026 with two seats.
**Checks:** a name with symbols such as "A?" is refused.

### STU-05 Place a student in a section with a roll number

**Who:** ERP Admin. **Where:** the student's row → **Assign placement** or **Edit placement**.
**Example:** The form suggests roll number 1 because Class 5 · A is empty. The office gives Tejas 7 instead, which is corrected to 8. He no longer appears under **Pending placement**, and **View students in Class 5 · A** lists him alone.

### STU-06 Record a payment for the admission fee

**Who:** Accounts Manager. **Where:** ERP → **Fee billing** → the **Admission** bill → **Record payment**.
**Example:** Lina pays the ₹2,500 admission fee at the counter. The office finds the bill by her son's name, records the payment and the bill shows **Paid**. The old address `/erp/fees` opens Fee billing.

### STU-07 Add a photo to a student record

**Who:** ERP Admin. **Where:** ERP → **Students** → a student → the round photo beside the name.
**Example:** The office adds Tejas's photo. It shows in the roster, on the **Certificates** page and on his ID card.

### STU-08 Rename a section and change its seats

**Who:** ERP Admin. **Where:** ERP → **Students** → **Manage section** on the section's card → **Details**.
**Example:** The office created section RSE of Class 5 with one seat. They correct the name to ROSE and give it 20 seats.
**Checks:** a name that the class already uses is refused.

### STU-09 Fill a section, move students and empty it again

**Who:** ERP Admin. **Where:** **Manage section** → **Students**.
**Example:** The office selects every Class 10 student who has no section and adds them to ROSE in one step. Roll numbers follow the last one, in name order. Anaya Gupta and Neha Shah are then moved together to section LILY, where Anaya is given roll number 15. When they are taken out of LILY they wait for a section again, and the office deletes both empty sections.
**Checks:** a section with students in it cannot be deleted.

### STU-10 Run a preschool class beside the school

**Who:** ERP Admin. **Where:** ERP → **Students** → class filter → **Create section**.
**Example:** The school starts a preschool. The office picks LKG in the class filter and creates section BEES with 15 seats. The section appears as LKG · BEES. Playgroup, Nursery and UKG work the same way.

### STU-11 Move a class to the next academic year

**Who:** ERP Admin. **Where:** **Manage section** → **Students** → tick students → **Next year**.
**Example:** The school imports two Class 11 students with **Import students**, which raises no fee, and places them in section OLD. At the end of the year the office ticks everyone and presses **Next year**. Class 12 has no section for 2027–28, so they create NEW from the same place. It has one seat, so moving both is refused. Ravi goes up to Class 12 and Zoya stays to repeat Class 11. Marks, attendance and fees stay on each record.
**Checks:** either every chosen student moves or none does, and roll numbers follow this year's order.

### STU-12 Import students with the numbers they already have

**Who:** ERP Admin. **Where:** ERP → **Students** → **Import students**.
**Example:** The school moves from another system. Its file has admission number 2021/145, section Iris, roll 7, gender, blood group, address, category and a medical note for Meera Pillai, and leaves Kabir's roll number empty. Kabir's section Rose does not exist, so nothing is saved until the file is corrected. Meera keeps 2021/145 and roll 7, and Kabir gets the next free roll. Later the office changes Meera's blood group and number in the student record.
**Checks:** two students cannot have the same admission number.

### STU-13 Join the repeated records of one parent

**Who:** ERP Admin. **Where:** ERP → **Students** → **Repeated parents**.
**Example:** Tara Dutta was added once with Ira and once with Neel. **Repeated parents (1)** shows both records with their children. The office chooses **Join 2 records**. Ira and Neel now share one guardian and are listed as brother and sister.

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
**Checks:** a ₹1,400 credit against a ₹1,500 debit is refused until both sides match. Before any amount is typed, the total says **Enter the amounts** and not **Balanced**.

### FIN-07 Read the trial balance, income statement and balance sheet

**Who:** Accounts Manager or Accounts User. **Where:** **Accounting** → **Trial balance**, **Income and expenditure**, **Balance sheet**.
**Example:** The bursar checks that 1200 Fees receivable appears in the trial balance, sees the surplus for the year, and confirms that total assets equal liabilities and funds. **From** and **To** limit every report and the journal to some days of the year. Choosing an account in a report opens its entries.

### FIN-08 Add an account to the chart of accounts

**Who:** Accounts Manager. **Where:** **Accounting** → **Accounts** → **New account**.
**Example:** The accountant adds 5100 Sports for sports day costs. It appears at once under Expenses with no entries yet, while the other unused accounts stay behind **Show more accounts without entries**. Cedar Heights School keeps its own chart and does not see it.

### FIN-09 Collect one payment across a student’s open bills

**Who:** Accounts Manager or front office. **Where:** ERP → **Fee billing** → **Collect payment**.
**Example:** Lina pays ₹1,000 at the counter. The cashier finds Tejas by surname, ticks his Term 1 bill, enters ₹1,000 and records one receipt. The bill drops to ₹14,000.

### FIN-10 Apply late fees and check the day’s collection

**Who:** Accounts Manager. **Where:** **Fee billing** → **Apply late fees** and **Collections**.
**Example:** The accountant runs late fees. No bill is overdue yet, so none is added. **Collections** shows the day's receipts, including Tejas's ₹1,000, and no online payments so far.

### FIN-11 Add what a family owed before the school joined

**Who:** Accounts Manager. **Where:** ERP → **Fee billing** → **Add previous dues**.
**Example:** Tejas's family still owes ₹4,500 for the last term of the year before. The accountant adds it with the day it was due. It joins the bills as **Overdue** and does not count as this year's income. It was only an example, so the bill is cancelled.
**Checks:** an amount in words is refused.

### FIN-12 Import previous dues from a spreadsheet

**Who:** Accounts Manager. **Where:** **Fee billing** → **Import previous dues**.
**Example:** The office keeps its old dues in a spreadsheet and saves it as a CSV file with admission numbers and amounts. After the mistakes are fixed, one row is ready and is imported.
**Checks:** an unknown admission number, a name that does not match the number and a balance date in the future are refused before anything is saved.

### FIN-13 Bill a class in three terms at once

**Who:** Accounts Manager. **Where:** **Fee billing** → **New fee plan** → **Families pay**, then **Issue bills**.
**Example:** The lab fee of ₹3,000 for Class 5 is paid in three terms. The accountant chooses **In 3 terms**, names them, and issues all the instalments at once. Each term has its own bill and due date.

### FIN-14 Let one student pay in two terms and see who has paid

**Who:** Accounts Manager. **Where:** **Fee billing** → **Term fees** → **Set terms**.
**Example:** Lina asks to pay the lab fee in two parts, ₹2,000 now and ₹1,000 later. The accountant sets the two terms for Tejas. His three unpaid bills are cancelled and two new ones take their place. The page shows each student's terms as paid, due or overdue.
**Checks:** terms that do not add up to what is owed are refused.

### FIN-15 Remind a family about their fees

**Who:** Accounts Manager. **Where:** **Fee billing** → **Term fees** → **Remind**, also on a bill and under **Collections**.
**Example:** The accountant reminds Tejas's family about the next term. Nobody in the family is verified yet, so the page says that they could not be reached. Once a guardian is verified, the reminder goes out and the day of it is shown.
**Checks:** a second reminder on the same day is not sent.

### FIN-16 Download a bill and a receipt as PDF

**Who:** Anybody who can see the bill. **Where:** a bill in **Fee billing**, the student record, **Portal** → **Fees**, the phone app and the payments of an admission case.
**Example:** The accountant downloads Tejas's Term 1 bill and the receipt of his payment.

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

### HR-08 Import staff records from a spreadsheet

**Who:** HR Manager. **Where:** HRMS → **Staff** → **Import staff**.
**Example:** HR uploads a CSV with code, name, designation, department and joining date. A row with the code "T 9" is flagged and nothing is saved. After fixing it to T-014, the preview shows 1 of 1 rows ready and Farah Qureshi, Teacher, is added.

### HR-09 Complete a staff member’s profile

**Who:** HR Manager. **Where:** HRMS → **Staff** → the person's name.
**Example:** HR sets Ananya Rao to Teaching and Permanent, reporting to Farah Qureshi, with probation until 1 Oct 2020. Under **Personal details** HR adds her date of birth, phone, address and her brother as emergency contact. Ananya sees the same under **My HR** → **My details**, read only.
**Checks:** probation cannot end before the joining date, and an emergency contact needs a name, a relationship and a phone number.

### HR-10 Read the staff reports and download one

**Who:** HR Manager, and a school administrator for the download. **Where:** HRMS → **Staff reports**.
**Example:** The probation report says Ananya's confirmation is overdue. The attendance register shows the month day by day, and the salary register shows her net pay of ₹48,199.50. The administrator downloads it as a CSV.
**Checks:** wide reports scroll inside their own box on a phone.

### HR-11 Turn off the sign-in of someone who has left

**Who:** HR Manager. **Where:** HRMS → **Staff** → **Edit**.
**Example:** Farah Qureshi's last day was yesterday. HR enters it, the list shows **Turned off** beside her sign-in, and she can no longer sign in.

### HR-12 Add bank and tax numbers of a staff member

**Who:** HR Manager. **Where:** HRMS → **Staff** → the person's name → **Add numbers**.
**Example:** HR adds Ananya's bank account at HDFC0001234, her PAN and her UAN. The profile shows only the last four characters, such as •••• 7890. **Show numbers** opens them in full and writes that in the audit log. Ananya sees the masked numbers under **My HR** → **My details**.
**Checks:** the account number is typed twice, and a PAN must be that of a person.

### HR-13 Record qualifications and earlier jobs

**Who:** HR Manager. **Where:** HRMS → **Staff** → the person's name → **Edit qualifications**.
**Example:** HR adds that Ananya can teach English and Art, her B.Ed of 2008 and three years as English teacher at Lakeside School. The profile adds those years to her years here and shows her teaching experience.
**Checks:** a job cannot end before it starts.

### HR-14 Keep a contract and renew it before it ends

**Who:** HR Manager. **Where:** HRMS → **Staff** → the person's name → **Add document**.
**Example:** Ananya's contract ends in 10 days. HR saves its dates with the signed PDF and lets her open it in My HR. The HRMS home page lists it under what waits and the **Contracts and documents** report shows the days left. HR chooses **Renew**, enters the new last day, and the reminder goes away.
**Checks:** a file whose contents are not a PDF, JPG or PNG is refused.

### HR-15 Promote a staff member and keep the history

**Who:** HR Manager. **Where:** HRMS → **Staff** → the person's name → **Promote or transfer**.
**Example:** Ananya becomes Senior principal today, with the letter number as a note. Her record shows the new role and the history shows what it was before.
**Checks:** a change without a new role, department or branch is refused.

### HR-16 Print staff ID cards

**Who:** HR Manager. **Where:** HRMS → **Staff** → **ID cards**, or **ID card** on a profile.
**Example:** HR opens the cards of everyone in the list, with photo, role, staff number, blood group and emergency phone, and prints them two in a row.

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

### SUP-07 Put a uniform and a book on sale

**Who:** Accounts Manager. **Where:** ERP → **Uniforms and books** → **New item**.
**Example:** The bursar adds School shirt in sizes 28 at ₹450 and 30 at ₹480, and a Maths book at ₹200. Each size is also a stock item, so the opening stock is entered with **Count** in Stock.
**Checks:** two sizes with the same name are refused.

### SUP-08 Sell uniforms and books to a student

**Who:** Accounts Manager. **Where:** **Uniforms and books** → **Sell to a student**.
**Example:** Tejas Fernandes takes two size 28 shirts and a Maths book, ₹1,100 in total, to be paid later. The bill joins his fees and the items leave stock.

### SUP-09 Exchange a size and undo a sale

**Who:** Accounts Manager. **Where:** the student's bill → **Take back** and **Hand over**.
**Example:** One shirt is too small. The bursar takes it back and hands over a size 30. Later the family returns everything, so the bill is cancelled.
**Checks:** the bill cannot be cancelled while the student still has the items.

### SUP-10 Include uniforms and books in a fee plan

**Who:** Accounts Manager. **Where:** **Fee billing** → **New fee plan** → **Include a uniform or book**.
**Example:** The Class 5 uniform fee of ₹900 includes two shirts. After the bills are issued, the student is listed under **To hand over**. The bursar chooses the size and hands them over.

### SUP-11 Add what the school owed a supplier before it joined

**Who:** Accounts Manager. **Where:** **Purchasing** → **Suppliers** → **Add previous dues**.
**Example:** The school had not paid Scholar Supplies' bill OLD-12 of ₹8,000 when it started here. The bursar adds it, sees it as **Overdue** and pays it. Stock and this year's spending do not change.

## ERP: transport, hostel and notices

### SVC-01 Set up a bus route with stops

**Who:** Transport officer (administrator). **Where:** ERP → **Transport** → **New route**.
**Example:** The officer creates North route on vehicle TS 00 AB 1234 with 1 seat and a ₹1,500 fee per bill, with stops Lake View (07:30 pickup, 15:45 drop) and Old Market (07:40, 15:35).
**Checks:** a second stop named "Lake view" is refused because stop names must differ.

### SVC-02 Give a student a bus place and bill the riders

**Who:** Transport officer. **Where:** **Transport** → **Add student**, **Routes** → **Issue bills**.
**Example:** A student is given a seat from Old Market, so the route shows 1 of 1 seats used. The officer issues "Bus, April" bills, which appear in Fee billing.

### SVC-06 Put the school and the stops on a map

**Who:** Transport officer. **Where:** **Transport** → **School location**, and **Routes** → **Edit**.
**Example:** The officer clicks the school on the map, then corrects it by pasting 17.4319, 78.4073. On North route Lake View gets a pasted location, Old Market is placed with a click, and Imran Shaikh, who has the Driver role, is chosen as the driver.
**Checks:** words in place of the two numbers are refused, and everything is still there when the route is opened again.

### SVC-03 Give a student a hostel bed and end the place

**Who:** Hostel warden (administrator). **Where:** ERP → **Hostel**.
**Example:** The warden adds room 101 in Block A with 2 beds, gives a student a bed, and later ends the place. The stay is kept under **Past**.

### SVC-04 Publish a notice to everyone

**Who:** Administrator. **Where:** ERP → **Notices** → **New notice**.
**Example:** The office posts "Sports day" with "Wear house colours. Gates open at 8." for Everyone. It shows on the ERP home and, in POR-02, in the parent portal.

### SVC-05 Pin school news to the My apps home page

**Who:** Administrator. **Where:** ERP → **Notices** → **New notice**, then **My apps** at `/`.
**Example:** The office posts "Annual day" as an **Event**, ticks **Pin to the top of My apps as a banner** and saves. On My apps, below the app cards, School news shows Annual day as the banner and Sports day as a card. **Manage notices** goes back to Notices.
**Checks:** My apps has no sidebar; the app cards and school settings shortcuts are the navigation.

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

### POR-06 Pay a bill online as a parent

**Who:** Parent. **Where:** Portal → **Fees** → **Pay … online**.
**Example:** Lina pays Tejas's Term 1 balance online. In the demo the payment goes through a sandbox and no money moves. A first attempt set to fail says nothing was charged. The second attempt succeeds and the bill shows **Paid online**. Tejas sees the payment in his portal but has no pay button.

## Portal: messages and alerts

### MSG-01 Write to the school office and get a reply

**Who:** Parent, and office staff. **Where:** Portal → **Messages** → **New message**, and ERP → **Family messages**.
**Example:** Lina asks "Has the morning pickup time changed?" under the subject Bus pickup. The office opens the conversation in ERP, which shows when the request is due, and replies "No, it is still 7:40.", which Lina reads in the portal.

### MSG-02 Choose which alerts families get and check delivery

**Who:** Administrator. **Where:** ERP → **Notifications** → **Templates** and **Delivery log**.
**Example:** The office turns on the Leave decision email with the text "Leave for {student}: {status}.". Because no email connector is saved yet, a note says those emails will be logged as skipped. The delivery log shows the in-app alert "New message about Tejas A Fernandes".

### MSG-03 Read, mute and clear alerts as a parent

**Who:** Parent. **Where:** Portal → **Alerts**.
**Example:** Lina sees the new-message alert, turns off in-app alerts for notices (SMS stays unavailable until the school sets it up), and marks everything read. The page fits her phone.

### MSG-04 Resolve what a parent asked within a school day

**Who:** Parent, and the colleague who handles requests. **Where:** Portal → **Messages**, and CRM → **Support**.
**Example:** Lina writes that the bus fee was taken twice and sees **Received**. The office opens the request from the CRM home, leaves a private note that Lina never sees, and asks which card she used, which stops the clock. Lina answers, the office marks the request as resolved, and Lina sees **Resolved**.

## Portal: ending access

### POR-07 Remove a family member’s access

**Who:** Administrator. **Where:** the student record → **Unlink sign-in**.
**Example:** The office unlinks the parent sign-in. On her next page load, the parent sees "No student is linked to your sign-in yet."

## Sign-in security and the audit log

### SEC-01 Review the audit log

**Who:** School administrator. **Where:** My apps → **Audit log**.
**Example:** The administrator checks who changed Portal Parent's account, filters by **Sign-in** and the username portalparent to see only that person's sign-ins, and reads the log on a phone. A record change names the person it is about, such as **Changed student** with the student's name. They download the filtered list. The type **Download** then shows who downloaded it, how many rows, the filters and the IP address.

### SEC-02 End a member’s session from another device

**Who:** School administrator. **Where:** **Audit log** → **Sessions**.
**Example:** A parent reports a lost phone. The administrator ends one of Portal Parent's sessions, which signs that device out on its next request.

### SEC-03 Turn on two-step sign-in and sign in with a code

**Who:** Any member with a password. **Where:** My apps → **Security** → **Turn on**.
**Example:** The administrator confirms their password (a wrong one is refused), scans the setup key into an authenticator app, enters its code and saves the eight recovery codes. Signing in on another tab now asks for a fresh code after the password. They then turn two-step sign-in off again.

### SEC-04 Sign in as a parent with a one-time code

**Who:** Parent. **Where:** **Security** → **Add mobile**, then sign-in → **One-time code**.
**Example:** Lina adds +91 98123 45678 as her recovery mobile (a 5-digit number is refused). After signing out she chooses **One-time code**, types her mobile number and signs in with the six-digit code. Her email or username works too. The demo shows the message on screen instead of sending it.

### SEC-05 Recover a forgotten password as a parent

**Who:** Parent or student. **Where:** `/family/maple` → **Forgot password?**.
**Example:** Lina forgot her password. She types her mobile number, enters the six-digit code (a wrong one is refused) and gets a new ready-made password, shown once. She would rather have her own, so she does it again with **Choose my own password**. Earlier sign-ins end.

### SEC-06 Choose how families sign in

**Who:** Admin or CRM Admin. **Where:** CRM → **CRM settings** → **Messaging** → **Channels and SMS** → **Change**.
**Example:** The school turns one-time codes off, so parents and students use a password only, and asking for a code is refused. Turning both ways off is refused. The office then turns codes on again.

## LMS: teaching and learning

LMS-02 onwards use the sample Class 7 LMS that `pnpm demo:learning` adds: teacher Leela Menon, students including Tanvi Rao and Rehan Gill, and Tanvi's parent Suresh Rao.

### LMS-01 Write a library article as an administrator

**Who:** Administrator, Moderator, Course Creator or Teacher. **Where:** LMS → **Library** → **Add to library**.
**Example:** The administrator chooses **Article**, writes "Welcome to the library" and opens it. The item is then deleted and the library is empty again.
**Checks:** a book, document, video or audio item needs a file or a link.

### LMS-02 See today’s lectures and work to mark as a teacher

**Who:** Teacher. **Where:** LMS home.
**Example:** Leela signs in and sees the lecture that is on now, her two classes, and one answer waiting to be marked.

### LMS-03 Plan next week’s lecture and share its recording as a teacher

**Who:** Teacher. **Where:** LMS → the class → **Lectures** → **Next week**.
**Example:** In Science for Class 7 LMS, Leela sees this week's note "Bring a torch and a ruler.", moves to next week and links the first lecture to the lesson Shadows. The topic fills in as Shadows, she adds the recording link https://video.example.com/1, and the lecture shows **Watch the recording**.

### LMS-04 Organise units and lessons as a teacher

**Who:** Teacher or Course Creator. **Where:** the class → **Lessons**.
**Example:** Leela adds the unit Sound and the lesson Echoes, visible to students, linking https://example.com/echo. She attaches a picture, Echo.png, which students can open in the lesson. A PDF whose contents are not really a PDF is refused before upload. She moves Sound up. Deleting Sound is refused while it still has lessons.
**Checks:** a unit needs a title, a lesson needs text, a link or a file, and a link must start with https://.

### LMS-05 Follow each student’s progress as a teacher

**Who:** Teacher. **Where:** the class → **Students**.
**Example:** Leela sees that Tanvi Rao has finished 1 of 4 lessons.

### LMS-06 Set a quiz as a teacher

**Who:** Teacher. **Where:** the class → **Classwork** → **New classwork**.
**Example:** Leela creates the quiz "Sound quiz" with the question "An echo is" and the options Reflected sound and A bright light, and a 5-minute time limit. She saves the question to the question bank for later quizzes.
**Checks:** two identical options are refused.

### LMS-07 Mark an assignment and give feedback as a teacher

**Who:** Teacher or Batch Evaluator. **Where:** LMS → **Classwork** → **To mark**.
**Example:** Leela opens "Draw a shadow experiment", marks Rehan Gill 8.5 of 10 with the feedback "Clear and careful.". Work with answers cannot be deleted.
**Checks:** 11 out of 10 is refused.

### LMS-08 Read lessons and track progress as a student

**Who:** Student. **Where:** LMS home → the subject.
**Example:** Tanvi sees "Light check" in Work to do. Opening Science takes her to her first unfinished lesson, Shadows, where she opens the Shadows worksheet.pdf file. She marks it done (2 of 4), changes her mind (1 of 4), goes back to How light travels, and reads this week's lecture note.

### LMS-09 Take a quiz as a student

**Who:** Student. **Where:** the subject → **Classwork** → the quiz.
**Example:** Tanvi answers Straight lines using the arrow keys. Handing in with one question blank asks first, so she cancels, answers A book and hands in, scoring 5 of 5. The correct answers stay hidden until the due date.

### LMS-10 Hand in and change an assignment as a student

**Who:** Student. **Where:** the subject → **Classwork** → the assignment.
**Example:** Tanvi hands in "My first try" with her notes file Notes.txt attached, then uses **Change answer** to hand in "A bigger shadow near the torch." before it is marked.
**Checks:** an empty answer is refused.

### LMS-11 Follow a child’s classwork as a parent

**Who:** Parent. **Where:** LMS home and **My classes**.
**Example:** Suresh Rao sees "Fractions worksheet" and that Tanvi has not handed it in, without a Hand in button. In Science they see which lessons are not finished, without a Mark as done button.

### LMS-12 Switch between teaching and family views

**Who:** A teacher who is also a parent. **Where:** LMS home → **Teaching** and **Family**.
**Example:** Nila Das has the Education User and Parent roles. With no classes or linked children yet, both views say so, and she can switch between them.

### LMS-13 Set the online class link as a teacher

**Who:** Teacher. **Where:** the class → **Online class**.
**Example:** Leela saves https://meet.example.com/science as the meeting link for Science. Students get a **Join** button shortly before each lecture. A link without https:// is refused.

### LMS-14 Answer a question in the class discussion as a teacher

**Who:** Teacher. **Where:** the class → **Discussion**.
**Example:** Rehan asked "Why is my shadow longer at 5 pm?". Leela replies "The sun is lower then." using only the keyboard to send it.

### LMS-15 Keep a question bank as a teacher

**Who:** Teacher. **Where:** the class → **Question bank**.
**Example:** Leela tags the saved question "An echo is" with the topic Sound so she can find it for the next quiz.

### LMS-16 Create a self-paced course and its final test

**Who:** Teacher or Course Creator. **Where:** LMS → **Courses**.
**Example:** Leela starts the course Chess club with the unit Openings. Publishing it is refused until it has a published lesson. In the ready-made Study skills course for Classes 6 to 12 she raises the final test pass mark to 100%.

### LMS-17 Ask a question in the class discussion as a student

**Who:** Student. **Where:** the subject → **Discussion**.
**Example:** Tanvi reads Leela's reply to Rehan, asks "Can I use a lamp?", then removes her own post. She cannot remove Rehan's.

### LMS-18 Take a timed quiz as a student

**Who:** Student. **Where:** LMS → **Classwork** → **To do**.
**Example:** Tanvi opens "Fractions in ten minutes". The questions stay hidden until she presses **Start**. She answers 3/4, reloads the page and finds the answer and the timer kept. When the ten minutes run out the quiz hands itself in and shows 2 of 4 marks.

### LMS-19 Finish a course and print the certificate as a student

**Who:** Student. **Where:** LMS → **Courses** → Study skills.
**Example:** The final test opens only after Tanvi finishes both lessons. Her first try scores 50%, below the 100% pass mark, and leaving a question blank is refused. On her second try she passes, sees **Course completed** and prints her certificate of completion.

### LMS-20 Read class announcements as a parent

**Who:** Parent. **Where:** LMS → **My classes** → the subject → **Announcements**.
**Example:** Suresh Rao reads that the class should bring some thick card for the next lecture. Parents do not see the students' discussion or the Join link.

### LMS-21 Create a quiz for a lesson with AI as a teacher

**Who:** Teacher. **Where:** the class → **Lessons** → **Add quiz** beside a lesson, or LMS → **Create a quiz**.
**Example:** Leela presses **Add quiz** beside Echoes, enters the topic "Echoes in a hall" and asks for 5 questions. They appear in the form with four options, the correct answer and the reason. She removes one, rewrites another and saves. The quiz now belongs to the lesson Echoes.
**Checks:** 25 questions at once are refused. Enter in the AI box asks for questions and does not save the quiz. Students see nothing until the quiz is saved.

### LMS-22 Finish a lesson by taking its quiz as a student

**Who:** Student. **Where:** the subject → the lesson → **Take the quiz**.
**Example:** Tanvi opens Echoes and takes the quiz at its end, one question at a time. Handing it in shows her marks, the correct answers and why each is right, and the lesson counts as finished.
**Checks:** a lesson with an open quiz has no **Mark as done** button, and a lesson finished by a quiz cannot be marked as not done.

### LMS-23 See how the class did in a quiz as a teacher

**Who:** Teacher. **Where:** LMS → **Quiz results**, or the class → **Lessons** → the quiz.
**Example:** Leela sees that 1 of 3 students took Mirrors check, who has not, the average, highest and lowest marks, and that one student chose 60° where the answer is 30°. She asks AI what to teach again, and opens a practice quiz that starts from the missed question.

### LMS-24 Add a book and a film to the library as a teacher

**Who:** Teacher. **Where:** LMS → **Library** → **Add to library**.
**Example:** Leela uploads the PDF Sound basics for Science, Classes 6 to 8. Its first page becomes the cover and its file name the title. She then adds a film by its link, keeps it as a draft, and shows it to students later.
**Checks:** a link must start with https://. Students do not see a draft.

### LMS-25 Read a library book as a student

**Who:** Student. **Where:** LMS → **Library**.
**Example:** Tanvi opens The Shadow Team, jumps to the second chapter from the contents, makes the text larger and saves the book for later. When she returns, **Continue** opens it where she stopped. She searches for "sound" and turns the pages of a PDF with the arrow keys.
**Checks:** only items for her own class are listed, and the readers fit a phone.

### LMS-26 Open the library for a child as a parent

**Who:** Parent. **Where:** LMS → **Library**.
**Example:** Suresh Rao reads an article from the shelf for Tanvi's class. He does not see how far she has read.

### LMS-27 Write a course with a video, slides and questions as a teacher

**Who:** Teacher or Course Creator. **Where:** LMS → **Courses** → **New course**.
**Example:** Leela writes Fire drill with three lessons. A video has captions from an .srt file and stops at 0:03 for a question, two slides are typed in the app and checked with **Preview as a student**, and two more come from a PDF. She publishes it as **Mandatory** for section 7 LMS only. An empty slide, a time such as "0:0x", captions without times and no chosen section are refused.

### LMS-28 Finish a mandatory course with a video and slides as a student

**Who:** Student. **Where:** LMS home → **Mandatory courses**.
**Example:** Tanvi opens Stay safe online. She cannot skip ahead in the video. It stops for a question, her first answer is wrong and her second is right. Then she goes through the slides with the arrow keys, answers their question, reads the last lesson and receives a certificate. The course leaves her LMS home page.

### LMS-29 See who is behind in a mandatory course

**Who:** The teacher who wrote the course, a Course Creator or an administrator. **Where:** the course → **Students**.
**Example:** Leela sees Tanvi as Completed and Rehan as Not started, although Rehan never opened the course. She filters to Not started and searches for Esha.

## Phone app: students and parents

Families open the [phone app](mobile-app.md), or `/m` in a browser, and enter the code of their school. It shows the same records as the portal and LMS, and follows the same rules. These use cases follow the learning demo family: **Tanvi Rao** in Class 7 LMS and her father **Suresh Rao**.

### PHN-01 Use the phone app as a student

**Who:** Student. **Where:** `/m` → **Timetable**, **Lessons**, **Classwork**.
**Example:** Tanvi looks at next week's classes, marks the lesson Equivalent fractions as done and moves on to Adding fractions. She starts writing the Fractions worksheet, looks at the timetable, comes back to find her answer still there, and hands it in. It moves to **Done**.
**Checks:** the phone's back button returns to the last screen, and no screen scrolls sideways.

### PHN-02 Take a timed quiz on the phone

**Who:** Student. **Where:** `/m` → **Classwork** → the quiz → **Start quiz**.
**Example:** Tanvi answers one question at a time while the time left shows at the top. After a reload the first answer is still there and the clock has kept running. **Finish** warns that one question is blank, and she hands it in.

### PHN-03 Pay fees on the phone as a parent

**Who:** Parent. **Where:** `/m` → **Fees** → **Pay**.
**Example:** Suresh ticks the bills to pay. A test payment set to fail says nothing was charged. The next one succeeds, a tick appears and the bill moves to **Paid**. Tanvi sees the bill on her phone without a pay button.

### PHN-04 Ask for leave on the phone as a parent

**Who:** Parent. **Where:** `/m` → **Attendance** → **Ask for leave**.
**Example:** Suresh opens the sheet, pulls it down to close it, opens it again, chooses **Not well** and sends the request. It shows **Pending** until he cancels it. Tanvi sees the request but cannot ask for leave.

### PHN-05 Write to a teacher and read alerts on the phone

**Who:** Parent. **Where:** `/m` → **Messages** and **Alerts**.
**Example:** Suresh asks the Science teacher which torch to buy, reads the answer and replies. He then marks every alert read and turns off in-app alerts for notices. SMS stays unavailable until the school sets it up.

### PHN-06 Finish a lesson with its quiz on the phone

**Who:** Student. **Where:** `/m` → **Lessons** → the subject → the lesson → **Take the quiz**.
**Example:** Tanvi reads Mirrors and reflection, takes Mirrors check and hands it in. The answers appear with the reason for each, and the lesson is finished.

### PHN-07 Find your school with its code

**Who:** Parent or student. **Where:** `/m` → **Find your school**.
**Example:** Tanvi mistypes the code and is told that no school uses it. She enters `CEDAR`, sees Cedar Heights School, and her Maple Grove username is refused there. She presses **Change**, enters `MAPLE` and signs in. After signing out, the phone still knows her school.

### PHN-08 Come back after the connection drops

**Who:** Parent. **Where:** `/m`, or the installed app.
**Example:** Suresh opens the app without a connection. It says that the server cannot be reached, and **Try again** works once the connection is back. He does not have to sign in again. After he signs out, the app asks for his username.

### PHN-09 See the school events on Home

**Who:** Parent or student. **Where:** `/m` → **Home** → **Upcoming events**.
**Example:** The school published a sports day, a science exhibition and an annual day as notices of the kind Event. Suresh sees them as banners, the nearest first, swipes through them and opens the sports day to read about it. When the school switches the events off, the banners disappear.

### PHN-10 Follow the school bus on a live map

**Who:** Driver, parent and teacher. **Where:** `/m`, or the installed app.
**Example:** Suresh opens **School bus** and sees when the next bus starts, without a map. The driver Raju signs in and presses **Start afternoon trip** at the school. Suresh's page turns into a map with the bus, "11 min away" and "1 stop before yours". When the bus reaches Film Nagar, his stop is next. A teacher opens the same bus from the list of school buses. Raju presses **Reached Darga Road** and finishes the trip early, and Suresh sees the next start time again.

### PHN-11 Open what an alert is about

**Who:** Parent. **Where:** `/m` → **Home** or **Profile** → **Alerts**.
**Example:** Suresh taps the alert "Bring a sweater" on Home and reads the whole notice there. The alert keeps its text after the school takes the notice away, and **See all notices** opens the Notices page. The alert about his leave request opens Attendance, a receipt opens Fees and a message opens Messages.

## Families with several children

Lakshmi Iyer is the mother of Isha in Class 8 and Rohan in Class 5.

### FAM-01 See all children on one Home

**Who:** Parent of two children. **Where:** `/m` → **Home**.
**Example:** Lakshmi sees the day and the homework of both children on one page, and one line with the ₹5,200 due for both. She taps Rohan in the header and opens Results, which names Rohan. Tapping Isha there switches the page to her. The app keeps the child after it is closed. **All children** goes back to both.

### FAM-02 Ask for leave for two children at once

**Who:** Parent of two children. **Where:** `/m` → **Attendance** → **Ask for leave**.
**Example:** Lakshmi ticks Isha and Rohan and sends one request for a family function. Both children show a pending request. If one of the two can't be saved, neither is.

### FAM-03 Follow the bus of both children

**Who:** Parent of two children. **Where:** `/m` → **School bus**.
**Example:** Isha and Rohan ride the Lake route to the same stop, so Lakshmi opens one page with both names on it. Children on different buses get a list of buses first.

### FAM-04 Look at both children in the portal and LMS

**Who:** Parent of two children. **Where:** Portal → **Home**, then LMS → **Classwork**.
**Example:** The portal opens with both children and what is due for them. Lakshmi opens Rohan, and the LMS shows Rohan's classwork too. When she chooses Isha in the LMS, the portal follows.

### FAM-05 Pay the fees of both children at once

**Who:** Parent of two children. **Where:** `/m` → **Fees**.
**Example:** Both term fees are ticked. Unticking Rohan's bill changes the button to ₹3,000. Lakshmi ticks it again, pays ₹5,200 once, and each child's bill gets its own receipt.

### FAM-06 Tick who brought homework to school

**Who:** Teacher. **Where:** LMS → **Classwork** → the homework.
**Example:** The homework "Label the parts of a cell" goes to school. Isha brings it, so the teacher ticks Isha's name and adds 9 marks. Marks are optional, and **Tick everyone** ticks the whole class. Lakshmi sees 9 of 10 on the phone.

### FAM-07 Hand in homework for a small child as a parent

**Who:** Parent of a child up to the class the school set. **Where:** `/m` → **Homework**.
**Example:** Rohan is in Class 5, so Lakshmi may write the answer and hand it in. The teacher reads that a parent did. For Isha in Class 8 only Isha can.

### FAM-08 Choose which news reaches the phone

**Who:** Administrator, then parent. **Where:** ERP → **Notifications**, then `/m` → **Alerts** → **Choose how you hear from school**.
**Example:** The office turns off the absence alert on phones, because it calls those families itself. It cannot change the words, since anyone can read a locked screen. Lakshmi sees that absences are not sent to phones, and turns off **Bus near** because she walks with the children.

### FAM-09 Invite the other parent

**Who:** Administrator, then parent. **Where:** ERP → **Students** → the student record → **Invite parent**.
**Example:** Rohan's father Mahesh has no sign-in. The office adds him as a guardian, verifies him and presses **Invite parent**. The message goes out by itself, and the office can also copy it. Mahesh opens the link, types the last four digits of his number and signs in to the app with the password it shows. He sees only the children he is linked to, and marks alerts as read for himself. His record then says **Signed in**.

### FAM-10 Switch between my children and my work

**Who:** Member of staff who is also a parent. **Where:** `/m`.
**Example:** Kavya Rao works at the school and looks after Tanvi. Home shows **My children** and **My work** in the green header. **My work** has the school buses, and the phone opens there the next time. She can pay Tanvi's fees online like every parent.

### FAM-11 Keep two schools in one app

**Who:** Parent with children at two schools. **Where:** `/m` → **Profile** → **My schools**.
**Example:** Lakshmi presses **Add another school**, enters `CEDAR` and signs in there too. She goes back to Maple Grove without signing in again. The two are never on one page. When she signs out of Maple Grove, Cedar Heights opens.

### FAM-12 Follow the sign-in details of every family

**Who:** ERP Admin or Admin. **Where:** ERP → **Students** → **Sign-ins**.
**Example:** The office looks up Mahesh and sees that he has signed in. He lost his password, so it presses **Send new details**. The old password works until he opens the new link. **Needs attention** lists families whose message did not arrive or whose link ended.

### FAM-13 Print sign-in slips for a class

**Who:** ERP Admin or Admin, then a student. **Where:** ERP → **Students** → **Sign-ins** → **Print slips for a class**.
**Example:** Aarav and Diya Menon came from the old system without an email address. The office picks their section, Class 12 SLIP, and prints a slip for each. The printer jams, so it presses **Print again** and gets the same slips. Each folds shut with only the name outside. Aarav signs in with the Student ID and the password on his slip.

## Online admissions and certificates

### ADM-01 Open online applications with a fee and interview slots

**Who:** Admissions head (CRM Manager or Admin). **Where:** CRM → **Applications** → **Admission settings** and **Interview slots**.
**Example:** The school opens Class 3 with a ₹500 application fee. Saving without ticking the public form box keeps applications closed. After ticking it, the desk says it is open for Class 3. The office adds an interview slot in Room 4 three days ahead for two families. Leaving out the date names the missing field, and a past date is refused. A slot can be closed and reopened.

### ADM-02 Apply online as a family without signing in

**Who:** A family that is new to the school. **Where:** the public page `/apply/maple`.
**Example:** Nina Kapur applies for her daughter Rhea, born 12/04/2018, and notes that she will bring the original birth certificate and one copy. A 5-digit mobile number is refused, so she enters 9811100077. She receives a reference like APP-2026-1 and an eight-letter access code. The page has no staff menus and fits a phone.

### ADM-07 Follow up an online application as an owned lead

**Who:** Admissions counsellor. **Where:** CRM → **Leads**.
**Example:** Rhea Kapur's online application appears in Leads straight away at the **Applied** stage, with an owner chosen by the assignment rules and a note naming the application reference.

### ADM-03 Review an application and offer a place

**Who:** Admissions counsellor. **Where:** CRM → **Applications** → the application.
**Example:** The counsellor books Rhea's interview. Offering a place is refused until the ₹500 fee is recorded, so they record receipt RCPT-1001 and then offer a place open for five days. Rhea moves to **Offers**.

### ADM-04 Check the application and accept the place as a family

**Who:** The applying family. **Where:** the status link from the confirmation page.
**Example:** Nina opens the status page, which already holds her reference, types her access code in lower case, sees the offer and accepts it.

### ADM-05 Open the admission case of an applicant who accepted

**Who:** Admissions counsellor. **Where:** **Admissions** → **Online applications** → **Offers** → the application → **Start the admission case**.
**Example:** The application shows that the family accepted. The counsellor starts Rhea's admission case, which wins her lead and opens the case with her application's details. She appears under **Admission cases**, where the documents and fee are done before her student record is created.

### ADM-06 Import students from a spreadsheet

**Who:** Admissions head. **Where:** CRM → **Applications** → **Import students**.
**Example:** The school moves its existing Class 5 list across. A row with a 5-digit phone number is flagged and nothing is saved. After the fix the preview shows 1 of 1 rows ready, and importing adds Asha Pillai as a student. She is already at the school, so she gets no admission bill. Administrators find the same button on ERP → **Students**.

### CERT-01 Issue a certificate and ID cards

**Who:** ERP Admin. **Where:** ERP → **Certificates**.
**Example:** Rhea's family needs proof of enrolment for a bank. The office issues a bonafide certificate for "Bank account", numbered like BC/2026/0001. It says that Rhea is the child of Ravi Kapur and Anita Kapur. The father's name was missing at first, and the dialog said so before anything was issued. Recording that Rhea left is refused because she has no section yet. The **ID cards** tab lists her card ready to print.

## Admission onboarding

### ONB-01 Set the Student ID format and the documents families upload

**Who:** Administrator or CRM Admin. **Where:** CRM → **Admissions** → **Onboarding settings**.
**Example:** The school sets the Student ID prefix to MGS, so the next ID reads like MGS-2027-000001. Staff review of every case and sending the link on Won are on by default. It adds a birth certificate that the automatic checks verify.

### ONB-02 Start onboarding when a deal is won

**Who:** Admissions counsellor. **Where:** CRM → deal marked **Won**, then **Admissions** → **Pending documents**.
**Example:** Kiara Menon's deal is won. A case with a reference like ADM-2027-000001 appears by itself. No channel can send the link, so the desk warns that nothing reaches families and marks the case **Link not sent yet**. The counsellor presses **Copy link** in the case to send it on WhatsApp, and the warning goes away.

### ONB-03 Fill in the admission form and upload documents as a family

**Who:** The family, on a phone. **Where:** the link from the invitation, `/apply/maple/onboard`.
**Example:** Leela Menon confirms the code sent to the mobile ending 0021; a wrong code is refused. The form is already filled from the lead and is split into numbered parts, which show a tick when they are done. She types the date of birth, or picks its year, month and day, saves, adds a second guardian and removes it again, a text file renamed to .pdf is refused, the real birth certificate is accepted, and she gives consent and sends the form. The page fits a phone.

### ONB-04 Review the checks and approve an admission

**Who:** Admissions counsellor. **Where:** **Admissions** → **Needs action** → the case.
**Example:** The birth certificate was verified automatically and the consistency check passed. Staff review every case, so it waits for the counsellor, who presses **View** to read the certificate inside the case, verifies it and approves; that sends the payment request.

### ONB-05 Pay the admission fee and receive the Student ID

**Who:** The family. **Where:** the same link.
**Example:** A declined test payment changes nothing and a new payment link is prepared. The next payment succeeds; once the gateway confirms it, the student is created and the page shows the Student ID, the admission number and a digital ID card.

### ONB-06 Open the new sign-in details as a family

**Who:** Admissions counsellor, then a parent. **Where:** **Admissions** → **Admitted** → the case → **Send new sign-in details**, then the link in the message.
**Example:** The school makes sign-ins for Kiara and her mother when she is admitted, and one message tells the family. Her mother lost it, so the counsellor sends it again. She opens the link, types the last four digits of her mobile number and sees a username and a ready-made password for each of them. They work at once. The link shows them once and then stops working. Later the office opens Kiara's papers from her student record in ERP, with **Admission form and documents**.

### ONB-07 Record a fee paid at the office

**Who:** Admissions counsellor, then Accounts or Admin. **Where:** **Admissions** → the case → **Copy link**, then **Payment due** → the case → **Record a payment received at the office**.
**Example:** Arjun Pillai's deal is won. The case waits under **Needs action** until the counsellor copies the link. His mother sends the form, the counsellor approves it, and the page tells her she can pay online or at the school office. She pays ₹1,200 by UPI at the counter; the accountant records the UPI reference, which posts a fee receipt, and Arjun is admitted with his Student ID. The case shows **Office · UPI · Paid**.

### ONB-08 Win a walk-in family and fill in the form with them

**Who:** Admissions counsellor. **Where:** the lead → **Win** → **Open admission case** → **Fill in with the family**.
**Example:** Sara Thomas's father walks in. The counsellor presses **Win** on her lead and confirms, which makes a won deal and opens her admission case. Because he is at the counter, the counsellor chooses **Fill in with the family**: the form opens in a new tab without a code by SMS, already filled from the lead. They upload the birth certificate together and send it, and the case shows who opened the form.

### ONB-09 Admit a walk-in family at the desk into the section staff choose

**Who:** Admissions counsellor. **Where:** CRM → **Admissions** → **Admit a walk-in**.
**Example:** Dev Malhotra's mother comes to the office asking for a place in Class 4. With no lead to create first, the counsellor enters the student, class, both parents' names, who the main contact is and their mobile number, and chooses **Open admission case**. **Joining in** starts on the school year being admitted for and can be the next one. The case opens at once (marked as opened at the desk, with nothing sent to the family) and the lead behind it is made as a Walk-in with a won deal. The counsellor picks **Section WB** under Class section, then **Fill in with the family** opens the form already named from the desk.
**Checks:** a wrong mobile number is refused with what a right one looks like. Entering the same family again opens their case instead of a second one ("This family already enquired"), also when two people do it in the same moment. A second child with the same mobile number gets a case of their own. A second contact needs a mobile number, or is removed. A full section, or one of another class, is refused. A family that is already admitted is refused with a pointer to Students. When the student is created they join the section chosen, or the emptiest one with room if it filled up meanwhile.

### ONB-10 Close an admission, and open it again when the family returns

**Who:** Admissions counsellor. **Where:** CRM → **Admissions** → the case → **Next step**.
**Example:** Reema Nanda's family chooses a school nearer home. The counsellor chooses **Cancel this admission** and gives the reason. The lead and its deal close as Lost with that reason. A month later the family returns, and **Open this admission again** continues the same case with the form and documents they already sent. **Win** on the lead and **Admit a walk-in** do the same.
**Checks:** a mobile number, name, class or email corrected on the lead reaches the open case, and a link sent to a wrong number stops working. A lead cannot be set to Lost while its case is open. When two people decide a case in the same moment, the second is told. Stages after the family's form are not offered under **Move to another stage** until the form is sent.

### ONB-11 See the parent the school already knows while admitting a second child

**Who:** Admissions counsellor. **Where:** CRM → **Admissions** → **Admit a walk-in**, or **Leads** → **New lead**.
**Example:** Rohit Kapoor's daughter Meher is in Class 5. He comes back for his son Kabir. When the counsellor types his mobile number, the form says that it belongs to Rohit Kapoor, parent of Meher. The counsellor chooses **Use this parent**. After the admission, Meher and Kabir are listed as brother and sister on the case and on both student records, under one parent.
**Checks:** another number clears what was shown. **Different person** goes on with the new name, and the question comes back on the case. The public forms never show who a number belongs to.

### ONB-12 Say whether a child on the form is a student already

**Who:** CRM Manager or administrator for the child, admissions counsellor for the parent. **Where:** the case → **Family at this school**.
**Example:** Sara Sheikh's form has the birth date and mobile number of Sana Sheikh, who is a student. The case asks **Is this the same child?** The manager answers **Different child** with the note "Twins", then **Same parent** for their father, and approves.
**Checks:** the admission can't be approved before the questions are answered. The effect of an answer is shown before it is saved. Children who only share a first name, or only a parent's number, raise no question about the child.

### ONB-13 Bring back a child who left the school

**Who:** CRM Manager or administrator. **Where:** CRM → **Admissions** → **Admit a walk-in**.
**Example:** Nikhil Pillai left Class 5 and his mother brings him back. The form says that he was a student here. On the case the manager answers **Same child** and approves. Nikhil is a student again with the same record and history, and no second student is made.

### ONB-14 Add a document the family handed to the school

**Who:** Admissions counsellor. **Where:** CRM → **Admissions** → the case → **Documents** → **Add file**.
**Example:** Until Ira Bose's form is sent, her case says that documents are added in the form, with **Fill in with the family**. The form is sent, and then the school starts asking for an Aadhaar card in Class 11. Her case says **Add Aadhaar card, or ask the family**, and the completeness check names it as missing. Her mother emails the card. The counsellor chooses **Add file** beside it, opens it with **Check**, verifies it and approves. The case shows at once that the approval is being worked on. Class 11 has no admission fee, so before approving she chooses **Set up the admission fee** or ticks **Admit without an admission fee**.
**Checks:** a file that is not what its name says is refused. A file added by the school is checked like one from the family. **send the form back to them** opens **Send back for corrections** instead. An admission without a fee reads **Not charged** at the fee step and **No fee asked at admission** under Deals. The address names the open case, so a reload and Back lead to the right child.

## Email enquiries and fee quotations

### ENQ-01 Write the school’s answers to common questions

**Who:** School administrator or CRM Admin. **Where:** CRM → **CRM settings** → **Answers**.
**Example:** The administrator writes how admission works once for all classes, and who may join Class 5. Whether a class is open, its documents and its fees fill themselves in. The page warns that Class 7 is open but has no fee plan. A second answer about eligibility for Class 5 is refused.

### ENQ-02 Answer an email with everything it asks and a fee quotation

**Who:** Admissions counsellor. **Where:** CRM → the lead → **Prepare reply**.
**Example:** Ravi Nandan asks by email whether Class 5 is open, and about the process, eligibility, documents and fees. The lead shows these five things. The counsellor opens the reply with all five ticked, takes ₹5,000 off for early admission, changes the opening words, looks at the PDF and sends one email with a total of ₹1,00,000. Class 7 cannot be quoted, because it has no fee plan.

### ENQ-03 Apply from the email, with one form, one check and one payment

**Who:** Parent, then the admissions counsellor. **Where:** the button in the school's email, then CRM → the lead → **Open admission case**.
**Example:** Ravi presses **Start the application**, types Asha's name and a mobile number, and is in the admission form without a code. Ravi adds the documents and sends it, and the lead becomes Applied. The counsellor approves the case once. Ravi's page asks for ₹20,000, with the quoted ₹5,000 already off. Ravi pays, and Asha is a student.

## Team access and sign-in

### ACC-01 Add a team member with app roles

**Who:** Administrator. **Where:** My apps → **Team access** → **New member**.
**Example:** The administrator creates Test Employee (testemployee) with only the Employee role.
**Checks:** a username with @, a password under 12 characters and a username that is already used are each refused with a message that names the field. Saving with no role is refused with "Choose at least one app role."

### ACC-02 Sign in with a username and see only permitted apps

**Who:** Any member. **Where:** **Switch schools** → **Sign in with a username**.
**Example:** Test Employee signs in and sees only HRMS, and inside it only My HR, not Staff. Opening `/crm/tasks` directly shows an access message, also after a reload.

### ACC-03 Sign out

**Who:** Any signed-in member. **Where:** **Switch schools** → **Sign out**.
**Example:** Test Employee signs out. After a reload the sign-in form shows again.

### ACC-04 See core ERP pages first and only the pages your role allows

**Who:** Administrator, accountant and teacher. **Where:** the ERP sidebar.
**Example:** The administrator's ERP sidebar lists **Core ERP** (Accounting, Purchasing, Stock, Assets) first, then **School** (Students, Attendance, Timetable, Exams, Certificates, Fees, Fee billing, Uniforms and books, Transport, Hostel, Notices, Notifications, Family messages). Test Accountant (Accounts User) sees all of Core ERP but under School only Fees, Fee billing, Uniforms and books, Transport and Hostel. Test Teacher (Education User) sees no Core ERP heading, only the school day pages, and opening `/erp/accounting` shows an access message.
**Checks:** headings appear only when the person may open a page under them, and the order stays the same for every role.

### ACC-05 Open school settings from any app

**Who:** Administrator. **Where:** the **School settings** (gear) button in the header.
**Example:** While working in CRM Leads, the administrator presses **School settings** and lands on **Team access**, which opens in the main shell with no CRM sidebar. The **School profile**, **Audit log**, **AI** and **Security** tabs move between the five settings pages, and **Home** returns to My apps.
**Checks:** settings pages have no app sidebar, also while My apps loads, and the header shows the school settings tabs instead.

### ACC-06 Add your own profile photo

**Who:** Any signed-in member. **Where:** the round photo at the top right → the photo beside your name.
**Example:** The administrator chooses a photo, moves it with the arrow keys and saves it. It shows in the header and the sidebar of every app. **Remove photo** brings the initials back.
**Checks:** a text file renamed to .jpg is refused, and the photo window fits a phone.

### ACC-07 Choose the AI provider for teachers

**Who:** Administrator. **Where:** **School settings** → **AI**.
**Example:** The administrator sees Claude, ChatGPT, Gemini and a custom provider. On a live server they add an API key, choose a model and teachers can use it at once. The demo contacts no outside service, so it shows sample text and the key buttons are off. They read the instructions AI follows, switch **Draft lessons** off and on, set a limit of 40 requests a day, turn AI off and turn the sample text on again.
**Checks:** a limit of 0 is refused, and while AI is off teachers are told that it is not set up.

### ACC-08 Put the school’s address on everything it prints

**Who:** Administrator. **Where:** My apps → **School profile**.
**Example:** The administrator enters 12 Lake Road, Hyderabad 500034, the phone number and CBSE, New Delhi. The next fee receipt prints these lines under the school's name. Report cards, certificates and payslips do too. A line left empty is left out.
**Checks:** a phone number with words in it is refused.

### ACC-09 Print the school logo

**Who:** Administrator. **Where:** My apps → **School profile** → **Add logo**.
**Example:** The administrator chooses the school's logo. It is made smaller in the browser and appears above the school's name on the next bill. Receipts, report cards, certificates and payslips have it too, and so does the page where families sign in.
**Checks:** a file that is not a picture is refused, and printing waits until the logo can be seen.

### ACC-10 Show GST on a bill

**Who:** Administrator, then the accountant. **Where:** **School profile**, then ERP → **Fee billing**.
**Example:** The administrator enters the school's GST number. A bus fee of ₹1,050 now carries 5% GST. The family still pays ₹1,050. The printed tax invoice shows ₹1,000 before tax, ₹25 CGST and ₹25 SGST, and **Collections** adds up the tax for the chosen dates.
**Checks:** a GST number with a wrong shape is refused.

### ACC-11 Add a second branch and admit a student to it

**Who:** Administrator, then the admissions counsellor. **Where:** My apps → **Branches**, then **Create section**, **Admit a walk-in** and **Leads**.
**Example:** Maple Grove opens a second campus. The administrator renames **Main branch** to Baner and adds Kondapur with its address. Both branches now have a Class 11 section Q, shown as **Q, Baner** and **Q, Kondapur**. Ila Banerjee walks in, and the counsellor has to say which branch before the case opens. Ila's family then prefers Baner, so the counsellor changes the branch on the case. **Leads** can be narrowed to one branch, and the public forms ask families to choose.
**Checks:** two branches cannot share a name. A school with one branch never sees a branch field.

### ACC-12 Let someone work at one branch, with a fee plan of its own

**Who:** Administrator, then the branch's own admissions and accounts person. **Where:** My apps → **Team access**, then CRM → **Leads** and ERP → **Fee billing**.
**Example:** The administrator adds Kiran Rao and ticks Kondapur under **Branches**. Kiran sees Rishi Paul, who joins Kondapur, and cannot find Ila Banerjee, who joins Baner. Kiran adds the plan "Kondapur day scholar" for Class 11. Its branch is already Kondapur.
**Checks:** somebody with no branch ticked sees every branch.

### ACC-13 Turn online payment on or off for the school

**Who:** Administrator. **Where:** My apps → **Payments**.
**Example:** Online payment is optional. The demo starts with practice payments, which move no money. The administrator chooses **Turn off**, and families are asked to pay at the office. A real school adds its Razorpay or Cashfree keys here. In the demo those buttons stay closed.
**Checks:** practice payments ask first, because a parent can then mark a bill as paid without paying.

### ACC-14 See what each branch earns and spends

**Who:** Accountant, then the accounts person of one branch. **Where:** ERP → **Accounting** and **Purchasing**.
**Example:** The power bill of ₹1,000 covers both branches. The accountant posts ₹600 on Baner and ₹400 on Kondapur, paid from the school's bank account, which is **Shared**. **Income and expenditure** shows Baner, Kondapur, Shared and the whole school side by side. A supplier's bill for the gate at Kondapur is booked there. Kiran Rao, who works at Kondapur, sees the ₹400 and the gate, and not what Baner spends.
**Checks:** a cost cannot be saved without a branch or **Shared**. The balance sheet is for the whole school, so it is closed to somebody limited to one branch.

## Owner portal: running CampusWeave for many schools

### OWN-01 See every school at a glance

**Who:** The team that runs CampusWeave. **Where:** Owner portal → **Overview** and **Schools**, at `/platform`.
**Example:** Neha Kapoor opens the portal. The first panel shows how many students there are and draws each school by its size. Neha opens Maple Grove School and sees its students, staff, sign-ins and whether it takes payments online.
**Checks:** the portal shows totals, never the name of a student or a parent. Every page fits a phone. **Security** has a link back to the portal.

### OWN-02 Add a school and bill it

**Who:** Owner or Manager. **Where:** Owner portal → **Schools** and **Invoices**.
**Example:** Lakeside Public School asks for a trial, so Neha ticks **Give a free trial first** and it joins for 30 days with the Growth plan. Neha gives the first administrator, Ravi Menon, the username and password that the screen shows once. When the trial ends well, Neha makes the school active, issues an invoice for ₹2,950 with GST, prints it and records the bank transfer.

### OWN-03 Pause a school and open it again

**Who:** Owner or Manager. **Where:** Owner portal → **Schools** → the school.
**Example:** Cedar Heights School has two unpaid invoices, so Neha pauses it. Its staff see that the account is paused at their next click. After payment Neha opens the school again and everything is as it was.

### OWN-04 Give a colleague a role in the owner portal

**Who:** Owner. **Where:** Owner portal → **Team**.
**Example:** Neha adds Arun Das as a Viewer. Arun sees every school and changes nothing.
**Checks:** the last owner cannot step down.

### OWN-08 Add a school without a trial

**Who:** Owner or Manager. **Where:** Owner portal → **Schools** → **Add school**.
**Example:** Riverbank School has decided already and wants its own server. Neha adds it and leaves **Give a free trial first** empty. The account is active at once, and its page offers **Set up its server**, which opens the form with the school filled in.
**Checks:** the school gets no sign-in on the company's server, and its code opens nothing until its own server is ready. An invoice says that a price per student is left out, because the students are not counted here.

### OWN-05 Set up a school’s own server

**Who:** Owner. **Where:** Owner portal → **Deployments** → **Set up a server**.
**Example:** Cedar Heights School rents a server and wants the ERP and the family portal only. Neha enters the school, its web address, the two apps and the server’s details. The portal cannot reach the server and says why, so she runs one command on it instead. The server joins, installs the release and adds the school. Neha reads the first administrator’s password from the page and passes it on.
**Checks:** the password can be seen for ten minutes only. The school’s code leads the phone app to the new server. The agent, its key and its signed requests are real and only the installing is pretended. `pnpm test:fleet` installs on an empty Ubuntu machine over SSH.

### OWN-06 Update a school’s server and go back

**Who:** Owner. **Where:** Owner portal → **Deployments**.
**Example:** The server of Cedar Heights School was rebuilt, so Neha makes a new code and it joins again. She asks for an update, approves it as the only owner and sees the server move to the new release. Reports print twice, so Neha chooses one of the releases that the server keeps and rolls it back.
**Checks:** `pnpm test:fleet` updates and rolls back real releases in Docker.

### OWN-07 Keep backups of a school in a chosen store

**Who:** Owner. **Where:** Owner portal → **Deployments** → **Servers** → **Backups**.
**Example:** The server of Cedar Heights School has no backups away from it. Neha chooses a provider, its bucket and the keys. The first key is wrong and the form says so. With the right one the server makes a full copy, tests it, and the list shows **Backed up**. Neha downloads the recovery file and keeps it in a password manager.
**Checks:** the form says whether the data stays in India. `pnpm test:fleet` makes real copies in a real S3 store, goes back to a moment before a mistake and brings a lost server back on another machine.

## Not covered by browser tests yet

| Capability                                                                                         | Why                                                                                                  | Where it is tested instead                                                              |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Promote a student or repeat a class                                                                | The API supports it but no screen opens the annual history dialog yet                                | `tests/progression-checks.mjs`                                                          |
| Close a financial year                                                                             | Needs an earlier financial year with postings, which the fresh demo does not have                    | `tests/finance-checks.mjs`                                                              |
| CRM Viewer, Contractor and restricted HR roles                                                     | Role filtering is checked at the API (ACC-04 covers the ERP sidebar for accounts and teaching roles) | `tests/app-roles.test.mjs`, `tests/journey.test.mjs` and the module checks              |
| Live Gmail, WhatsApp, MSG91, Twilio and Exotel connectors                                          | The demo sends nothing outside the machine                                                           | `tests/crm-checks.mjs` and `tests/messaging-checks.mjs` with simulated providers        |
| The Join button appearing 15 minutes before an online lecture, and the lecture now on for students | Depends on the time of day                                                                           | `tests/learning-browser.mjs` sets the page clock to check both                          |
| Live Claude, ChatGPT, Gemini and custom AI providers                                               | The demo contacts no outside service                                                                 | `tests/ai.test.mjs` with simulated providers                                            |
| Live Razorpay and Cashfree payments and refunds                                                    | The demo uses practice payments only                                                                 | `tests/gateways.test.mjs`, `tests/payment-checks.mjs` and `tests/online-fee-checks.mjs` |
