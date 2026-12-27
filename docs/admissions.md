# Online admissions, certificates and imports

This guide covers the family application form, the staff review desk, students who leave, bonafide and transfer certificates, ID cards and CSV imports. Use fictional data only. Migration `022_online_admissions.sql` adds the tables.

## Take applications online

1. Open **CRM → Applications** as Admin, CRM Admin, CRM Manager, CRM User or Counsellor. Viewer can read the desk but not change it.
2. Choose **Admission settings**. Tick **Accept applications on the public form**, set the admission year, choose the open classes, the application fee in rupees (0 for none) and a note for families. Save.
3. Share the link shown under the heading, for example `/apply/maple`. It opens without signing in.
4. The family fills in the child, the guardian, an optional previous admission number and the documents they will bring, then sends the form. The page shows a reference such as `APP-2027-3` and an 8 character access code. The code is stored only as a hash. Staff never see it, so a lost code means the family calls the school.
5. The family opens **Check your application** at `/apply/<school>/status` with the reference and code. They see the status, fee state, interview slot, waitlist position and offer date. They can accept or decline an open offer and withdraw an open application.

The same child (name, date of birth and mobile number) cannot have two open applications in one year. Each address may send 25 applications and 60 status checks in ten minutes.

## Review an application

Open a row on the Applications desk. **Next step** lists only the steps the current status allows. The server checks the same rules.

| Status               | Steps                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Submitted, Interview | Book an interview or test, record the fee, add notes, offer a place, move to the waitlist, do not offer a place, record a withdrawal |
| Waitlisted           | Offer a place, rebook, record the fee, notes, do not offer, withdrawal                                                               |
| Offered              | Record the family's answer, record the fee, notes                                                                                    |
| Accepted             | **Start the admission case**, record the fee, withdrawal                                                                             |

- **Interview slots** holds dated interview or test sittings with a room and a number of families. A new slot must be in the future. A full or closed slot cannot be booked. Closing a slot keeps existing bookings.
- An offer needs the application fee paid, waived or not required, and an answer-by date. The family cannot accept after that date.
- The waitlist is ordered by when the application arrived, per class and year.
- **Start the admission case** wins the family's lead (the same id) and opens its [admission case](admission-onboarding.md#22-one-admission-case-per-family), prefilled from the application. The documents, checks and admission fee happen there, and the case marks the application Admitted when it creates the student. Applications are the **Online applications** tab of **CRM → Admissions**.
- **Possible earlier record** appears when the previous admission number, the name and birth date, or the first name and a guardian's phone match a student the school already has. It shows whether that student left. Staff decide; nothing is merged automatically.

Every step adds a line to the application's history with the staff member's name, or "Family" for public steps.

When a deal is marked **Won**, the automated onboarding takes over: the family completes the form and documents online, checks run, the admission fee is paid online and the student is created with a Student ID. See [admission onboarding](admission-onboarding.md).

The application fee is recorded by hand with a receipt reference. Online payment comes with the online fee collection work. Documents are names only until the shared upload service from the learning work is available.

## Record that a student left

Open **ERP → Certificates** as Admin or ERP Admin. On the **Students** tab choose **Record leaving**, enter the last day, the conduct and the reason.

- The current annual enrolment closes, so the student leaves this year's class lists. Bus seats and hostel beds end on the last day. Attendance, marks, fees and history stay.
- A student who has not been placed in a section this year must be placed first, because a closed annual enrolment needs its year.
- The last day cannot be in the future or before admission.

## Issue certificates

- **Bonafide** is for a current student. Add a purpose such as a bank account.
- **Transfer certificate** is for a student who has left and owes no fees. The dialog shows the outstanding amount and the server refuses while any remains. A student holds one valid transfer certificate at a time.
- Each kind is numbered separately per school, for example `BC/2026/0004` and `TC/2026/0001`. The certificate stores the name, class, section, birth date, parents' names, admission date and leaving details as they were when it was issued. Later record changes do not alter it.
- **Names of the family** come from the **Mother's name** and **Father's name** on the student record. A name nobody recorded is taken from the one guardian whom the office verified as that parent. Unverified guardians are never printed. A bonafide certificate says "daughter of Ravi Rao and Anita Rao". A transfer certificate has a line for each parent. Another verified guardian is named ("under the guardianship of") only when neither parent is on record. The dialog shows the words before the certificate is issued and says which name is missing.
- **School profile → Parents named on certificates** prints both parents, or only one. When the chosen name is not on record, the other parent is printed.
- Certificates issued before migration `096_parent_names.sql` print the guardians they were issued with.
- **Issued** lists every certificate. **Print** opens the printable page. **Cancel** needs a reason, keeps the number used and marks it cancelled. A new transfer certificate can then be issued.

