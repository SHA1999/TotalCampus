# Profile photos

One photo per person, shown wherever that person appears. Someone without a photo shows their initials.

## Add a photo

Select the round photo with the camera mark, choose a JPG or PNG, drag and zoom until the face is centred, and save. The same window removes a photo.

| Whose photo | Where | Who can change it |
| --- | --- | --- |
| Your own | The photo at the top right, then the photo beside your name | Every signed-in member |
| A student | ERP → Students → the student | Admin, ERP Admin |
| A student | Portal, beside the title | The student, and a parent whose link is verified |
| A guardian | ERP → Students → the student → the guardian | Admin, ERP Admin |
| A child or guardian who is still a lead | CRM → the lead or its conversation | Admin, CRM Admin, CRM Manager, and CRM User for their own contacts |
| A staff member | HRMS → Staff | Admin, HR Manager |

## One person, several records

A child can be a lead, a student and a sign-in. `campus.photo_person` in migration 043 finds the person behind a record:

- A lead that was admitted is its student. The photo added in the CRM is on the student record from the first day, and from then on the school office looks after it.
- The lead's contact is the guardian of that student with the same name or mobile number.
- A family sign-in is the student or guardian it is linked to.
- A staff record with a linked sign-in is that sign-in.

If two records with photos turn out to be one person, the newest photo shows. Merging two leads keeps a photo from either.

## Who sees a photo

The same people who see the record. Staff see the photos of staff. CRM roles see leads and contacts, and a CRM User only their own. Roles with the student roster see students. Only Admin and ERP Admin see guardians on student records. A family sees its own photos and nobody else's. No photo crosses schools.

The workspace response carries `photos`, a map from a record such as `lead:<id>`, `student:<id>`, `enrolment:<id>` or `login:<name>` to a photo ID. The browser fetches each image with the session, so its address alone opens nothing.

## Storage

The browser crops a photo to 512 × 512 pixels and saves it as a JPEG of at most 300 KB. Redrawing it also drops hidden data such as the place it was taken. The API accepts only a JPEG of that size, and keeps it encrypted in [object storage](object-storage.md) under `school/photos/`. A replaced or removed photo is deleted from storage by the worker. Changes appear in the audit log as `photos`.

| Endpoint | What |
| --- | --- |
| GET /photos/:id | The image, if you may see that person |
| POST /photos/:who | Saves the bytes in the body. `who` is `me` or a record such as `student:<id>` |
| POST /photos/:who/remove | Removes the photo |

## Not done yet

- Teachers' photos for families, and photos in family messages and class discussions.
- Using the photo a family uploads during admission onboarding.
- iPhone HEIC files on browsers that cannot open them. Those browsers show a message asking for a JPG or PNG.
