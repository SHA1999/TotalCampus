# CampusWeave CRM

This implementation adapts the [Frappe CRM reference](https://github.com/frappe/crm/tree/77a694a4e0c6820781923654da9b48237ec53b96) to school admissions. It uses the existing Next.js, NestJS and PostgreSQL applications. No Frappe installation is required.

The Frappe person, source, owner, temperature, response deadline and conversion fields are adapted for a student and guardian. Academic year, previous school and programme interests replace business qualification fields. The existing /admissions URL now opens Leads. A record uses /admissions?lead=<id> and the same selection works under follow-ups. The profile opens the same conversation as Inbox. Use Email, WhatsApp, Call or Note directly, attach files or switch to Activity. Edit lead opens the application form and returns to the profile on save. A staff server shows Email, WhatsApp and Call only while a live, enabled account can carry them; with none, administrators see a link to the settings. Demo mode simulates every enabled channel. The first-reply deadline comes from the assignment rule and is separate from the follow-up date staff set. The note on a lead shows who wrote it and when, and Activity names the person behind each change, or Automatic. Edit contact manages email, organisation, ownership, custom fields and consent after capture.

## Try it in demo mode

1. Run `pnpm install --frozen-lockfile` and `pnpm dev:local` with Node 24 and pnpm 11.25.0. With `pnpm dev`, sign in through [Keycloak](keycloak.md) instead of using the demo selector. Open http://127.0.0.1:3000. Use fictional records only.
2. Open **CRM → CRM settings → Rules**. Add a Website rule, tick two counsellors for its pool and choose **Round robin**, then check it with **Test with a lead**. Under **Automation** add a task for the New stage. Create two Website leads in **Leads** with different mobile numbers. Enter the guardian email and only select channels with explicit consent. Each lead shows its owner and the reason under **Owner**, and the automatic task appears under Tasks. See [lead assignment](crm-assignment.md) for how owners are chosen, lost leads and online applications.
3. Create a partner under **Contacts → Organisations**. Edit a guardian in People to link the organisation, add an example.org email and set fictional consent preferences. Add free-text contact fields in CRM settings. Linked names and mobile numbers follow the admissions record. An independent contact has no student thread.
4. Open the guardian's Inbox. Choose a Gmail template or WhatsApp, send a demo message and use **Simulate incoming** for a reply. Add a note and a PDF, JPEG, PNG or plain text file up to 5 MB. These files stay on the CRM record. They are not forwarded to providers. The only file an email carries is the fee quotation of a prepared reply.
5. In Call choose Twilio or Exotel. With recording consent enabled, check **Record call**. End a demo call, then open Calls to play the two-second test tone. No microphone is used. Test answering or declining an incoming demo call. For a completed call without a recording, an authorised user can attach one MP3 or WAV with consent.
6. Use **Convert to deal** on a lead or **New deal** under Deals. Enter the value in rupees. Each application can convert once. Edit the existing deal to change its stage, including reopening a lost deal. The [Frappe conversion handler](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/crm/fcrm/doctype/crm_lead/crm_lead.py) defaults to rejecting duplicate conversion and also supports an explicit repeat option. CampusWeave uses the default behavior for both entry points. Existing deals are preserved. Separate applications for the same guardian may each have a deal. A loss needs a reason and closes the lead as Lost with it; marking a lead Lost closes its open deal the same way. Reopening a lost deal returns the lead to Contacted. A win sets probability to 100% and puts the linked lead in **Leads → Review leads**. Each student appears once even with multiple wins. Reopening the last win removes the lead from the queue. Open the profile from the deal or queue and choose **Review admission**. Review the class, select **Admitted** under Stage and confirm. This locks the record, creates the student in ERP with one ₹2,500 fee and grants the class course. A lead won without a value takes the admission fee as its deal value. A value entered by staff is kept. Later changes to a deal never reverse enrolment. Admins can export a CSV of the leads a report covers.
7. Switch schools and verify that the new records disappear. The demo selector intentionally gives anyone access to either fictional school.

## The home page

**CRM** opens on the person's own day. Four tiles count new emails, open requests from families, what is due today and what is overdue. **Do these first** puts everything late or due today in one list, the most pressing first, whatever it is: a request, a first reply, a follow-up or a task. **Today's schedule** holds the visits this person hosts and the interviews and tests that families have booked. A tile opens what it counts. **Due today** and **Overdue** do so in the list on the page.

- Admin, CRM Admin and CRM Manager can switch from **My work** to **Everyone**. A viewer sees the whole school's day, without requests from families. A contractor sees only their own tasks.
- New emails are counted for the school, as in the menu, because the mailbox is shared.
- `GET /crm/today` answers the whole page in one call, and the page asks again every minute while it is on the screen. Work due on a day is late from the next day. Work due at a time is late from that moment.

## Requests from families

What a parent writes to the school office in the portal or the phone app is a request on **CRM → Support**. It is the same conversation as in **ERP → Family messages**, with a status, a person and a deadline.

- **Deadline.** A request is due at the same time on the next school day. The weekly offs and holidays of the school calendar do not count. A message on a day off is due when the school opens on the second school day after it, so Sunday's message is due on Tuesday morning. CRM settings → **Rules** → **Requests from families** changes this to up to five school days, and names who gets new requests. Without a name they wait for any manager.
- **What stops the clock.** A reply does not. **Mark as resolved** does. **Ask and wait for family** does until the family answers, and the answer starts a new school day. A family that writes within seven days of the resolution opens the same request again with the same person. Later it counts as new.
- **Who sees it.** Admin, CRM Admin and CRM Manager see every request and hand them over. A counsellor or CRM User sees those given to them. ERP Admin works on all of them in ERP. Someone limited to branches sees only the students there. A viewer sees none.
- **Messages to a teacher** stay with that teacher in ERP, with the same deadline. They are not on the Support page. When one is late, administrators get an alert.
- **Alerts** in the CRM go to the person who handles the request when it arrives and two hours before it is due, and to managers as well when it is late. Staff sign-ins have no email address, so these are in the app only.
- **The family** sees Received, Being handled, Waiting for your answer or Resolved, and an alert when it is resolved. It never sees the deadline, private notes or who else worked on it.
- Two people cannot decide over each other. Every change carries the version that was on the screen, and a message from the family raises it, so nobody resolves a request over a message they have not read.

The rules are in migration 100, `packages/domain/src/{support,crmToday}.ts` and `packages/workspace/src/features/messages/RequestView.tsx`. The worker looks for deadlines once a minute. What is late is worked out from the deadline itself, so the screens are right even when the worker is not running.

## Reports

**Reports** opens with the fees expected from the leads shown: won deals plus open deals weighted by their chance of closing. Below it are the admissions funnel, what needs attention today, a six-month forecast, lost leads, the families most likely to join, sources, campaigns, referrals and results by counsellor. Headings are worked out from the figures.

- **Period and counsellor.** A period covers the leads that arrived in it, with their deals, tasks and messages. **Joining** periods come from the academic year on the lead. Ad costs appear only for all leads, because spend is recorded for a whole campaign.
- **Funnel.** Each lead counts up to its current stage. A lost lead counts up to the furthest stage in its recorded history. Leads merged as duplicates are left out.
- **Forecast.** A won deal counts on the day it was first saved as won. An open deal past its closing date counts in the current month.
- **First replies.** Only open leads can be overdue. Lost and admitted leads no longer wait for a reply.

`GET /api/crm/reports?period=&owner=` counts everything in the database and returns only totals and the five leads to call, so the page stays light for a large school. `POST /api/crm/reports/download` returns the rows for the CSV to CRM admins and [logs the download](security.md#csv-downloads). The queries are in `packages/domain/src/reports.ts`. Its lead score must give the same points as `apps/crm/src/features/crm/score.ts`.

## Website lead capture

Submit a validated form from your website backend to `POST /api/enquiries` with JSON and a school-scoped CRM writer's bearer session. Keep authentication on the server. The authenticated account determines the school. Do not put a staff session in a public web page. No external site is connected by default.

```json
{
  "id": "48852929-74c0-4963-8352-c6a73ee63faa",
  "source": "Website",
  "student": "Sample Student",
  "guardian": "Sample Guardian",
  "grade": 5,
  "email": "guardian@example.org",
  "phone": "+91 90000 00001"
}
```

Generate a fresh UUID for each submission and reuse it for retries of the same request. Student, guardian, class (1–12, or -4 to -1 for Playgroup, Nursery, LKG and UKG) and source are required. Include email, phone or both. Omit any unavailable contact method. The system accepts Indian mobile numbers with or without +91. It validates both fields when supplied. The older nested `contact.email` format is also supported. WhatsApp opt-in and call recording consent default to off. Assignment rules and stage automations apply to these leads.

Use **Edit lead** to correct the email or phone. The contact and inbox use the same email address. A phone change resets phone consent. In **Tasks**, use **Mark as completed** to move an item to **Completed**, or **Reopen** to return it to **Open**. Tabs show how many tasks are open, due today and overdue, and an overdue task is marked with how many days it is late.

The Inbox keeps the open conversation when another family moves to the top of the list. When two people edit one lead, changes to different fields are both kept; when both change the same field, the second person is told which one and keeps what they typed. The automation can never be chosen as an owner.

## Staff access

Use an ordinary OS account and a separate empty, private directory for a staff test instance. Keep the same absolute path and mode across the API, database and worker. Never convert demo data into a live school database.

```sh
export TC_HOME="$PWD/.local/staff"
export TC_DB_PORT=55439
export TC_STAFF_ONLY=1
pnpm build
pnpm start
```

Initial random administrator logins are written to `accounts.json` inside that private directory. Restrict the file like a password vault. The database stores salted scrypt hashes. In **Team access** set passwords for the sample counsellor and viewer or create staff members. Disable an account or reset its password to invalidate old credentials. Sessions last 12 hours. Sign out via the school menu. Stop the application with Ctrl+C and run `pnpm db:stop`. Run the automated suite in a separate clean shell with default settings.

See the [app role matrix](app-access.md) for CRM administration, manager, assigned user, viewer and contractor access. Only school admins manage accounts. There is no production SSO, MFA, password recovery or private team hierarchy. Only the two sample school codes are provisioned. Keep all demonstrations on loopback. Plan an identity, privacy and operational review before using real school data.

## Connector setup for an isolated integration environment

All four provider adapters have mock HTTP tests. Live account behaviour, carrier support and public HTTPS callbacks still need provider sandbox verification. No external credentials are included.

1. Use staff mode (`TC_STAFF_ONLY=1`). Sign in as the school administrator, open **CRM settings → Connectors → Configure**, enter one complete provider account and save. It works at once, with no restart. Saving signs in to Gmail, Outlook, Twilio or WhatsApp first and keeps nothing if the provider refuses. Exotel and MSG91 are saved without that check, so make a test call or send a test SMS. For Gmail and Outlook obtain the OAuth credentials separately. The demo lists the required fields and cannot accept secrets.

   Accounts are sealed with AES-256-GCM in `<school>.providers` under TC_HOME, which the API and worker must share. The server makes the key itself, in `connectors.key`, when the first account is saved. Anyone who can read all of TC_HOME, or a backup of it, can open the accounts, so restrict both. To keep the key elsewhere, set a random 32-byte hex `TC_CONNECTOR_KEY` on the API and worker, from a secret manager. New saves then use it, and files sealed with `connectors.key` still open while that file is there. Accounts under a lost key show as not set up. The next save sets the old file aside as `<school>.providers.unread-<time>`.

   Channels, the SMS service and message rules are set in the app under **CRM settings → Messaging**. See [messaging](messaging.md).

   Alternatively supply one JSON object per school using stdin, for example `node tools/connectors.mjs maple < /private/maple.json`. This replaces that school's complete encrypted configuration. Omit unused providers. Replace all examples below with approved sandbox account details. Keep plaintext files outside Git.

2. Saved accounts send for real in staff mode. Set `TC_LIVE=0` on the API and worker to hold back every connector and AI provider, for example on a copy of a real school. Razorpay and phone alerts are set on the server and still need `TC_LIVE=1`. Configured providers default to enabled. Disable or re-enable individual providers under CRM settings. The interface asks for confirmation before a live send. The worker checks the current destination, permission and consent before issuing a request.
3. Route the specific webhook paths below through a protected HTTPS gateway to the API. The public /api prefix is stripped on the way to NestJS. Preserve the raw request, signature headers and the external host/path providers sign. Never expose the unrestricted demo selector.
4. **Review** means the provider result is uncertain. Check the provider console before trying again. A crash while a request is in flight may leave **Sending**. There is no automated replay for uncertain deliveries.

```json
{
  "Gmail": { "clientId": "CLIENT", "clientSecret": "SECRET", "refreshToken": "REFRESH" },
  "Outlook": {
    "tenant": "TENANT",
    "clientId": "CLIENT",
    "clientSecret": "SECRET",
    "refreshToken": "REFRESH"
  },
  "WhatsApp": {
    "phoneId": "123456",
    "token": "TOKEN",
    "appSecret": "APP_SECRET",
    "verifyToken": "CHALLENGE",
    "version": "v23.0",
    "language": "en"
  },
  "Twilio": {
    "sid": "ACCOUNT",
    "token": "TOKEN",
    "from": "+919000000001",
    "agent": "+919000000002",
    "callback": "https://example.org/api/hooks/maple/Twilio"
  },
  "Exotel": {
    "sid": "ACCOUNT",
    "key": "KEY",
    "token": "TOKEN",
    "secret": "RANDOM_CALLBACK_SECRET",
    "region": "in",
    "from": "08000000000",
    "agent": "+919000000002",
    "callback": "https://example.org/api/hooks/maple/Exotel"
  }
}
```

- Outlook (Microsoft 365) works like Gmail through Microsoft Graph: an externally issued refresh token for the admissions mailbox, the same check every two minutes, **Sync Outlook** to do it at once, and email sent through Outlook when it is live and Gmail is not. See [the CRM guide](crm-assignment.md#outlook-mail).
- Gmail uses an externally issued OAuth refresh token with send and read access. CampusWeave reads the inbox every two minutes, up to 20 new messages of the last seven days at a time, and **Sync Gmail** does it at once. See [Incoming email](#incoming-email). There is no OAuth consent wizard, push subscription, full mailbox history, or MIME attachment sync.
- WhatsApp uses the Meta Cloud API. Choose a supported Graph version. Subscribe to GET and POST `/api/hooks/maple/WhatsApp`. Verify token challenges and app-secret signatures are checked. Outbound delivery requires opt-in. Outside the 24-hour reply window use an approved, parameter-free template by name. Non-text inbound messages are represented by type. Ambiguous and unknown senders are skipped, including shared sibling numbers. Check the provider inbox separately.
- Twilio calls the configured agent and bridges the guardian. Set the incoming voice webhook to POST `/api/hooks/maple/Twilio/incoming`. It returns TwiML for the configured agent and adds a notification in CRM views for unique matches. Answer on the agent phone. Inbound calls are not auto-recorded. Exotel supports outbound connect and status callbacks. There is no live inbound Exotel routing. Check caller ID, regional endpoint and recording availability with your provider. Hide Exotel callback query parameters from logs.
- Numbers entered in the application use ten-digit Indian mobile format. This pilot supports one provider account and one configured agent number per provider per school. No telephony subscription, vendor fees, template approvals or account provisioning are included.

## Incoming email

- Mail from an address that belongs to exactly one lead joins that lead's conversation. The conversation shows what the family wrote. The earlier email that their mail app copied below it is kept and opens with **Earlier email**. Answers written between quoted lines stay in view. A forwarded email is shown whole.
- When an address is on several leads, a reply joins the lead whose email it answers. Gmail names the conversation. For Outlook, and when Gmail does not know it, the subject decides, if only one of the leads was sent it in the last 30 days.
- When an email comes back, the conversation says **Not delivered** and why, and the lead's owner gets one alert. An automatic message to the family tries their next channel. A notice about a delay changes nothing. Outlook does not say which email came back, so the newest one with that subject and address is marked. A one-time code that comes back is not reported.
- Several emails that arrive or are added together raise one alert.
- Emails sent through Gmail show the school's name as the sender. Outlook uses the name of the mailbox.
- Mail from anyone else waits in **Inbox → New senders**. **Add as lead** creates a lead from the sender's name, address and message (source Email, child's name and class still to fill in), moves all their waiting mail into its conversation and opens it. If a lead with that address was added by hand meanwhile, the mail joins it. Mail from an address on two leads that answers neither of them stays in the list, and staff choose the child for each email.
- **Dismiss sender** hides the sender for good and removes what they wrote. Only the address is kept, so that later mail stays away.
- Newsletters and automatic mail never reach the list. They are recognised by their mailing-list headers or by a no-reply address. The list shows how many were left out, because a real enquiry sent through such a service would be among them.
- **Unopened emails.** The number beside **Inbox** counts emails that nobody has opened, from leads and new senders. It is counted for the school, not for each person, because the mailbox is shared: once a colleague has opened an email, nobody else has to. The lead's owner still gets their own alert. A conversation counts as opened when its messages have been on the screen of someone who can answer. Opening **New senders** counts everything listed there. Viewers change nothing, and someone limited to their own contacts sees only the count of their own leads. Emails stored before migration 091 count as opened. The count is looked up every minute while the CRM is open.
- A school can thank people for their first email. See [Thank you for an email](messaging.md#thank-you-for-an-email).
- Waiting mail is deleted after 30 days. Text only: attachments stay in the mailbox.
- The list is for administrators, CRM administrators, CRM managers and counsellors. Someone limited to their own contacts does not see it.
- If Google or Microsoft refuses the saved account, the list says so. A connector that is turned off is not read. The worker does the checking, so it must run with the same connector key as the API.

## Answering an enquiry

- When the last email of a family is not answered yet, the conversation shows what it asks about, such as **Ravi asks about 5 things for Class 5**. The topics and the class are found by matching words, without AI. **Prepare reply** opens one email with those topics ticked. **Answer enquiry** and **Send quotation** open the same screen at any time. Staff check every reply and press **Send reply**. Nothing goes out by itself.
- **CRM settings → Answers** holds the school's own answers, such as Admission process or Eligibility. An answer can be for all classes or for some, and the one for the class comes first. Administrators and CRM administrators write them. Under **Edit the wording** staff change the words of one reply only.
- Whether the class is open comes from the settings of online applications, the documents from the onboarding settings and the fees from the active fee plans of the class, year and branch. A class without a fee plan cannot be quoted, and the settings page names the open classes that have none.
- A concession is taken off the admission fee and needs a reason. Counsellors give up to the limit in the onboarding settings, managers and administrators up to the whole fee. The quotation has a number (`QT-2026-000001`) and a last day, goes along as a PDF and is kept with the lead's files. What was quoted never changes afterwards, even when a fee plan does.
- **Start the application** in the email is a personal link to `/apply/<school>/start`. It belongs to the lead, so no second lead is made. See [applying from a reply](admission-onboarding.md#24-when-the-family-applies-from-a-reply). It is left out when the class is not open or the family has a form already. The conversation says when the family opened it, and **Copy application link** gives staff the same link for WhatsApp.
- **Remind me to follow up** sets the follow-up date to three days later. The reply also saves the class and academic year on the lead.

## Data and operational limits

Files are kept in [object storage](object-storage.md), encrypted with AES-256-GCM, with a local media key and school-specific associated data. The API checks permissions before returning audio or file data. The recording retention period is set per provider from 1 to 365 days and applies to new recordings. The default is 30 days. The worker removes expired rows and their stored files. A provider may retain its own copy. Regular attachments have no automatic expiry. Deletion does not erase backups. Preserve keys separately, review retention and consent notices, and scan uploads. Provider audio ingestion is limited to 25 MB and specific provider hosts.

The workspace currently loads all authorised records for one school. The test with 500 extra students per school checks correctness only. Before deployment, paginate histories, test load, add operational monitoring, rehearse recovery, and validate privacy obligations for children and call recordings. The first-response metric counts first outgoing messages or completed calls, including demo activity. It uses elapsed hours without holidays or business calendars.

This release does not reproduce all Frappe CRM modules. Gaps include Outlook and generic IMAP, Facebook lead forms, enrichment, product catalogues, ERPNext sync, configurable layouts, advanced workflow scripting, territory hierarchies, business-hour SLAs and automatic leads from unknown email senders. See the [reference inventory](reference-inventory.md) for original definitions.
