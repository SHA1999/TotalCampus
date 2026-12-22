# Notifications and family messages

Families hear about school events in the portal, and by email, SMS or WhatsApp where the school turns those on. Parents and staff can also write to each other about one child. Use fictional data only.

Upstream references: Frappe [Notification](https://github.com/frappe/frappe/tree/develop/frappe/email/doctype/notification), Email Queue and SMS Settings, and Moodle messaging with per-user notification preferences. Policy differences are listed at the end.

## What alerts families

| Event | When it is raised | Who hears |
| --- | --- | --- |
| Absence | A register marks a student **Absent** for today. Correcting the mark before the worker runs cancels the alert. | Verified guardians of the student |
| Leave decision | Staff approve or reject a pending leave request | Verified guardians of the student |
| Fee due | A bill with a balance falls due within three days, and again on the day | Verified guardians of the student |
| Payment receipt | A payment is recorded against a bill. Concessions do not alert | Verified guardians of the student |
| Result published | An exam's report cards are published | Verified guardians of each student with a card |
| Notice | A notice for **Everyone** or **Families** reaches its first day. One alert per guardian, even with several children | Verified guardians of active students in the notice's class, or all classes |
| Message | A member of staff writes in a conversation | The guardian in that conversation |

Each cause raises one event, so retries, repeated saves and two workers never alert twice. A notice dated in the future waits for its first day. Moving the first day before the alert goes out moves the alert. A notice withdrawn before then sends nothing.

In-app alerts reach a guardian who has a linked Parent sign-in. Email needs the guardian's email address. SMS and WhatsApp need a mobile number. Guardians whose link is pending or revoked hear nothing.

## Set up alerts

Open **ERP → Notifications** as Admin or ERP Admin.

1. **Templates** lists each event against In-app, Email, SMS and WhatsApp. In-app is on by default. The other channels stay off until you turn them on.
2. Choose a cell to edit it. Turn **Send this alert to families** on or off and change the wording. Placeholders such as `{student}`, `{date}` or `{amount}` are filled for each family. The dialog lists those available for the event. An SMS is limited to 320 characters.
3. Save. The cell shows **edited** once the school uses its own wording. Another school's templates are unaffected.
4. Outside channels use the connectors, allowed channels and SMS service set in **CRM settings → Messaging**: Gmail or Outlook for email, MSG91 (or Twilio, if chosen) for SMS, and WhatsApp Cloud for WhatsApp. MSG91 sends only approved wording, so give each SMS alert its **MSG91 template ID**. A **WhatsApp template name** lets an alert reach families who have not written in the last 24 hours. A banner warns when a channel is on but not ready. See [messaging](messaging.md).

**Delivery log** shows the latest 300 alerts with their recipient, address and status. **Needs review** filters to those that need a person.

| Status | Meaning |
| --- | --- |
| Delivered, Read | In the parent's portal, then opened |
| Queued, Sending | Waiting for the worker, or being sent now |
| Sent | The provider accepted it and returned a message ID |
| Failed | The provider's delivery report says it did not arrive |
| Skipped | The channel is off or not connected, has no approved template, is over the month's SMS limit or was refused, or the demo is not in live mode |
| Opted out | The guardian turned this alert off. Nothing was sent |
| Blocked | The guardian's address, link or opt-out, or the template, changed before sending |
| Review | The provider's answer was unclear. Check with the provider before sending the same news again |

Unclear results are never resent automatically, matching the CRM's delivery rules.

## What parents see

Two tabs join the portal.

- **Alerts** lists alerts for every linked child, newest first. **Mark read** clears one and **Mark all read** clears the rest. **Alert settings** lets a parent turn each event off or on for each channel. Greyed boxes are channels the school does not send. A student's own sign-in sees no alerts or settings.
- **Messages** lists conversations about the selected child. **New message** writes to the school office or to a teacher who teaches the child's section and can read messages. Both tabs show an unread count.

## Family messages for staff

Open **ERP → Family messages** as Admin, ERP Admin or Education User.

- The list shows each conversation with the guardian, the student and whether it has new messages. Opening one marks it read for you.
- **New message** writes to a verified guardian of a student you may contact. Record managers can contact any active student's family. A teacher can contact families of students in sections they teach. Guardians without a portal sign-in still get the message by email, SMS or WhatsApp if the school sends Message alerts on those channels.
- Messages to the school office are visible to every Admin and ERP Admin. Messages to a teacher are visible to that teacher and to record managers, for safeguarding.

Each message has an ID chosen by the browser, so a retry after a lost response does not post twice.

## How it works

| Part | Location |
| --- | --- |
| Tables, triggers and access functions | `packages/database/migrations/021_notifications.sql` |
| Request shapes and types | `packages/contracts/src/notifications.ts` |
| Server logic and the worker step | `packages/domain/src/notifications.ts` |
| Provider calls | `packages/integrations/src/notify.ts` |
| Endpoints | `apps/api/src/notifications.controller.ts` |
| Staff screens | `apps/erp/src/features/{notifications,messages}` |
| Portal tabs | `apps/portal/src/features/{AlertsView,MessagesView}.tsx` |
| Shared conversation view | `packages/workspace/src/features/messages` |

1. Database triggers on attendance marks, student leave, fee payments, exams and notices write a row to `notification_events` in the same transaction as the change. Staff replies write one too. Nothing is raised for an uncommitted change.
2. Each second the worker queues fee reminders, then turns ready events into one `notifications` row per guardian and enabled channel, rendering the school's template. Opt-outs are recorded rather than dropped.
3. The worker then claims up to five queued outside messages per school. Each claim rechecks that the guardian is still verified, the address is unchanged, the guardian has not opted out and the template is still on.
4. Staff and families share the `/messages` endpoints. Database functions decide which side of a conversation the caller is on. Families never read the tables directly.

All six tables have forced row security. The API can read templates and the delivery log only as a record manager. Everything else goes through security-definer functions scoped to the session's school and user. The worker can only call the four delivery functions.

| Endpoint | Who |
| --- | --- |
| GET /erp/notifications, POST /erp/notifications/templates | Admin, ERP Admin |
| GET /portal/notifications, POST /portal/notifications/read, POST /portal/notifications/preferences | Parent sign-ins. Students get an empty inbox |
| GET /portal/students/:id/contacts | The child's parent |
| GET /erp/messages/students, GET /erp/messages/students/:id/guardians | Staff with roster access |
| GET /messages, POST /messages, GET /messages/:id, POST /messages/:id | Parents and roster staff, limited by the database |

See the [integration checks](../tests/notification-checks.mjs) and the browser steps in [portal-browser.mjs](../tests/portal-browser.mjs).

## Differences from upstream and known limits

- Frappe sends notifications from document events configured at runtime. Here the events are fixed in the migration and schools change only wording and channels.
- Moodle lets each user choose channels for every message type. Here parents choose per event and channel, and the school decides which channels exist.
- WhatsApp sends free text, which Meta only delivers within 24 hours of the family's last message. Approved WhatsApp templates are not mapped yet.
- SMS goes through the service chosen under Messaging. A Twilio account saved for calls sends none unless chosen. Indian DLT template registration is the school's responsibility.
- There are no staff-facing alerts, attachments, read receipts or message deletion yet. Notifications are not sent to student sign-ins.
- The online fees workstream can hand its fee reminders to the **Fee due** event instead of sending its own.
