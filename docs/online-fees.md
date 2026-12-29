# Online fee collection

This adds instalments, late fees, receipts that settle several bills, parent payment in the portal, refunds and collection reports to [Fee billing](finance.md). The demo uses a local **payment sandbox** that behaves like a payment provider. No money moves, and the sandbox is marked as such on every screen that uses it. Use fictional data only.

## For the accounts office

Open **ERP → Fee billing**.

- **Instalments.** In **New fee plan**, choose under **Families pay** how many terms there are, up to 12, then change the names, dates and shares as needed. **Add instalment** adds one more. Shares must add up to 100%. Equal shares are exact, so ₹45,000 in three terms is ₹15,000 each. **Issue bills** then bills every instalment at once, each with its own due date, or only one of them. An instalment whose date has passed is due on the bill date. It bills that share of every charge under the instalment's name and due date. The parts of a charge always add up to the charge itself: each instalment takes the difference of rounded running totals.
- **Term fees tab.** Choose a fee plan to see every student with their terms: paid, to pay or overdue, and when the family was last reminded. **Set terms** puts what a student still owes for the plan in 1 to 12 terms, with rupee amounts for one student or shares for several. The bills that nothing was paid on are cancelled and one bill for each term takes their place, in one step. Bills that are paid, part paid or handed out stay. A student with their own terms is skipped when the class is billed later.
- **Reminders.** **Remind** in Term fees, **Send reminder** on a bill and **Remind all** under Overdue fees send the **Fee due** alert by the ways the school has turned on (see [Notifications](notifications.md)). It covers the overdue bills, or the next one due. A student's family gets at most one a day by hand.
- **Downloads.** Every bill and receipt has a PDF with the school's letterhead: on a bill, under Collections, in the student record, in the portal and phone app, and for the admission fee in the admission case once the student has a bill.
- **Late fees.** A plan can have a flat late fee and a grace period in days. **Apply late fees** bills the fee once for every bill of that plan still unpaid after its due date plus the grace period. The bill is named "Late fee · <term>" and posts to the new **Late fees** income account (4050). Bills that already have a late fee are skipped, so it is safe to run every day. Cancelling a late-fee bill lets it be charged again.
- **Collect payment.** Search a student by name or admission number, tick their open bills (or a brother's or sister's), and enter the amount for each. One receipt voucher (RC) covers them all. Reversing any payment from that receipt reverses the whole receipt.
- **Collections tab.** Daily collection by date and method for up to three months, the receipts behind it, online refunds, the latest online payments, and **Overdue fees by student** with the guardian's name and phone, largest balance first.
- **Refunds.** In **Online payments**, **Refund in full** returns the whole payment through the gateway and reopens its bills. **Refund advance** returns only money received above what the bills still owed (see below). A refund cannot be undone. An online payment cannot be reversed from the bill: refund it instead, so the ledger and the gateway agree.

Admin, ERP Admin and Accounts Manager can collect, apply late fees and refund. Accounts User can read the reports.

## For parents

In **Portal → Fees**, a parent with a verified link sees **Pay ₹… online** with every open bill ticked. A parent of several children sees the bills of all of them, grouped by child, and pays them together. One payment holds up to 60 bills. Untick any bill to leave it for later. In the sandbox a dialog offers **Pay (test)** and **Make it fail**. A failed attempt charges nothing and can be retried. After payment each bill shows "Paid online" with the payment ID, and **Online payments** lists every attempt with its status. Student sign-ins see the same bills without the button.

## How a payment is recorded

1. The parent's request creates a **payment order** with the bills and amounts fixed at that moment. The database only accepts an order for open bills of the parent's own verified children.
2. Checkout returns a payment ID and an HMAC-SHA256 signature over `order_id|payment_id`. The API verifies the signature, then records the payment.
3. The gateway also sends a signed webhook (`payment.captured` or `order.paid`) to `POST /api/hooks/<school>/Razorpay`. The `X-Razorpay-Signature` header is checked against the raw body. Each `X-Razorpay-Event-Id` is stored and handled once; a replay returns the earlier outcome.
4. Whichever arrives first posts the receipt. The second sees the same payment ID and changes nothing.
5. If a bill was paid at the office in the meantime, the receipt takes only what each bill still owes. The rest is held in **Fee advances** (2300) for the office to refund.
6. If the gateway reports a different amount or a currency other than INR, the order is held as **Review** and nothing is posted.

