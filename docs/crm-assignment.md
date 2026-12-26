# CRM: lead assignment, follow-up, capture and growth

Every new lead gets an owner the moment it is saved, from any source: the lead form, `POST /api/enquiries`, a CSV import or the public application form. The design follows the assignment rules in [Frappe CRM](https://docs.frappe.io/crm/assignment-rule), [Zoho CRM](https://help.zoho.com/portal/en/kb/crm/automate-business-processes/assignment-rules/articles/set-assignment-rules), [HubSpot lead rotation](https://knowledge.hubspot.com/workflows/assign-and-rotate-record-owners-using-workflows) and Salesforce lead assignment rules: ordered rules, a pool of people, a distribution method, an availability check and a backup owner. No upstream code is used.

## How an owner is chosen

1. **Same family.** If another open lead has the same guardian mobile number and its owner is available, the new lead goes to that owner. Siblings share one counsellor. Leads owned by the school administrator account are not used for this.
2. **First matching rule.** Active rules are checked by priority, lowest number first. A rule matches on lead source, class range, a campaign word, weekdays and hours in India time. Empty conditions match everything. Only the first matching rule is used.
3. **Available people.** From the rule's pool, the database skips anyone who is inactive, a viewer, marked away, on approved staff leave today (through the HRMS staff record linked to their sign-in), or at the rule's open-lead limit. Open leads are those not Admitted or Lost.
4. **Method.**
   - **Fixed** takes the first available person in pool order.
   - **Round robin** takes the next available person after the one who got the last lead from this rule.
   - **Load balanced** takes the person with the fewest open leads, then the one who has waited longest for a lead.
5. **Backup.** If nobody in the pool is available, the rule's backup owner gets the lead when they are available. Otherwise the school administrator account gets it. A lead is never left without an owner.

The first-response deadline comes from the matching rule (24 hours when none matches). The choice and its reason are written to `campus.assignment_log`, shown under **Owner** on the lead. The rule row is locked while picking, so two leads arriving together still rotate correctly. A CRM user who can only see their own leads keeps any lead they create.

## Screens

- **CRM settings → Rules** lists rules in priority order. **Test with a lead** shows which rule and person a lead with a given source, class and campaign would get right now. **Team availability** shows each counsellor's open leads, leave and away status. Counsellors can mark themselves away; CRM admins and managers can do it for anyone.
- **CRM settings → Automation** creates a task for the lead's owner when a lead enters a stage, optionally only for some sources and due some days later. These were part of the old one-owner rule.
- **The lead → Change owner** moves a lead and its open tasks to someone else with an optional reason.

## Lost leads

A lead can move to **Lost** from **Edit lead** with a reason. Lost leads drop out of follow-ups and open-lead counts, and Reports group them by reason. Moving a lost lead to any other stage reopens it and clears the reason.

## Online applications

An application from `/apply/<school>` now creates its CRM lead straight away, with the same id, at stage **Applied** and source Website. It is assigned like any other lead. When staff reject the application, or the family declines or withdraws, the lead closes as Lost. Admission still happens from **Applications** once the family accepts, and it moves this same lead to Admitted. Leads that came from an application cannot be admitted directly from the lead.

## Duplicates

The lead form warns before saving a lead whose mobile number or email and student name match an open lead. **Contacts → Duplicates** lists pairs with the same student name and the same mobile number or email. **Merge** keeps one lead and moves the other's conversation, calls, files, tasks and deal onto it, fills in a missing email, then closes the copy as Lost with "Duplicate of …". An admitted lead or one from an online application is always the one kept. Two leads that both have deals are not merged.

## Alerts and response deadlines

The **Alerts** button in the CRM header lists, for the signed-in person only: leads assigned to them, family replies on their leads, tasks given to them by someone else, first responses that went overdue and leads moved to them by escalation. Database triggers write the alerts, so leads from every source raise them.

**Rules → Response hours** can count deadlines in office hours only (days and opening hours in India time). A lead that arrives on Saturday evening with a 4-hour target is then due 4 office hours later. A message or completed call in the CRM counts as the first reply. **Mark as replied**, on the lead and in the Inbox, records one made outside the CRM. Each rule can also say what happens once when its first response is missed: nothing, alert the CRM managers, or reassign the lead to the next available person in its pool. The worker checks every minute and escalates each lead once.

## Lead capture

**CRM settings → Lead capture** brings leads in without anyone typing them:

- **Public enquiry form** at `/apply/<school>/enquire`: a short form (guardian, child, mobile, optional email, class, question) for the school website or ads. It can be embedded with an iframe. `utm_source`, `utm_medium` and `utm_campaign` in its link are stored on the lead (campaign in the lead's Campaign field, the others under **Came from**). A hidden field turns away bots, and each address gets 10 tries in 10 minutes.
- **Webhook key.** CRM admins make a key, shown once; only its SHA-256 hash is stored. Replacing it stops the old key.
- **Google Ads lead forms** post to `/api/hooks/<school>/google-ads` with the key in Google's "key" field. Google's test button only checks the key.
- **Facebook and Instagram lead ads** post to `/api/hooks/<school>/Facebook`. This uses the WhatsApp connector's Meta app: the same verify token and app-secret signature, and its token needs `leads_retrieval` to read each lead from the Graph API. Not tested against Meta from here.
- **Other sites, Zapier or Make** post JSON to `/api/hooks/<school>/leads` with the key in an `x-lead-key` header. Fields: `name` (or `full_name`, `first_name` and `last_name`), `phone`, `email`, `student_name`, `grade` or a question mentioning class, `source` (one of the lead sources), `utm_campaign`, `utm_source`, `utm_medium`. Unknown fields go into the lead's note.
- **Unknown numbers.** A Twilio call or WhatsApp message from a mobile number the CRM has never seen creates a lead (source Phone or WhatsApp) before it is logged, so a missed call is never lost. Email from an unknown address waits for staff instead, see [Incoming email](crm.md#incoming-email).

A family that already has an open lead with the same mobile number or email is never added twice: the lead gets a history entry and its owner an alert. Captured leads are assigned by the rules above like any other lead. New sources Facebook ads, Google ads and WhatsApp can be used in rules.

## Bulk actions

On **Leads**, tick leads (or a whole page) to **Change stage**, **Change owner** (CRM admins and managers) or **Send message** to each of them. Admitted leads are skipped by a stage change. A message is personalised with `{{guardian}}` and `{{student}}` and goes through the same checks as a single message, so leads without WhatsApp opt-in or an email are skipped and counted.

## Lists of leads

**Leads → Upload leads** adds up to 1,000 people from an Excel or CSV file, or pasted rows. Assignment rules, siblings and lead caps apply as they do to a single lead. A lead whose class is not known only matches rules that cover Class 1 to 12. See [lead upload and download](lead-import.md).

## Campaigns and cost per admission

**CRM settings → Campaigns** lists campaigns with their channel, dates and spend so far. A lead belongs to a campaign when its Campaign field has the same name (case ignored); the lead form suggests campaign names, and the enquiry form fills the field from `utm_campaign`. **Reports → Campaigns** shows each campaign's leads, admissions, spend, cost per lead and cost per admission. CRM admins and managers manage campaigns.

## Nurture sequences

**CRM settings → Automation → Nurture sequences** sends timed steps once a lead reaches a stage (New, Contacted, Visit scheduled or Applied), optionally only for some sources. Each step is an email, a WhatsApp message or a task for the lead's owner, on a day counted from when the lead reached the stage. `{{guardian}}` and `{{student}}` are filled in. A sequence stops when the family replies, when the lead is admitted or lost, or when staff press **Stop sequence** on the lead. The worker sends due steps once a minute, from the lead's owner, with the same opt-in and connector checks as a single message: a step that cannot go (no email, no WhatsApp opt-in, connector off, a live WhatsApp step without an approved template name) is skipped and noted in the lead's history. Outside staff mode messages are recorded as demo sends.

## Campus visits

**Book visit** on a lead books a campus tour, counselling meeting or entrance test with a host, date and time (India time). A new booking moves a New or Contacted lead to **Visit scheduled**, and the host gets an alert when someone else books or moves their visit. **Update** records Attended, No show or Cancelled.

## Lead score

Each open lead shows a score from 0 to 100 with its reasons: temperature, stage, referral or walk-in source, family replies, an attended or missed visit, recent activity, an overdue follow-up and whether both phone and email are known. Every lead starts at 20 points, and the lead shows that line with the rest. From 40 it reads Possible and from 70 Likely. A new lead that nobody has rated, met or heard from reads Too early to tell instead of Unlikely. **Reports → Call these families first** lists the highest five. The score is worked out in the browser from data the person can already see, so it changes as soon as the lead does.

## Referrals

The lead form has **Referred by**. When a referred lead is admitted its referral reward becomes due and CRM admins and managers get an alert. **Mark reward given** on the lead records it. **Reports** counts leads per referrer and shows rewards still due.

## Lead lists at scale

**Leads** and **Follow-ups** filter by stage, class, source and owner, and show 8, 25, 50 or 100 rows a page. **Save view** keeps the current search and filters under a name for the person who saved it; **Saved views** brings them back and **Delete view** removes one. Long CRM lists (contacts, tasks, calls, settings) show 50 rows at a time with **Show more**.

## Outlook mail

The **Outlook** connector sends and imports email through Microsoft Graph for schools on Microsoft 365. It needs an Entra app registration with delegated `Mail.Send`, `Mail.Read` and `offline_access`, and a refresh token for the admissions mailbox: directory (tenant) ID, application (client) ID, client secret and refresh token. Email goes through Outlook when Outlook is live and Gmail is not. **Sync Outlook** in the Inbox imports the last week's inbox messages from known contacts, like Gmail. Tested against a simulated Graph API only.

## Install as an app

The workspace has a web app manifest, so staff and families can install CampusWeave from Chrome, Edge or Safari ("Install app" or "Add to Home Screen"). It opens in its own window with the CampusWeave icon. It needs the network; there is no offline mode.

## Not done

- **ERPNext sync.** CampusWeave keeps its own records; pushing leads or students into a separate ERPNext site needs that site's URL, API keys and field mapping, so it is left until a school asks for it.
- **Generic IMAP mail.** Gmail and Outlook cover most schools. Plain IMAP and SMTP need a long-running mail client and stored passwords, which the connector design avoids.
- **Native mobile apps.** The installable web app covers phones for now.

## Upgrade

Migration `024_crm_assignment.sql` turns each earlier one-owner rule into a Fixed rule with the same owner, deadline and source, and its task into a stage automation. Open applications from before the upgrade get their leads during the migration.

Migration `025_crm_followup.sql` adds alerts, office hours and escalation and makes the media-to-call link deferrable for merging. Migration `026_crm_capture.sql` adds the tracking columns, lead capture settings and the public capture functions. Migration `027_crm_growth.sql` adds campaigns, sequences and their runs, visits and referral columns. Migration `028_crm_views.sql` adds saved views.
