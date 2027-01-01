# CampusWeave

**[ERP guide and feature registry](docs/erp.md)** · In **ERP → Students**, administrators can open a student's name to manage permanent records and guardian relationships, create class sections, assign students and track available seats. The ERP home summarizes placements and simulated admission fees for the selected school. **Fee billing** and **Accounting** add fee plans, part payments, receipts and a double-entry ledger. See the [finance guide](docs/finance.md). Instalments, late fees, multi-bill receipts and parent payment through a sandbox gateway are in the [online fees guide](docs/online-fees.md). **Timetable** and **Attendance** cover weekly lessons, class teachers, daily registers and student leave. See the [school day guide](docs/school-day.md). **Exams** covers papers, marks entry, grades and printable report cards. See the [exam guide](docs/exams.md). **Purchasing**, **Stock** and **Assets** cover supplier orders, bills and payments, stock counts and depreciation. **Uniforms and books** sells them through a student's fees. See the [supplies guide](docs/supplies.md). **Transport**, **Hostel** and **Notices** cover bus routes, rooms, their fees and announcements. See the [services guide](docs/services.md). Parents and students use the **Portal**. See the [portal guide](docs/portal.md). The **LMS** shows each teacher and student the lecture that is on, with lessons, assignments, quizzes and progress for every class in the timetable. See the [learning guide](docs/learning.md). **HRMS** covers staff records, leave, attendance and payroll. See the [staff guide](docs/staff.md). The **owner portal** is for the company that runs CampusWeave: every school’s size, plan, invoices and state. See the [owner portal guide](docs/platform.md). Its **Deployments** page updates the servers that schools run on. See [school servers and updates](docs/fleet.md) and [releases and database changes](docs/releases.md).

**[App launcher and role guide](docs/app-access.md)** · **CRM release** · [Workflow guide, access roles, connector configuration and known limits](docs/crm.md) · [Automated admission and KYC onboarding](docs/admission-onboarding.md) · [SMS, WhatsApp and email rules](docs/messaging.md)

The CRM adds a shared inbox, calls, private recordings and attachments, contact and organisation records, deals, tasks, team access, templates, source rules, first-response reporting and CSV export. Default mode is entirely simulated.

A runnable school admissions prototype for India. Two fictional schools share one PostgreSQL database. A single enquiry can become an enrolled student with a fee and class course. The product code is independent TypeScript. Frappe apps are used for feature discovery only.

**Sample data only.** People sign in through [Keycloak](docs/keycloak.md), which runs in Docker, and one sign-in opens every app. `pnpm dev:local` runs the older demo without Docker, where a school selector issues either demo identity without a password. Keep the demo on your own machine. Do not enter personal information or use it for real payments.

## Start

Use Node.js 24 and pnpm 11.25.0 as an ordinary, non-root user. Install pnpm with `npm install --global pnpm@11.25.0` if needed. The first installation downloads dependencies, including local PostgreSQL binaries. Linux x64 was tested. Start Docker Desktop, or Docker Engine with Compose, for Keycloak and MinIO, which holds uploaded files. This demo needs no separate database service, Frappe install, cloud account or API keys.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Sign in as `staff-maple@maple` or `staff-cedar@cedar`. The generated passwords are in `.local/demo/keycloak-accounts.json`. Without Docker, run `pnpm dev:local` instead.

One `pnpm dev` starts Keycloak (8180), the shell (3000), CRM (3001), ERP (3002), LMS (3003), HRMS (3004), Portal (3005), the owner portal (3006), API (4010) and worker. Each web server binds to loopback. Use the shell to switch apps under one origin. Each product port also opens directly.

