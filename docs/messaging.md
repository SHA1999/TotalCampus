# Messages to families

A school decides which channels it uses, which service sends its SMS, and what each message says. Everything is set in the app under **CRM settings → Messaging** by an Admin or CRM Admin. Upstream references: Frappe Notification and SMS Settings. Use fictional data only.

## Channels and SMS

- **Order.** Pick up to three channels: WhatsApp, Email, SMS. Each message goes by the first one that works. Choose one to use only that channel. A channel left out is never used.
- **SMS service.** None, MSG91 or Twilio. The default is None. A Twilio account saved for calls sends no SMS unless the school picks Twilio here.
- **Monthly SMS limit.** Counts SMS parts sent this month, including ERP alerts. Codes are not counted or stopped.
- **Codes.** Sign-in, password reset and admission form codes go by the first of these channels that is SMS or email, is live and reaches the person. WhatsApp is skipped, because it allows codes only in its own kind of template. MSG91 also needs its code template. Put SMS first to have codes prove the mobile number.
- **How parents and students sign in.** With a password, a one-time code, or both. At least one stays on.
- **Review link.** The address families open to review the school, such as a Google review link.
- **Hours.** Reminders and review requests wait for these hours, India time. Other messages go at once.

## Messages

| Message | Sent when |
| --- | --- |
| Thank you for an email | Someone emails the school for the first time, off by default. See below |
| Admission form link | A deal is won |
| Form reminder | The form is still unfinished |
| Corrections needed | Staff ask for changes |
| Fee payment link | The documents are approved |
| Payment failed | An online payment does not go through |
| Welcome | The admission is complete |
| Sign-in details | A student or parent gets a sign-in, or staff send new details. It carries a link, never a password. See [family sign-in](family-sign-in.md) |
| Admission cancelled | Staff cancel the case |
| Review request | Days after the admission, off by default |

The list groups them by step. Opening one shows its wording and channels beside **What the family gets**: the designed email, WhatsApp or SMS with made-up details, kept up to date while the wording is edited. Each can be turned off, reworded, or given its own channel order. Details such as the guardian's name are added with a press.

**Send yourself a sample** sends the wording on screen, saved or not, to an address or number the administrator enters. It needs a connected channel. `POST /api/crm/messages/preview` makes the preview for CRM admins and neither saves nor sends anything.

The review request goes once per mobile number. SMS and WhatsApp need the guardian's opt-in on the contact; a new phone number clears the SMS one.

### Thank you for an email

Someone who writes to the school's Gmail or Outlook mailbox for the first time gets one email back: the enquiry arrived, and when the school will answer. The wording says two working days until the school changes it. A school can add the application form with `{apply_online}`: a sentence and a button that show only while online applications are open and `TC_PUBLIC_URL` is set. The first wording leaves it out, because that form makes a second lead when staff have already added the sender. The reply staff send carries a personal link instead.

- It goes only by email, from the mailbox they wrote to, so it needs **Email** among the school's channels. It does not count as the staff's first reply.
- **Once per address.** `email_thanks` has one row per school and address, so a second email, a retry or a second worker sends nothing. The row is deleted after a year.
- **Never answered:** newsletters, no-reply addresses, notices that an email came back, mail marked as automatic, answers and forwards (`Re:`, `Fwd:`), out-of-office notes, mail older than a day, dismissed senders, leads, and guardians of the school's students.
- **No loops.** The email carries `Auto-Submitted: auto-replied` and `X-Auto-Response-Suppress: All`, which tell other systems not to answer it. Microsoft Graph lets a sender add only the second. A school sends at most 100 a day.
- The sender's name is used only when it looks like a name, because anyone can write anything there. Otherwise the email says "Dear Parent".
- **New senders** shows whether it was sent. When the sender becomes a lead, it joins their conversation.
- Turning the message off also stops those that have not left yet.

## How emails look

Every email is designed when it is sent and carries the plain text beside it, for apps that show only text. The subject becomes the title, and the wording stays the school's own. Around it the email adds the school's name, logo and contacts from the **School profile**, a picture, the main facts and a button.

- **Admission messages and school alerts** each have a look in `packages/domain/src/emails/looks.ts`: the picture, the facts to list and the button. The sentence with the link points at the button instead. A new message or alert needs a look there.
- **Emails staff write**, bulk messages and sequences go on a plain letterhead (`letterEmail`).
- **Codes** use `codeEmail`, which shows the code large and never carries a link.
- **Pictures** travel inside the email, so mail apps have nothing to block and the server need not be reachable. They are in `packages/domain/email-art`, drawn from the phone app's art by `tools/email-art.mjs`.
- Alerts show **Open the parent portal** only when `TC_PUBLIC_URL` is set.
- If designing fails, the email still goes, as plain text.

`render.ts` only writes HTML. It uses tables and inline styles because mail apps ignore most modern CSS. The colour is the same green for every school.

## How a channel is chosen

A channel works when it is allowed, its connector is live and on, and the family has that address. In addition:

- **SMS by MSG91** needs the approved template ID on the message. Any SMS needs room in the monthly limit.
- **WhatsApp** needs an approved template name, or a message from the family in the last 24 hours.

After sending:

| Outcome | What happens |
| --- | --- |
| Accepted | **Sent**, then **Delivered** when the provider reports it |
| Refused, or reported as failed | The next channel is tried |
| Provider busy | Tried again up to five times, with longer gaps |
| Unclear answer | **Review**. It is never sent again by itself, so no family gets it twice |
| No channel works | It waits under **Tasks → Needs sending** |

**Needs sending** shows the finished message with links to open it in WhatsApp, SMS or email on the staff member's own device, a copy button and **Mark as sent**.

## Set up MSG91

1. Register the school and its wording on an Indian DLT portal. This is a legal requirement for SMS in India.
2. In MSG91, add each approved wording as a template. Name its variables as in CampusWeave, such as `guardian` and `link`.
3. In **CRM settings → Connectors → MSG91**, enter the auth key and a delivery report secret of at least 16 characters.
4. In MSG91, add a webhook that posts JSON to `/api/hooks/<school>/MSG91` with the secret in an `x-report-secret` header.
5. In **Messaging**, choose MSG91, add the template ID for sign-in codes (one variable, `code`), and paste each message's template ID.
6. Open a message and use **Send yourself a sample**.

Connectors can be entered in the app when the server runs in staff mode. `TC_LIVE=0` holds back all sending. See [CRM](crm.md).

## Data

Migration 050 adds `message_settings` and `message_rules`, and turns the onboarding outbox into `lead_messages`, one row per channel tried. Links are filled in when a message is sent or shown, and are not stored. Rule and settings changes are in the audit log. Migration 091 adds `email_thanks`, apart from `lead_messages` because its receiver is not a lead yet.

Rules live in `packages/domain/src/messaging.ts`, sending in `onboarding/delivery.ts`, and MSG91 in `packages/integrations/src/msg91.ts`. ERP alerts keep their own switches under [Notifications](notifications.md) and follow the same allowed channels, SMS service and limit.

## Limits

- MSG91 was tested against a simulated API only.
- Designed emails were checked in Chrome and against simulated Gmail and Outlook APIs, not in real mail apps.
- The CRM composer, bulk messages and nurture sequences do not send SMS.
- Review links are not tracked, so the app does not know who left a review.