## Print ID cards

The **ID cards** tab picks a class section and previews the cards. **Print** lays out credit-card sized cards with the school, name, admission number, class and roll, birth date and a guardian's phone. The card shows the student's [profile photo](profile-photos.md), or their initials when there is none.

## Import students and staff from CSV

- **CRM → Applications → Import students** expects `student, birthDate, grade, motherName, fatherName, guardian, relationship, phone, email`. `guardian` is the person the school contacts. `motherName` and `fatherName` may be left out: a guardian whose relationship is Mother or Father gives that name. Write `NA` for a parent whose name is not available. Optional columns: `previousSchool`, `address`. Dates may be `2016-02-14`, `14/02/2016` or `14-02-2016`. `grade` may be `5`, `Class 5`, `Playgroup`, `Nursery`, `LKG` or `UKG`. Phones may carry `+91` or spaces.
- An ERP Admin can add `admissionNo, section, roll, gender, bloodGroup, address, category, medicalNotes`, in any order and with any cell empty. The section must already exist in that class for the current academic year. An empty `roll` takes the next free number. `admissionNo` keeps the number the student already has, unless **School profile** turns this off.
- **HRMS → Staff → Import staff** expects `code, name, designation, department, joined`. It needs HR Manager.
- Choosing a file checks every row and lists the line numbers and what to fix. Nothing is saved while any row has an error. Up to 500 rows per file.
- Administrators find the student import on **ERP → Students** as well.
- An imported student is already at the school, so the import raises no admission bill. Bill them from a fee plan like everyone else. A row whose child and phone already exist as a lead is refused, and so is a row whose child is a student already. Brothers and sisters with the same parent name and mobile number share one parent record, in the file and with the students already here.
- The import ID is fixed for the chosen file, so sending it again after a lost response saves nothing new.

## API

| Endpoint                                                                                                | Who                                            | What                                                             |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------- |
| GET /public/admissions/:school                                                                          | Anyone                                         | Form settings: school name, open, year, classes, fee, note       |
| POST /public/admissions/:school                                                                         | Anyone                                         | Sends an application. Returns the reference, access code and fee |
| POST /public/admissions/:school/status                                                                  | Anyone with reference and code                 | Progress                                                         |
| POST /public/admissions/:school/answer                                                                  | Anyone with reference and code                 | Accept, decline or withdraw                                      |
| GET /applications, GET /applications/:id                                                                | CRM readers                                    | Desk and one application with history and earlier-record matches |
| POST /applications/:id                                                                                  | CRM writers                                    | One step, with the version last seen                             |
| POST /admission-settings, POST /admission-slots                                                         | CRM writers                                    | Settings and slots, with versions                                |
| POST /imports                                                                                           | CRM writers for students, HR Manager for staff | Preview (`commit: false`) or import                              |
| GET /erp/certificates, POST /erp/certificates, POST /erp/certificates/:id/cancel, POST /erp/withdrawals | Admin, ERP Admin                               | Certificates desk, issue, cancel, record leaving                 |

The public routes take the school from the URL and run without a user. They only reach the database through `SECURITY DEFINER` functions (`admission_form`, `submit_application`, `application_status`, `answer_application`) that name the school and touch only applications. Staff tables use forced row security by school with the CRM roles for applications and the student record roles for certificates and withdrawals. The access code hash column is not granted to the API role. See the [contracts](../packages/contracts/src/admissions.ts) and the [integration checks](../tests/admission-checks.mjs).

## Reference

Frappe Education's Student Applicant (statuses Applied, Approved, Rejected, Admitted and an application fee flag), Student Admission (published admission window per program) and the transfer and bonafide print formats informed this design. Differences: the family keeps a reference and access code instead of a portal account, interviews are bookable slots, and the waitlist is explicit.

## Not done yet

- Online payment of the application fee and automatic receipts (online fee collection).
- Document uploads on the public application form. ID cards show the [profile photo](profile-photos.md) when there is one.
- Email or SMS to families when the status changes (notifications).
