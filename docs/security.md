# Secure sign-in and audit log

> By default people sign in through [Keycloak](keycloak.md), which then owns passwords, two-step codes, lockout and single sign-on. This page describes the audit log, which both modes share, and the built-in sign-in used by `pnpm dev:local` (`TC_AUTH=local`) and the offline tests. In Keycloak mode the built-in sign-in routes are closed, and failed sign-ins, lockouts and password changes are copied from Keycloak into the same audit log when an administrator opens it.

Staff, parents and students sign in with a username and password. Parents and students can use a mobile number or email as the name, and a one-time code instead of a password, as the school allows. See [family sign-in](family-sign-in.md). Administrators can turn on two-step sign-in, see and end anyone's sessions, unlock accounts and read an audit log of sign-ins and record changes. Migration `019_secure_signin.sql` adds the tables and functions. Use fictional data only.

## Try it

Start the local demo with `pnpm dev:local`. The demo selector still opens Maple Grove or Cedar Heights as `staff-<school>`. Its generated password is in `.local/demo/accounts.json`.

1. Open **Security** from My apps, the **School settings** (gear) button in the header, or the account menu (**Security and sessions**). Team access, Audit log and Security open in the main shell, without an app sidebar, with tabs to move between them. In the owner portal the gear button opens Security, and **Back to owner portal** leads back. Change the password, add a recovery mobile, turn on two-step sign-in, or sign out other sessions.
2. Turn on two-step sign-in: enter the current password, add the setup key to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password and similar), and type the six-digit code. Save the eight recovery codes. They are shown once.
3. Sign in from another tab with **Sign in with a username**. After the password, the form asks for the code. A recovery code works once in its place.
4. Open **Audit log** as an administrator. **Activity** lists sign-ins, account changes and record changes, newest first, with filters by type and username, paging and CSV download. A record change is shown in plain words with the name of the person it is about, such as **Changed student**, and leaves out internal ids and empty fields. The CSV keeps every stored field. **Sessions** lists every open session and can end one. **Accounts** shows each sign-in's two-step status, lock, last sign-in and open sessions, with **Unlock**, **Reset two-step** and **Sign out everywhere**.
5. For a parent: link a Parent sign-in to a verified guardian whose record has a mobile number (ERP → Students), or let the parent add a recovery mobile under Security. On the sign-in screen choose **One-time code**, enter the number and **Send code**. In demo mode the sandbox shows the message on screen. Enter the code to sign in.
6. **Forgot password?** sends a reset code to the account's recovery mobile, or to the linked guardian's mobile or email for a parent. For a student it goes to a parent. Staff without a recovery mobile ask an administrator, who sets a new password in Team access.

## Rules