Parents have no ledger access, so steps 2 to 6 run as the school's owner account (`staff-<school>`), the same account the existing webhooks use. If that account is turned off, payments are not recorded and the gateway retries its webhook.

| Event                | Debit                                                              | Credit                                                         | Voucher |
| -------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------- | ------- |
| Receipt across bills | Cash in hand, Bank account, or Payment gateway for online          | Fees receivable for each bill, and Fee advances for any excess | RC      |
| Late fee             | Fees receivable                                                    | Late fees                                                      | FB      |
| Full refund          | Fees receivable for each bill it paid, and Fee advances still held | Payment gateway                                                | RF      |
| Advance refund       | Fee advances                                                       | Payment gateway                                                | RF      |

**Payment gateway** (1020) holds online money until the gateway settles to the bank. Record each settlement with a journal entry: debit Bank account and Gateway charges (an expense account the school adds), credit Payment gateway.

## Setting up a provider

Online payment is optional and each school chooses for itself. An administrator opens **My apps → Payments** (`/access/payments`). A new school starts with online payment off: families see their bills and pay at the office.

| Choice                 | What families can do                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Off                    | See bills. An approved admission form asks them to pay at the office                                   |
| Practise without money | Press Pay and have the bill marked as paid. No money moves. Turn this off before real families sign in |
| Razorpay               | Pay with UPI, cards, net banking or wallets in Razorpay's window                                       |
| Cashfree               | The same through Cashfree's page                                                                       |

To add a provider, choose **Add keys** and paste the keys from its dashboard. They are tried with the provider before they are saved, and a wrong key is refused. Then choose **Use Razorpay** or **Use Cashfree**. A school can keep keys for both and use one at a time. Test keys and live keys both work, and the page says which kind is in use.

Last, copy the webhook address from the same card into the provider's dashboard. It is `https://<your host>/api/hooks/<school>/Razorpay` or `.../Cashfree`. Without it a payment is still recorded when the family returns to the page, but not when they close it early. The card shows when the provider last reported something.

