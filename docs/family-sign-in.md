# Sign-in for students and parents

New students and new parents get a ready-made password. It works at once and nobody has to change it. Families sign in with a mobile number, an email or their username, by password or by a one-time code, whichever the school allows. Staff sign in as before. Use fictional data only.

## Try it

1. Admit a student, or choose **Invite parent** on a verified guardian in **ERP → Students**.
2. The family gets **Sign-in details** by the school's channels, for example through its Gmail. In the demo, copy the message from the student record.
3. Open the link, type the last four digits of the mobile number and choose **Show my sign-in details**.
4. Sign in with the mobile number, the email or the username.

## How the details reach a family

1. Admission makes the sign-ins. A new parent's message covers the new child too. A parent who already has a sign-in gets a message about the child only.
2. The worker sends the message **Sign-in details** on the first channel in **CRM settings → Messaging** that works. A refused or failed message moves on to the next channel for the same person. With no channel it waits for staff in **Tasks**.
3. The message carries a link, never a password. The link works once, for 14 days.
4. When the family opens it, the server makes the passwords, stores them in the sign-in system and shows them. They are not kept anywhere in readable form, so nobody at the school can look them up.

| Protection | Behaviour |
| --- | --- |
| Link | Holds a signed token. The database keeps only its hash |
| Last four digits | Asked for when the school has a mobile number. Five wrong tries close the link |
| New link | Ends the one before. The old password works until the new link is opened |
| Password | 12 characters in three groups, such as `hm4k-tz9p-w3ra`, about 59 bits, without look-alikes |
| Who | Only sign-ins with no role but Parent or Student. A member of staff who is also a parent uses the staff sign-in, so a code on a phone never replaces two-step sign-in |

## What the school chooses

**CRM settings → Messaging → Channels and SMS** has two switches under **How parents and students sign in**: a password, and a one-time code by SMS or email. At least one stays on. With passwords off, the details name only the username, and recovery is closed.

A mobile number or email signs someone in only when exactly one active sign-in at that school has it. With two, each uses the username. A student uses the Student ID. A student's code goes to a parent, because the school keeps no number for a child.

## Forgotten passwords

**Forgot password?** sends a code by SMS or email. The family then gets a new ready-made password, or chooses one of at least 12 characters. Sessions under the old password end. The answer never says whether the school knows a name.

## Follow the delivery

A student record shows the state for the student and each guardian. **ERP → Students → Sign-ins** lists the whole school, with **Not signed in** and **Needs attention**, and can send new details.

| State | Meaning |
| --- | --- |
| Not sent | No message has gone out |
| Sending, Sent, Delivered, Sent by hand | How far the message is. Email accounts report only **Sent** |
| Not delivered | No channel could carry it, with the reason |
| Link ended | Fourteen days passed without anyone opening it |
| Details opened | The family saw the username and password |
| Signed in | They have used it |

## With Keycloak

Keycloak knows usernames only, so families sign in on our own page. The API is an identity provider for Keycloak, named `family`:

1. The Keycloak form has **Sign in as a student or parent**. It opens `/family/<school>` with a sealed request.
2. The page checks the password against Keycloak, or the code against our database.
3. The browser returns to Keycloak with a code that works once, for a minute. Keycloak exchanges it at `/auth/family/token` for a signed ID token and opens its normal session.

The account must already be linked to `family`, which the API does before the browser returns. Roles, sessions, sign-out and lockout stay as described in the [Keycloak guide](keycloak.md). `pnpm auth:apply` sets the provider up and must run once when this is deployed. Keycloak must reach the API at the address in `TC_BACKCHANNEL_URL`. The signing key is `family.key` in `TC_HOME`.

With the built-in sign-in (`pnpm dev:local`), the normal form takes the same names.

## Routes

| Route | Purpose |
| --- | --- |
| GET /public/family/:school | The school's name and the ways it allows |
| GET /public/family/find/:code | The school behind a school code |
| POST /public/family/:school/details/check | `{token}` returns whose details the link holds, without using it |
| POST /public/family/:school/details | `{token, digits}` makes and shows the passwords, once |
| POST /public/family/:school/recover, /recover/finish | `{who}` sends a code; `{who, code, password?}` sets a new password |
| POST /public/family/:school/password, /code, /verify | Sign-in on our page, with Keycloak only |
| GET /auth/family/authorize, /staff, /keys, POST /auth/family/token | For Keycloak |
| GET /erp/sign-ins | `q`, `show`, `page`: the state of every family sign-in, 10 a page |
| POST /erp/sign-ins | `{login}` sends new details |

## Files

| Path | Responsibility |
| --- | --- |
| `packages/database/migrations/082_family_sign_in.sql` | Switches, finding a sign-in, where codes go, issuing links, delivery states |
| `packages/contracts/src/familySignIn.ts` | Inputs and states |
| `packages/domain/src/familySignIn.ts`, `familyTokens.ts` | Passwords, links, messages, and the ID token for Keycloak |
| `apps/api/src/family.controller.ts`, `family.ts`, `accounts.ts` | Routes, the exchange with Keycloak, accounts there |
| `apps/portal/src/features/family` | The family pages |
| `packages/workspace/src/features/students/SignInDetails.tsx`, `SignInsDialog.tsx` | The state on a record and for the school |

## Tests

[Family sign-in checks](../tests/family-sign-in-checks.mjs) and [messaging checks](../tests/messaging-checks.mjs) run in the integration suite in both schools. [Keycloak checks](../tests/keycloak/api-checks.mjs) cover the exchange with a real Keycloak, also in a browser. Use cases ONB-06, FAM-09, FAM-12 and SEC-04 to SEC-06 cover the screens.

## Not covered

- An email or SMS that arrives but is never read looks like **Sent** until the link is opened.
- Families who had a sign-in before this change keep their password. Send new details to give them a ready-made one.
- Someone who can read a family's email and knows the mobile number can open the link. Send new details if a family reports it.
