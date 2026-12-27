# Working monorepo

This guide describes the runnable demo. [Architecture](architecture.md) covers the wider product plan. The shell composes six Next.js applications, one NestJS API and a worker over a shared PostgreSQL schema. It adds no Frappe runtime or new production connectors.

## Where a change belongs

| Change                                                    | Start here                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a URL or rename a navigation item                     | The owning app’s `src/app/**/page.tsx`, `packages/workspace/zones.mjs` for new prefixes and `packages/workspace/src/layouts/{navigation.ts,Sidebar.tsx}`                                                                                                   |
| Change session loading or school switching                | `packages/workspace/src/layouts/WorkspaceShell.tsx` and `layouts/workspace.ts`                                                                                                                                                                             |
| Change record lists, filters or pagination state          | `packages/workspace/src/features/records`                                                                                                                                                                                                                  |
| Change enquiry fields, stage labels or the lesson preview | `packages/workspace/src/features/admissions` or `apps/lms/src/features/learning`                                                                                                                                                                           |
| Change a CRM screen                                       | `apps/crm/src/features/crm`, with forms in `editor` and conversations in `inbox`                                                                                                                                                                           |
| Change replies to enquiries or fee quotations | `apps/crm/src/features/crm/replies`, `packages/contracts/src/enquiries.ts` (topics and the words that find them), `packages/domain/src/enquiryReplies` (amounts, email, PDF and the family's link), `apps/portal/src/features/apply/StartPage.tsx` and migrations 088 and 089. See the [guide](crm.md#answering-an-enquiry) |
| Change fee billing or accounting                          | `apps/erp/src/features` and `packages/domain/src/{ledger,accounting,billing}.ts`                                                                                                                                                                           |
| Change purchasing, stock or assets                        | `apps/erp/src/features/{purchasing,stock,assets}` and `packages/domain/src/{purchasing,stock,assets}.ts`                                                                                                                                                   |
| Change classes, lessons or classwork                      | `apps/lms/src/features`, `packages/domain/src/teaching.ts`, `classwork.ts`, `learner.ts`, `lectures.ts` and migration 017                                                                                                                                  |
| Change courses, their editor or the lesson player         | `apps/lms/src/features/courses` (`editor` and `player`), `packages/domain/src/openCourses.ts`, `teaching.ts` and migration 057. See the [guide](learning.md)                                                                                               |
| Change learning files, discussion or the question bank    | `apps/lms/src/features`, `packages/domain/src/files.ts`, `discussion.ts`, `questions.ts` and migration 018                                                                                                                                                 |
| Change selling uniforms and books                         | `apps/erp/src/features/shop`, `BillGoods.tsx` in `features/billing`, `packages/domain/src/shop.ts` and migration 056                                                                                                                                       |
| Change the family portal                                  | `apps/portal/src/features`, `packages/domain/src/portal.ts` and migration 016                                                                                                                                                                              |
| Change the phone app for students and parents             | `apps/mobile`. See the [guide](mobile-app.md). Quiz answers, files and lecture times are shared with LMS in `packages/workspace/src/features/{work,files}` and `lib/lectures.ts`                                                                           |
| Change schools, codes or the school directory             | `tools/school.mjs`, `packages/domain/src/schools.ts`, `apps/api/src/app.controller.ts` and migration 054. See the [guide](schools.md)                                                                                                                      |
| Write a log line, or change a dashboard, a number or an alert | `packages/monitoring`, `apps/api/src/watch.ts`, `infra/monitoring`, `tools/monitoring.mjs` and migration 095. See the [guide](monitoring.md) |
| Change the owner portal, plans, invoices or pausing a school | `apps/platform/src/features`, `packages/domain/src/platform.ts`, `apps/api/src/platform.controller.ts`, `tools/platform.mjs` and migration 093. See the [guide](platform.md) |
| Change payment providers or their settings | `apps/crm/src/features/payments`, `packages/domain/src/gateways.ts`, `packages/integrations/src/{razorpay,cashfree}.ts` and migration 092. See the [guide](online-fees.md#setting-up-a-provider) |
| Change transport, hostel or notices                       | `apps/erp/src/features/{services,notices}` and `packages/domain/src/{services,notices}.ts`                                                                                                                                                                 |
| Change how students and parents sign in | `apps/portal/src/features/family`, `apps/api/src/family.controller.ts`, `packages/domain/src/familySignIn.ts` and migration 082. See the [guide](family-sign-in.md) |
| Change the live bus                                       | `packages/domain/src/buses.ts`, `apps/mobile/src/{work,screens/bus}` and `apps/mobile/public/map`                                                                                                                                                          |
| Change alerts or family messages                          | `apps/erp/src/features/{notifications,messages}`, `apps/portal/src/features/{AlertsView,MessagesView}.tsx`, `packages/domain/src/{notifications,phoneAlerts}.ts`, `packages/integrations/src/push.ts`, `apps/mobile/src/alerts` and migrations 021 and 076 |
| Change the timetable or attendance                        | `apps/erp/src/features/{timetable,attendance}` and `packages/domain/src/{timetable,attendance}.ts`                                                                                                                                                         |
| Change exams or report cards                              | `apps/erp/src/features/exams` and `packages/domain/src/exams.ts`                                                                                                                                                                                           |
| Change staff, leave or payroll                            | `apps/hrms/src/features` and `packages/domain/src/{staff,payroll}.ts`                                                                                                                                                                                      |
| Change a control used across screens                      | `packages/ui/src` and `packages/ui/styles.css`                                                                                                                                                                                                             |
| Change the HTTP transport                                 | `packages/api-client/src/index.ts` and `apps/web/next.config.mjs`                                                                                                                                                                                          |
| Change request validation or response types               | `packages/contracts`                                                                                                                                                                                                                                       |
| Change an endpoint or authentication                      | `apps/api/src/*.controller.ts` and `session.ts`                                                                                                                                                                                                            |
| Change Keycloak sign-in, the realm or the page guard      | `apps/api/src/{gate,oidc.controller,accounts}.ts`, `packages/domain/src/identity.ts`, `packages/integrations/src/keycloak*.ts`, `packages/workspace/src/guard.ts`, `infra/keycloak` and migration 040                                                      |
| Change the built-in sign-in, sessions or the audit log    | `apps/api/src/auth.controller.ts`, `packages/domain/src/security.ts`, `apps/crm/src/features/security`, `packages/workspace/src/features/auth` and migration 019                                                                                           |
| Change a workflow or transaction                          | `packages/domain/src` and `packages/database`                                                                                                                                                                                                              |
| Change profile photos                                     | `packages/workspace/src/features/photos`, `packages/domain/src/photos.ts` and migration 043. See the [guide](profile-photos.md)                                                                                                                            |
| Change where files are stored                             | `packages/storage/src` for providers, `packages/domain/src/objects.ts` for keys, encryption and cleanup, `infra/storage` and migration 042                                                                                                                 |
| Change how an external service receives requests          | `packages/integrations/src`                                                                                                                                                                                                                                |

## Running individual apps

Run **pnpm dev** from the project root to start all six frontends, the API and the worker. The shell on 3000 proxies product pages and assets to the other five servers. The shell contains no product pages or imports. Each product owns its routes and has a unique asset prefix. Each product uses its own sidebar on both direct and proxied URLs. On the shell origin, the Apps button in the header returns to the launcher. The commands below are for running just one product with an existing API, when the full dev stack is stopped.

| Project     | Command                            | Loopback port |
| ----------- | ---------------------------------- | ------------- |
| apps/crm    | `pnpm --filter @campus/crm dev`    | 3001          |
| apps/erp    | `pnpm --filter @campus/erp dev`    | 3002          |
| apps/lms    | `pnpm --filter @campus/lms dev`    | 3003          |
| apps/hrms   | `pnpm --filter @campus/hrms dev`   | 3004          |
| apps/portal | `pnpm --filter @campus/portal dev` | 3005          |
| apps/platform | `pnpm --filter @campus/platform dev` | 3006 |

Root **pnpm build** creates all six production bundles. **pnpm start** serves the whole stack. Use the same TC_API_PORT at build time and runtime. Each standalone origin has its own cookie, and Keycloak signs the same person in to all of them. Each app has a `src/proxy.ts` that checks the sign-in before it serves a page, and a `/signed-out` page. Configure product ports, path ownership and asset prefixes in `packages/workspace/zones.mjs` and keep individual app scripts in sync.

## Navigation and state

Families open `/family` and `/apply/<school>` without a session. My apps opens at `/`. App homes are `/crm`, `/erp`, `/lms`, `/hrms` and `/portal`. The owner portal opens at `/platform` for the team that runs CampusWeave, with `/platform/{schools,plans,invoices,team,activity,settings}`. School administrators set up online payment at `/access/payments`. The phone app for families opens at `/m`. It is the web version of the Expo project `apps/mobile`, which `apps/web/phone.mjs` copies into the shell. School administrators manage roles at `/access` and read the audit log at `/access/audit`. They set the address printed on receipts at `/access/school` and add the school's branches at `/access/branches`. They connect an AI provider at `/access/ai`. Everyone manages their own password, two-step sign-in and sessions at `/access/security`. Leads opens at `/admissions`. Append `?lead=<uuid>` to open a full record from either the list or follow-ups. Follow-ups uses `/admissions/follow-ups`. CRM screens use `/crm/inbox`, `/crm/contacts`, `/crm/deals`, `/crm/tasks`, `/crm/calls`, `/crm/reports` and `/crm/settings`. The school pages use `/erp/students`, `/erp/billing`, `/erp/accounting`, `/erp/purchasing`, `/erp/stock`, `/erp/assets`, `/erp/attendance`, `/erp/timetable`, `/erp/exams`, `/erp/transport`, `/erp/hostel`, `/erp/notices`, `/erp/notifications` and `/erp/messages`. The learning platform uses `/lms/classes`, `/lms/classwork`, `/lms/courses` and `/lms/library`. Their query strings select a class, subject, lesson, work item, course, library item, tab or child. HR pages use `/hrms/staff`, `/hrms/attendance`, `/hrms/leave`, `/hrms/payroll` and `/hrms/me`.

Navigation within a product uses the Next.js router. Switching products performs a full page navigation at the shell origin. Each route selects a feature screen. Hooks own filters, mutations and form state. Changing sessions remounts the feature tree so drafts cannot move between schools. URLs identify screens. Selected contacts, open forms and filters remain temporary. The domain filters the workspace using [app permissions](app-access.md). Search within that response runs in memory. Sessions are revalidated through the API on reload and when a hidden tab is shown again.

### Loading speed

Opening another app shows its loading state at once, because the browser keeps the old page on screen until the other server answers. `layouts/usePreload.ts` gets pages ready before a click. In a production build it prefetches every page in the visible menu. In development Next.js ignores prefetch, so My apps requests each app home and the signed-out page once, one after the other.

`pnpm dev` uses Turbopack and builds a page the first time someone opens it. That first visit takes seconds, and later visits reuse the result, also after a restart. `pnpm build` still uses webpack. To judge the speed people will see, run `pnpm build` and `pnpm start`, not `pnpm dev`.

## Shared design

The [shadcn/ui Button](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/button.tsx) is adapted in source under the [upstream MIT licence](../packages/ui/LICENSE-shadcn.md). Its two variants use the existing CSS and class-variance-authority. Radix Slot implements optional `asChild` composition. For example, an anchor can receive the button styles and remain a single focusable link.

```tsx
import { Button } from '@campus/ui'

<Button type="submit">Save</Button>
<Button variant="secondary" asChild>
  <a href="/crm/reports">View reports</a>
</Button>
```

The web layout imports the shared stylesheet once before app styles. Avatar, Select, Dialog, Tabs and Pagination are existing controls extracted into this package. Dialog is built on Radix and has three sizes, described under Dialog sizes below. Tabs renders a group of pressed filter buttons. No Tailwind setup or shadcn CLI is required. Keep features such as enquiry stages and consent text in web. Test keyboard behaviour and narrow layouts when adapting more components.

### Dialog sizes

| `size`  | Width  | Use it for                                                                                                  |
| ------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| none    | 550px  | A short form, about eight fields on one subject                                                             |
| `wide`  | 820px  | Rows of lines, a record, or a form that would scroll at 550px. Add `thirds` to its `grid` for three columns |
| `large` | 1120px | Writing or reviewing something long, such as a quiz, beside its settings                                    |

Pass a large `ActionDialog` its settings in `side`. The content and the settings then scroll separately while the title and buttons stay in place. Below 900px the settings follow the content in one column, and on a phone a large dialog fills the screen. Without `size`, `side` also follows the content, so a dialog such as New classwork can grow when its type becomes a quiz and keep what was typed.

A large dialog that shows a record (`record-split`), a document (`document-viewer`) or a lesson keeps one height while it loads and while its steps change, so a document opened from a record covers it exactly. Give a dialog one scroll area. When a part inside scrolls, such as the document, keep the dialog itself from scrolling. Text fields take their look from `packages/ui/styles.css` wherever they stand, so a field never shows the browser's own box.

## Example change

To add a deal field, update the schema and response type in contracts, the form in `editor/PipelineFields.tsx`, the request mapping in `editor/toCommand.ts` and the display in `DealsView.tsx`. The CRM controller passes the command to the domain. The command entry point validates authority and school scope before `managePipeline.ts` runs. Update `leadLists.ts` for the read path and add a numbered migration for persisted data. Cover invalid input, stale edits and access from a second school.

For delivery changes, the worker delegates to the domain. Provider-specific HTTP code resides in integrations. Account lookup, opt-in, permissions and storage policy stay on the server. Use mock HTTP for tests.

Run `pnpm verify` with demo processes stopped, and [`pnpm test:keycloak`](keycloak.md#tests) after a change to sign-in or roles. If port 4010 is occupied, set `TC_ISOLATED_UI=1` for `pnpm test:ui` to start an ephemeral loopback API. Playwright forwards same-origin API requests directly to it in this mode, skipping the Next.js proxy. The browser suite starts the product builds on ports 3001–3004 and keeps them running for shell tests on port 3190. The API tests upgrade a populated migration 004 fixture, while browser tests start from an empty database. The architecture tests check workspace imports, and browser tests cover deep links, browser history, school changes, keyboard search and responsive layouts.