- **Razorpay** needs the key ID, key secret and a webhook secret of your choice. Events: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed` and `refund.failed`.
- **Cashfree** needs the app ID and secret key, and signs webhooks with the same secret. Events: payment success, payment failed and refund status.

A payment is always checked with the provider it was made through. Turning payment off or changing provider leaves earlier payments, and their refunds, with the old one as long as its keys stay. Removing keys means those refunds are made on the provider's own website.

Keys are sealed with the server's connector key before they reach the database, and no API answer returns them. Adding them needs `TC_STAFF_ONLY=1` on the server, and `TC_LIVE=0` stops calls to providers. The earlier `TC_RAZORPAY_*` settings are no longer read. Practice payments are signed with `payments.key` in `TC_HOME`.

## Implementation

Migration `020_online_fees.sql` adds `fee_instalments`, late-fee columns on `fee_plans` and `fee_bills.late_for`, `fee_receipts` with `fee_payments.receipt_id`, `payment_orders`, `payment_refunds` and `gateway_events`, the three accounts, the `RF` voucher series and the `Online` method. Every new table has forced row security. Migration `092_payment_connectors.sql` adds each school's provider and its sealed keys. Migration `109_term_fees.sql` adds `fee_bills.term_of` (the instalments that a student's own term stands for), `remind_fees()`, `fee_reminders()` and `fee_paper()`, and `fee_plans.even_terms` for plans in equal parts. Families reach orders only through `family_open_bills()`, `family_owns_bills()` and `family_orders()`.

| Boundary                                        | Where it is enforced                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Every posting balances                          | The existing deferred trigger. Checks reconcile Fees receivable to unpaid bills after each step |
| One late fee per bill                           | Partial unique index on `fee_bills.late_for`                                                    |
| A receipt settles each bill once                | Partial unique index on `fee_payments(receipt_id,bill_id)`                                      |
| A payment is recorded once                      | Unique gateway payment ID per gateway, order row lock, and the per-school ledger lock           |
| A reminder goes out once a day                  | Unique source on `notification_events`, one for each student and day                            |
| A family downloads only its own papers          | `fee_paper()` checks the caller, and a file link is signed and short-lived                      |
| A webhook is handled once                       | Primary key on `gateway_events(school,gateway,event_id)`                                        |
| A parent pays only their children's bills       | Insert policy on `payment_orders` and the domain check                                          |
| A refund happens once                           | Request ID on the refund entry and a unique full refund per order                               |
| The gateway is never called on a failed posting | The refund call is the last step of the transaction                                             |

Code: `packages/domain/src/{onlineFees,termFees,feePapers}.ts`, changes in `billing.ts`, `gateways.ts`, `packages/integrations/src/{razorpay,cashfree,gateway,checkGateway}.ts`, `packages/contracts/src/payments.ts`, `apps/crm/src/features/payments`, `packages/workspace/src/features/payments`, `packages/contracts/src/finance.ts` and `portal.ts`, `apps/api/src/payments.controller.ts`, `apps/erp/src/features/billing/{CollectDialog,CollectionsPanel,PlanDialogs,TermFeesPanel,TermsDialog,ReminderDialog}.tsx` and `apps/portal/src/features/FeesView.tsx`. Checks are in [online-fee-checks.mjs](../tests/online-fee-checks.mjs) and [term-fee-checks.mjs](../tests/term-fee-checks.mjs), with browser steps in [finance-browser.mjs](../tests/finance-browser.mjs) and [portal-browser.mjs](../tests/portal-browser.mjs).

| API                                  | Purpose                                                           |
| ------------------------------------ | ----------------------------------------------------------------- |
| GET `erp/open-bills?q=`              | Open bills for a student search                                   |
| POST `erp/receipts`                  | One receipt across several bills                                  |
| POST `erp/late-fees`                 | Bill due late fees                                                |
| GET `erp/fee-reports?from=&to=`      | Daily collection, receipts, refunds, defaulters and online orders |
| POST `erp/payment-orders/:id/refund` | Full or advance refund                                            |
| GET, POST `erp/fee-plans/:id/terms`  | Students of a plan with their terms, or set terms                 |
| POST `erp/fee-reminders`             | Remind the families of chosen bills                               |
| GET `erp/students/:id/fees`          | Every bill of one student                                         |
| GET `fee-papers/:kind/:id`           | A signed link to the PDF of a bill or receipt                     |
| GET `fee-files/:ticket`              | The PDF itself                                                    |
| GET, POST `portal/payments`          | A family's orders, or start paying chosen bills                   |
| POST `portal/payments/:id/sandbox`   | The sandbox checkout                                              |
| POST `portal/payments/:id/confirm`   | Verify checkout's signature and record the payment                |
| POST `hooks/:school/Razorpay`        | Signed gateway webhook. Also `hooks/:school/Cashfree`             |
| GET, POST `payments/settings`        | The school's provider and what it has set up                      |

## Reference and differences

Compared with the record definitions of ERPNext Payment Request, Payment Entry (references table) and Dunning, Education Fee Schedule and Fees, and Frappe Payments' Razorpay Settings, and with Razorpay's documented order, checkout signature, webhook and refund flows. No upstream code is used. Their controllers were not run.

| Here                                         | Frappe apps                                       |
| -------------------------------------------- | ------------------------------------------------- |
| Instalments are shares of one plan           | Payment terms templates on the fee structure      |
| One flat late fee per plan, billed on demand | Dunning types with interest and fees, and letters |
| Advance held when a bill was paid meanwhile  | Unallocated amount on Payment Entry               |
| Each school has its own keys                 | Gateway settings per company                      |

## Not built yet

- **Automatic reminders for overdue fees.** Staff send these by hand. Only bills that are about to fall due are reminded automatically.
- Automatic daily late fees from the worker, percentage late fees, partial refunds of an allocated payment, gateway settlement import and GST on fees.
- Decisions for the school's accountant: whether late fees are income or a separate fund, how gateway charges are booked, and receipt wording before real use.
