# Keycloak sign-in

Keycloak signs people in for the shell, CRM, ERP, LMS, HRMS, Portal, the owner portal and the API. One sign-in opens every app. Keycloak owns passwords, two-step codes, lockout and the single sign-on session. CampusWeave still owns school memberships, what each role may do, and the audit log. Use fictional data only in the demo.

## Start it

You need Docker Desktop (or Docker Engine with Compose) besides the [usual tools](../README.md#start).

```
pnpm install
pnpm dev
```

`pnpm dev` starts the school database, builds the server packages, starts Keycloak with its own PostgreSQL in Docker, applies the realm, gives every member of the two demo schools a Keycloak account, and starts the apps. The first start downloads the Keycloak image. Open http://127.0.0.1:3000 and sign in with `staff-maple@maple` or another username from `.local/demo/keycloak-accounts.json`, which also holds the generated passwords. Use `127.0.0.1`, not `localhost`.

| Command           | What it does                                                           |
| ----------------- | ---------------------------------------------------------------------- |
| `pnpm auth:start` | Start the containers, apply the realm and link members. Safe to repeat |
| `pnpm auth:stop`  | Stop the containers and keep their data                                |
| `pnpm auth:apply` | Bring the realm in line with `infra/keycloak/realm.mjs`                |
| `pnpm auth:sync`  | Create or update a Keycloak account for every school member            |
| `pnpm auth:reset` | Delete the development containers **and their accounts**               |
| `pnpm dev:local`  | Run the demo with the built-in sign-in, without Docker                 |

The admin console is at http://127.0.0.1:8180/admin. Its generated administrator is in `.local/keycloak/keycloak.env`.

A username is `login@school`, so both schools can have an `asha`. New people are added in **Team access**, as before. Staff must choose their own password at the first sign-in. Students and parents keep the one they are given, and can also use a mobile number, an email or a one-time code. See [sign-in for students and parents](family-sign-in.md).

## How it works

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Shell or app server
  participant A as API
  participant K as Keycloak
  B->>N: Open /erp/students
  N->>A: GET /auth/session with the cookie
  A-->>N: 401
  N-->>B: Redirect to /api/auth/oidc/login
  B->>K: Authorization code flow with PKCE
  K-->>B: Redirect with a one-time code
  B->>A: /api/auth/oidc/callback
  A->>K: Exchange the code with the client secret
  A-->>B: HttpOnly session cookie
  B->>N: Open /erp/students
  N->>A: GET /auth/session
  A-->>N: School, roles and allowed apps
  N-->>B: The page, or 403
```

### Decisions

| Decision                                                         | Reason                                                                                                                                                                                                                            |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The API is the only OpenID Connect client (backend for frontend) | Access, refresh and ID tokens never reach a browser, so a script injected into a page cannot steal them. The browser holds one HttpOnly, SameSite=Lax cookie per app address, with Secure and the `__Host-` prefix on https       |
| One realm for every school                                       | People share one sign-in page and one set of rules. The school comes from the linked membership in the database, never from a token or the username                                                                               |
| One confidential client per app address                          | Each address has its own secret, exact redirect address and logout message. A code issued for one app is useless at another                                                                                                       |
| Roles are client roles of `campus-api`                           | These are the 21 roles in [app access](app-access.md). `tests/architecture.test.mjs` keeps both lists the same                                                                                                                    |
| Two locks                                                        | A request needs an active membership in the database **and** all of its roles in the Keycloak token. Removing either closes access. A role added only in Keycloak grants nothing. Row security in PostgreSQL stays the last check |
| Team access stays the place to manage people                     | Saving a member writes the database first, then Keycloak. If Keycloak does not answer, the person stays locked out until the save is repeated                                                                                     |
| The built-in sign-in stays for offline work                      | `TC_AUTH=local` keeps the demo selector and the existing tests free of Docker. In Keycloak mode its routes are closed, and production refuses to start with it                                                                    |

### Where access is checked

1. **App servers.** `apps/*/src/proxy.ts` runs `packages/workspace/src/guard.ts` before any page is served, on the shell and on each app's own port. Without a session it redirects to sign-in. A page outside the person's roles is answered with status 403. If the API cannot answer, the page is closed with 503.
2. **API gate.** `apps/api/src/gate.ts` runs before every controller and refuses a request that has neither a valid session cookie nor an accepted access token. Only health, public admission forms, signed provider webhooks, signed media links and the sign-in routes are open.
3. **Domain.** Every transaction loads the membership again, applies the role rules and sets the school for row security.

The browser also hides what a role cannot open. That is a convenience, not a check.

### Sessions and tokens

| Item            | Value                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Access token    | 5 minutes. The API renews it 30 seconds early, once, also when many requests arrive together                                       |
| Refresh token   | Used once and replaced each time. Sealed with AES-256-GCM (`oidc.key`) in `campus.oidc_sessions`, and erased when the session ends |
| Idle limit      | 120 minutes, `TC_SESSION_IDLE_MINUTES` from 5 to 720. Run `pnpm auth:apply` after a change                                         |
| Longest session | 12 hours                                                                                                                           |
| Phone app       | 30 days without use and 180 days at most, with an offline token that stays on the server. See the [phone app](mobile-app.md)       |
| Lockout         | Five wrong attempts lock the account for 15 minutes. An administrator can unlock it in **Audit log → Accounts**                    |
| Passwords       | At least 12 characters, not the username, not one of the last three                                                                |

A change in Keycloak itself, such as a disabled account or a removed role, takes effect at the next renewal, so within about five minutes. Ending a session in Keycloak, or a change in Team access, takes effect at once.

**Sign out** ends the Keycloak session and every app that shares it. Keycloak also tells the API through a signed back-channel message when a session ends for another reason. An open tab then shows **Your session has ended** and keeps its text until the person signs in again.

If Keycloak is down, people who are signed in continue until their access token runs out, then see a message to try again. Their session continues when Keycloak is back.

### Requests from scripts

A request with a cookie that changes something must carry `X-Campus-Request: 1`, and its Origin must be one of the configured addresses. `packages/api-client` adds the header.

In development, scripts can send `Authorization: Bearer` with an access token of the public `campus-cli` client, obtained with the authorization code flow and PKCE. The API checks signature, issuer, audience, expiry, type and client. Tokens of any other client, ID tokens and refresh tokens are refused. Production has no such client and accepts no bearer tokens.

## Files

| Path                                                        | Responsibility                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `infra/keycloak/compose.yml`                                | Keycloak and its PostgreSQL, with one overlay for development and one for production |
| `infra/keycloak/Dockerfile`, `themes/campus`                | Optimised image with the CampusWeave sign-in page                                    |
| `infra/keycloak/realm.mjs`, `roles.mjs`                     | Realm, clients, scopes and roles as code                                             |
| `apps/api/src/family.controller.ts`, `family.ts`            | The identity provider `family`, for students and parents                             |
| `infra/keycloak/apply.mjs`, `tools/keycloak.mjs`            | Apply the realm, link members, write `oidc.json`                                     |
| `packages/integrations/src/keycloak.ts`, `keycloakAdmin.ts` | OpenID Connect and admin API calls                                                   |
| `packages/domain/src/identity.ts`                           | Linking, the two-lock rule, sealed tokens and renewal                                |
| `packages/database/migrations/040_keycloak.sql`             | `campus.identities` and `campus.oidc_sessions` with forced row security              |
| `apps/api/src/gate.ts`, `oidc.controller.ts`, `accounts.ts` | Request gate, sign-in and logout routes, member provisioning                         |
| `packages/workspace/src/guard.ts`, `SignedOut.tsx`          | Page guard and signed-out page for every app                                         |

Realm changes belong in `realm.mjs`. Running `auth:apply` puts back whatever it describes, so edits to those settings in the console do not last. It never changes people.

### Settings

| Variable                     | Default                | Use                                                        |
| ---------------------------- | ---------------------- | ---------------------------------------------------------- |
| `TC_AUTH`                    | `keycloak`             | `local` selects the built-in demo sign-in                  |
| `TC_ENV`                     |                        | `production` turns on the checks below                     |
| `TC_HOME`                    | `.local/demo`          | School database, keys, `oidc.json` with the client secrets |
| `TC_KEYCLOAK_HOME`           | `.local/keycloak`      | Development environment file                               |
| `TC_KEYCLOAK_PORT`           | `8180`                 | Loopback port of Keycloak                                  |
| `TC_KEYCLOAK_PROJECT`        | `totalcampus-keycloak` | Docker Compose project name                                |
| `TC_ORIGINS`                 | loopback ports         | `web=https://…,erp=https://…`. Only `web` is required      |
| `TC_BACKCHANNEL_URL`         | see below              | Where Keycloak reaches `/auth/oidc/backchannel`            |
| `TC_KEYCLOAK_ADMIN_URL`      |                        | Production: private address of the admin API               |
| `TC_API_HOST`                | `127.0.0.1`            | Address the API listens on                                 |
| `TC_WEB_PORT`, `TC_API_PORT` | `3000`, `4010`         | Use the same values to build and to run                    |
| `TC_REQUIRE_ADMIN_TWO_STEP`  |                        | `1` asks administrators to set up two-step sign-in         |

On Docker Desktop, Keycloak reaches the API through `host.docker.internal`. On Linux that name is the Docker bridge, so also set `TC_API_HOST` to an address the containers can reach, and keep that port closed to other computers. Without it, sign-out from the app still works, and other changes are noticed at the next renewal.

## Production

Development and production use the same image and realm code. The overlays and the checks differ.

|                                    | Development                     | Production                                                            |
| ---------------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| Transport                          | http on loopback                | https everywhere, TLS at a reverse proxy                              |
| Secrets                            | Generated in `.local`           | From your secret store, in an environment file outside the repository |
| Developer client `campus-cli`      | Yes                             | Removed                                                               |
| Passwords                          | Generated for every demo member | Only the first administrator of each school, to be changed at once    |
| Built-in sign-in and demo selector | `pnpm dev:local`                | The API refuses to start                                              |

With `TC_ENV=production` the API does not start unless `TC_AUTH` is `keycloak`, `TC_STAFF_ONLY=1`, every address uses https and developer tokens are off.

1. Copy `infra/keycloak/production.env.example` outside the repository, fill it in and restrict who can read it.
2. Start Keycloak:

   ```
   docker compose --env-file /etc/totalcampus/keycloak.env -f infra/keycloak/compose.yml -f infra/keycloak/compose.production.yml up -d --build --wait
   ```

3. Point the reverse proxy for `KC_HOSTNAME` at `127.0.0.1:8180`. Publish only `/realms/totalcampus/` and `/resources/`. Keep `/admin`, `/realms/master`, `/metrics` and `/health` private. Replace the `X-Forwarded-For`, `-Proto`, `-Host` and `-Port` headers with your own values. Serve `KC_HOSTNAME_ADMIN` only inside a VPN or an SSH tunnel.
4. Point the reverse proxy for each address in `TC_ORIGINS` at its Next.js port, and replace `X-Forwarded-Host` there too. Never publish the API port or PostgreSQL.
5. Set `TC_ENV=production`, `TC_STAFF_ONLY=1`, `TC_ORIGINS`, `KC_HOSTNAME`, `TC_KEYCLOAK_ADMIN_URL` and the two `KC_BOOTSTRAP_ADMIN_*` values. Then run `pnpm auth:apply` and `pnpm auth:sync`. Hand over the first administrator passwords from `keycloak-accounts.json` in `TC_HOME` in person and delete that file.
6. In the admin console create a named administrator with two-step sign-in, then delete the bootstrap administrator. To run `auth:apply` later, create a temporary one with `kc.sh bootstrap-admin user`.
7. Start the API, worker and app servers with the same settings.

**Back up** the Keycloak database, the school database and `TC_HOME` together. Losing `oidc.key` only signs everyone out. **Upgrade** by changing the tag and digest in the Dockerfile, backing up, and running `pnpm test:keycloak` before the rollout. **Rotate a client secret** by regenerating it in the console and running `auth:apply`, which writes the new value to `oidc.json`, then restart the API.

One Keycloak instance is enough for a school. For high availability, run two or more against a managed PostgreSQL. That setup is not included here.

## Moving from the built-in sign-in

`auth:sync` links every existing membership and keeps its roles and active state. Old password hashes cannot move, because the built-in sign-in uses scrypt, which Keycloak does not read. In development everyone gets a generated password. In production an administrator sets a first password for each person in Team access. Open sessions of the old kind end.

## Admission onboarding

The [onboarding workflow](admission-onboarding.md) creates student and parent memberships without a password. The one-time link in their message creates the Keycloak account, sets its roles and a ready-made password, and shows it once. If Keycloak does not accept it, the link can be used again. See [sign-in for students and parents](family-sign-in.md).

Workflows act as each school's `automation` member, which is an administrator. It never gets a Keycloak account: `auth:sync` skips it, Team access refuses it and migration 041 forbids the link in the database.

## Not covered

- Staff who forget a password ask an administrator. Students and parents recover theirs with a code.
- Recovery codes for two-step sign-in. An administrator turns two-step sign-in off for someone who lost their phone.
- Google Workspace or Microsoft Entra sign-in. Keycloak supports both as identity providers, but none is configured.
- `tools/database.mjs` manages a local PostgreSQL only. A school server at any provider comes with everything, see [school servers](fleet.md).

## Tests

Build first. Stop the demo, or choose other ports with `TC_WEB_PORT` and `TC_API_PORT` for both commands.

```
pnpm build
pnpm test:keycloak
```

The suite starts its own Keycloak, PostgreSQL, API and app servers, uses real accounts and tokens, and removes everything afterwards. Set `TC_KEYCLOAK_PART` to `api` or `browser` to run one half, and `TC_SCREENSHOTS` to a folder to keep pictures.

- [API checks](../tests/keycloak/api-checks.mjs): the phone app's sign-in, every route without a session, cross-site requests, forged and foreign tokens, roles, school separation, renewal under load, expiry, single sign-on and sign-out, back-channel logout, changes made in Keycloak, deactivation, lockout, unknown accounts, ready-made passwords, family sign-in by number, email and code, what the database stores, an outage with restart, and applying the realm twice.
- [Browser checks](../tests/keycloak/browser-checks.mjs): sign-in on every app address, denied pages, an ended session in an open tab, password change, two-step sign-in, an administrator reset, the family pages, a phone-sized screen and keyboard use.