| Rule | Behaviour |
| --- | --- |
| Passwords | At least 12 characters, stored as scrypt hashes with a random salt. Changing or resetting a password ends every session of that login. Team access changes to a member's password, role or active state also end their sessions. |
| Lockout | Five wrong passwords or two-step codes lock the login for 15 minutes. The database keeps the count, so restarts do not reset it. A per-process brake answers unknown logins the same way, so the message does not reveal which accounts exist. An administrator can unlock early. |
| Sessions | Each sign-in opens a row in `campus.sessions`. The signed token names that row. Every request checks that the row is open, not past its 12-hour limit and active within the idle window (120 minutes, `TC_SESSION_IDLE_MINUTES` from 5 to 720). Ending a row takes effect on the next request. A sign-in from the installed [phone app](mobile-app.md) lasts 30 days without use and 180 days at most. Demo selector sessions are reused per browser so reloads add no rows. |
| Two-step sign-in | RFC 6238 codes, 30-second steps, one step of clock drift. Each step is accepted once. Secrets are sealed with AES-256-GCM using `mfa.key` in the server home and never leave the server after setup. Recovery codes are stored as SHA-256 hashes and each works once. Staff only. Parents and students use their password or a one-time code. |
| One-time codes | Six digits, valid 10 minutes, five guesses, at most three per login and purpose in 15 minutes. Stored as an HMAC, never as the code. The reply is the same whether or not the number matches, and a number shared by two parent sign-ins matches neither. Codes go by the first channel in CRM settings → Messaging that is SMS (MSG91 with its code template, or Twilio) or email (Gmail or Outlook, to the linked guardian's email), is live and reaches the person. In staff mode with no such channel nothing is sent and the audit log says **Code not sent**. The demo uses a sandbox, which delivers nothing and shows the message on screen. |
| Audit log | `campus.audit_log` is append-only. The API role can read it only as an administrator of the same school and can write only through `campus.audit_event` (sign-in and account events) and `campus.log_download`. Triggers record creates, changes and deletes on students, guardians, guardian links, enquiries, annual enrolments, staff, salaries, pay runs, leave, fee plans, bills, payments, journal entries, accounts, supplier payments, report cards, notices, memberships and portal links. Changed fields are kept with old and new values cut to 200 characters. Password hashes, secrets, tokens and codes are never copied. For the personal details and the [bank and tax numbers](staff.md#bank-and-tax-numbers) of staff the log names what changed without the values, and opening the full numbers writes a **Viewed** entry. |
| Demo selector | On unless `TC_STAFF_ONLY=1` or `TC_DEMO_SELECTOR=0`. When off, the shell opens the sign-in screen and `POST /demo` returns 403. The selector skips passwords and two-step sign-in, so it must stay off for any real use. |

## CSV downloads

Only administrators can download records as CSV. Every download is one entry of the type **Download** in the audit log, with the person, the time, the IP address, the number of rows and the filters. The entry is written in the same transaction that reads the rows, so a download that cannot be logged fails.

| Download | School admin | CRM Admin | Everyone else |
| --- | --- | --- | --- |
| Audit log | Yes, up to the newest 10,000 matching entries | No | No |
| Leads | Yes | Yes | No |
| CRM report | Yes | Yes | No |
| Staff reports | Yes | No | No |
| Rows to fix in a lead upload | Yes | Yes | No |

The rows to fix come from the person's own file and stay in the browser, so for these the server checks the role and records the download without seeing the rows. The blank lead template holds no records, so anyone who can upload leads can save it and it is not logged. Lead downloads from before migration `058_download_log.sql` are under the type **Record**, without an address.

A new download needs a route ending in `/download` that calls `logDownload` in `packages/domain/src/downloads.ts`, and its roles in `campus.log_download`. The address is found as described under [Limits on requests](#limits-on-requests).

## Limits on requests

These apply in both sign-in modes. `apps/api/src/limits.ts` holds the request limits and `packages/database/src/index.ts` the database limits.

| Limit | Value | Setting |
| --- | --- | --- |
| Requests from one session | 600 a minute, then 429 | `TC_REQUESTS_PER_SESSION` |
| Requests from one address | 6,000 a minute, because a school can share one address. Requests from the server itself do not count | `TC_REQUESTS_PER_ADDRESS` |
| Public forms and family links | A few attempts for each address in ten minutes, set for each step | |
| Size of a request | 1 MB. CRM files, imports, photos, onboarding documents and course file parts may be larger | `large` in `limits.ts` |
| Database query | 20 seconds, then 503 | `TC_DB_STATEMENT_MS` |
| Deadlock | A transaction that PostgreSQL cancels to end a deadlock is tried again, three times at most | |
| Database connections of one API process | 10. A request waits up to 10 seconds for one, then gets 503 | `TC_DB_CONNECTIONS` |

The sender's address is read from the end of `X-Forwarded-For`, skipping our own proxies, so an address that the sender adds is ignored. By default proxies on the same machine or a private network are trusted. Set `TC_TRUSTED_PROXIES` to a comma-separated list of addresses or ranges for anything else, such as a load balancer with a public address. The API itself must never be reachable from the internet.

Counts live in the memory of one API process. Before running several, move them to a shared store.

## API

All bodies are strict JSON. The school and actor come from the session, never from a mutation body.

| Route | Purpose |
| --- | --- |
| POST /login | `{school, login, password}` returns `{token}`, or `{challenge}` when two-step sign-in is on |
| POST /login/code | `{challenge, code}` with an authenticator or recovery code returns `{token}` |
| POST /login/mobile, /login/mobile/verify | `{school, who}` sends a family code; `{school, who, code}` returns `{token}`. `who` is a mobile number, an email or a username |
| POST /password/reset, /password/reset/finish | `{school, login}` sends a reset code; `{school, login, code, password}` sets the password |
| GET /auth/security | Your account state and open sessions |
| POST /auth/logout, /auth/sessions/:id/end, /auth/sessions/end-others | End this, one or all other sessions. Administrators can end anyone's at their school |
| POST /auth/password, /auth/recovery-phone | Change password (returns a new token) or recovery mobile; both need the current password |
| POST /auth/two-step/setup, /enable, /disable | Set up, confirm with a code (returns recovery codes) or turn off |
| GET /auth/admin, POST /auth/accounts/:login | Administrators: accounts and sessions; `unlock`, `resetTwoStep` or `endSessions` |
| GET /auth/audit | Administrators: `category`, `person` and `before` (an entry id) filters, 50 entries a page |
| POST /auth/audit/download | School administrators: `category` and `person` filters, the newest 10,000 matching entries. Writes a Download entry |

## Upstream comparison

Traced from the published Frappe Framework behaviour (User, Login Manager, two-factor, Activity Log, Version, Access Log) and Moodle authentication (manual accounts, lockout, forgot password, MFA). Observed upstream features kept here: hashed passwords, lockout after failed attempts, reset by one-time link or code, session listing and revocation, TOTP with an authenticator app, a sign-in activity log and per-document change history. Differences: CampusWeave logs record changes in one school-scoped table instead of one Version row per document, sends one-time codes rather than email links, keeps sessions per browser tab, and has no social sign-in, LDAP or SAML of its own. No upstream code was copied.

## Not covered yet

- No QR code on the two-step setup screen; the key and an `otpauth://` link are shown instead. A QR library can be added later without changing the stored data.
- IP addresses are not recorded. The API sits behind the Next.js proxy, which does not pass a trustworthy client address in the demo.
- No retention or archiving policy for the audit log yet. Choose one with the school before real use.
- Email reset links, Google Workspace or Microsoft Entra accounts and a required two-step policy per role are future work.
- The built-in sign-in is for local use. With `TC_ENV=production` the API only starts with [Keycloak](keycloak.md#production).

## Tests

[Security checks](../tests/security-checks.mjs) run inside the integration suite: sessions and sign-out, tampered tokens, lockout and unlock, administrator-only reads across both schools, password change, two-step codes and replay, parent mobile codes, password reset, audit entries without secrets and the demo flag. The [browser journey](../tests/security-browser.mjs) covers the audit log tabs, ending a session, two-step setup and sign-in, a parent's recovery mobile and mobile-code sign-in, and narrow screens.