Open [127.0.0.1:3000](http://127.0.0.1:3000) when the web app and API are ready. Next.js reloads web changes. The first visit to each page is slow in this mode, because Next.js builds the page then. For TypeScript server or shared package edits run `pnpm watch:server` in a second terminal, or restart `pnpm dev` to rebuild. For a build without watchers run `pnpm build` then `pnpm start`. Both use Keycloak unless `TC_AUTH=local` is set.

Stop the app with Ctrl+C and run `pnpm db:stop` and `pnpm auth:stop` to stop PostgreSQL and Keycloak. Uploaded files are in `.local/demo/files`. The demo database persists in `.local/demo`. Setup applies migrations and seeds an empty database once. For a second, fresh demo, set `TC_HOME` to a new absolute directory outside source control and `TC_DB_PORT` to a free port before first startup. Use the same environment when stopping it.

## Try the full flow

1. In Maple Grove School, open **CRM → Admissions** and use **New enquiry**. Enter two fictional names, a class, a ten-digit sample mobile number such as 9000000001 and a follow-up date. Siblings may share a number.
2. Open **Follow-ups**. Select the student, set **Contacted** and save. On **Admissions**, switch to the board or search for the student. Reopen the record, set **Admitted** and confirm.
3. Check **Students** for the admission number for the class course. The enquiry is locked. The admission case billed the fee you chose.
4. On **Fee billing**, open the student's bill, record a payment and check its status. Open the student's details again to see recent activity once the worker has processed it.
5. Sign out and sign in as `staff-cedar@cedar`, or switch schools in `pnpm dev:local`. Search for the new student and verify the record is absent. Switch back to see it again.

To add a third school, see [schools and school codes](docs/schools.md).

## What runs

See [the code structure and shared UI guide](docs/code-structure.md) for routes, package boundaries and an example change.

| Path                                    | Purpose                                                                                                     |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| apps/web                                | Unified launcher and shell on port 3000                                                                     |
| apps/crm, apps/erp, apps/lms, apps/hrms | Separate Next.js projects with [standalone commands](docs/code-structure.md#running-individual-apps)        |
| packages/workspace                      | Shared session, layouts, navigation, record controls and styles                                             |
| apps/mobile                             | The [phone app](docs/mobile-app.md) for students and parents, in Expo, as a page at `/m` and an Android app |
| apps/api                                | NestJS with Fastify, Keycloak sign-in, sessions and HTTP routes on 4010                                     |
| apps/worker                             | Processes school events into local activity entries                                                         |
| packages/ui                             | Shared React controls and base styles, including an adapted shadcn/ui Button                                |
| packages/api-client                     | Same-origin browser requests and API error handling                                                         |
| infra/keycloak                          | Keycloak image, Compose files, realm, roles and sign-in page                                                |
| packages/integrations                   | Keycloak, Gmail, WhatsApp, Twilio, Exotel, recording downloads and signature checks                         |
| infra/storage                           | Example settings for file storage                                                                           |
| packages/storage                        | One object storage interface: Cloudflare R2, S3, OCI or a folder                                            |
| packages/contracts                      | Shared Zod input schemas and TypeScript response types                                                      |
| packages/domain                         | Admission, validation, enrolment, fee and activity rules                                                    |
| packages/database                       | Drizzle, pg, numbered SQL migrations, roles, RLS and synthetic seed                                         |
| tools                                   | Local PostgreSQL 17 startup on 55432 and a read-only Frappe inventory scanner                               |

The database owner performs setup. Runtime connections use separate API and worker roles. The API checks school membership in a transaction and sets transaction-local school and actor IDs. The browser holds an HttpOnly session cookie and no Keycloak token. In `pnpm dev:local` it holds a 12-hour demo token for the tab. The server filters the workspace by school and app permissions before sending records to the browser.

## Verify the project

The [use-case catalogue](docs/use-cases.md) lists every workflow with who uses it and a worked example. `pnpm test:use-cases` runs one Playwright test per use case after `pnpm build`.

Use Python 3.12+ for the inventory tests. For UI tests use an installed Chromium at `/usr/bin/chromium`, set `CHROMIUM_PATH`, or install a Playwright browser with `pnpm exec playwright install chromium`. Stop the demo app before testing. Leave 3001–3004, 4010, 3190 and 55435 available for the isolated browser run. Use the default API port when building and testing.

```sh
pnpm verify
```

`pnpm test:storage` tests file storage with Cloudflare's local version of R2, which it downloads. `pnpm test:keycloak` tests sign-in and access with real Keycloak accounts and needs Docker. Both run separately. The other suites use the built-in sign-in.

`pnpm verify` runs the build, PostgreSQL and HTTP integration tests, static inventory tests and the Chromium journey. The tests use temporary databases and leave the regular demo database alone. The integration tests add 500 synthetic pupils per school with repeated enquiry IDs to check isolation and balances. This is a correctness test. No concurrent-user capacity has been established. Browser screenshots go to `.local/`. The GitHub Actions workflow runs the same checks on pushes and pull requests once installed in a remote repository.

## Further development

- [Current workflows, design differences and release priorities](docs/first-workflows.md)
- [Profile photos: where they show, who can change and see them](docs/profile-photos.md)
- [Object storage: choice of store, settings, moving existing files and limits](docs/object-storage.md)
- [Backups: copies of a school's database in a store that you choose, and putting them back](docs/backups.md)
- [Keycloak sign-in: design, settings, production deployment and limits](docs/keycloak.md)
- API and database reference: run `pnpm reference` and open `.local/reference/index.html`. It shows every route in Swagger UI and every table with its columns, links and access rules. `openapi.json` beside it opens in Postman and other tools. It is made from the controllers, contracts and migrations, so a new route or table needs no extra work
- [Logs, numbers and alerts of a server](docs/monitoring.md)
- [Target architecture and production controls](docs/architecture.md)
- [Load tests: how to run them, limits and first numbers](docs/load-tests.md)
- [Frappe reference inventory with source links](docs/reference-inventory.md)
- [Repository conventions](AGENTS.md) and [project skills](.agents/skills)

To repeat discovery, place clean Git checkouts named `frappe`, `crm`, `education`, `lms`, `erpnext`, `payments` and `hrms` under a separate directory. The inventory links specify the reviewed revisions. From this project run `pnpm analyze /absolute/path/to/checkouts`. Results go to `.local/analysis/inventory.md` and `inventory.json`. Missing repos are skipped. The scanner reads JSON and parses Python syntax without importing the upstream apps. It cannot discover every permission hook, runtime dependency, side effect or financial rule.

## Release limits

Sign-in, roles and sessions have separate development and production settings, described in [Keycloak sign-in](docs/keycloak.md) with their limits. The built-in sign-in and the audit log are described in [security](docs/security.md). Hosting of the app and its database, finer resource checks, backups, privacy controls and production operations remain open. Fee billing records payments in a local ledger. There is no payment gateway, bank reconciliation, tax handling or ERPNext integration. The LMS links to outside video meetings, does not scan uploaded files and has no college programmes. Its sample Learning page still previews one lesson per class.

## Deployment operations

See the [Master Admin and deployment plan](docs/fleet-plan.md) and [local fleet lab](infra/fleet/README.md) for a separate, fictional deployment exercise.
