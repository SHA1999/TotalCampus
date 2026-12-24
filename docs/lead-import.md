# Lead upload and download

CRM admins and managers can add a list of leads in one go. CRM admins can download leads. Use fictional data only. Migration `047_lead_import.sql` adds the table and functions.

## Uploading a list

Open **CRM → Leads → Upload leads**.

1. **Add** an Excel (.xlsx) or CSV file, or paste rows. A name and a mobile number are enough. The old .xls format is refused with a note on how to save it again. The file is read in the browser and never stored.
2. **Match** each column to parent name, student name, mobile, email, class, note or leave out. The screen guesses from the headers, or from the values when there are none. Other columns go into the note.
3. **Check.** Nothing is saved yet. The screen counts the rows that are ready, already known and to fix, and gives the reason for each. CRM admins can download the rows to fix, correct them and upload them again. Managers see the row numbers and reasons on screen.
4. **Add.** Say where the list came from. Good rows become leads in **New**. The rest are left out.

| Setting | Default |
| --- | --- |
| Source | Uploaded list |
| Owner | Assignment rules, or one counsellor for the whole list |
| First reply due | 7 days |
| Automatic tasks and nurture messages | Off |
| People whose earlier lead was lost or admitted | Left out |

A row repeats a lead when its mobile number or email matches an open lead for the same child, or when the row doesn't name a child. Another named child in the same family is a new lead.

An uploaded lead can have no class. It shows **Class not known**, and needs a class before it moves to Applied or Admitted. Uploading does not record any consent: WhatsApp opt-in and recording consent stay off.

**Past uploads** lists the last 20. **Undo** works for seven days. It deletes the leads nobody has worked on and keeps any with a change, message, call, task, deal, visit, photo or file.

## Downloading

**Download** saves the leads that match the filters on screen, or the ticked ones, as a CSV. The server finds them, up to 20,000 at a time. Each download is [written to the audit log](security.md#csv-downloads) with the person, their IP address, the number of leads and the filters. Cells that a spreadsheet would run as a formula are made plain text.

## Keeping the database light

- One statement saves the whole list: `campus.save_lead_import()`. The per-lead triggers step aside through the transaction-local setting `tc.lead_import`, so each counsellor's workload is counted once instead of once for each lead.
- 1,000 rows in a list, and 5,000 leads per school in 24 hours, not counting undone ones.
- One list at a time for each school. A second one is asked to try again. A statement that takes over 20 seconds is cancelled.
- The upload ID is made once for each list, so sending it twice saves it once.
- Each counsellor gets one alert for a list. Uploaded leads do not raise overdue alerts, since a whole list would fall due at the same moment.

Measured on a 4-core Linux container with PostgreSQL 17, with none and with 10,000 leads already in the school:

| Step | 500 rows | 1,000 rows |
| --- | --- | --- |
| Save | 136–168 ms | 250–305 ms |
| Undo | 162–393 ms | 364–398 ms |

Checking 1,000 rows took 10–16 ms. Another person's saves waited at most 10 ms while a list was being saved. Adding 100 leads one at a time with 10,000 in the school took 1.8 seconds.

## API

| Route | Who | Purpose |
| --- | --- | --- |
| GET /leads/imports | CRM Admin, CRM Manager | The last 20 uploads |
| POST /leads/imports/check | CRM Admin, CRM Manager | Check rows without saving |
| POST /leads/imports | CRM Admin, CRM Manager | Save the good rows |
| POST /leads/imports/:id/undo | CRM Admin, CRM Manager | Undo an upload |
| POST /leads/imports/fix/download | CRM Admin | Record a download of the rows to fix, which stay in the browser |
| POST /leads/download | CRM Admin | Leads by filter or by ID |
