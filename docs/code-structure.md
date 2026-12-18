# Working monorepo

This guide describes the runnable demo. [Architecture](architecture.md) covers the wider product plan. The refactor keeps one Next.js application, one NestJS API, a worker and the same PostgreSQL schema. It changes code ownership and URLs. It adds no Frappe runtime or new production connectors.

## Where a change belongs

| Change | Start here |
| --- | --- |
| Add a URL or rename a navigation item | `apps/web/src/app/**/page.tsx`, `layouts/navigation.ts` and `layouts/Sidebar.tsx` |
| Change session loading or school switching | `apps/web/src/layouts/WorkspaceShell.tsx` and `layouts/workspace.ts` |
| Change record lists, filters or pagination state | `apps/web/src/features/records` |
| Change enquiry fields, stage labels or the lesson preview | `apps/web/src/features/admissions` or `features/learning` |
| Change a CRM screen | `apps/web/src/features/crm`, with forms in `editor` and conversations in `inbox` |
| Change a control used across screens | `packages/ui/src` and `packages/ui/styles.css` |
| Change the HTTP transport | `packages/api-client/src/index.ts` and `apps/web/next.config.mjs` |
| Change request validation or response types | `packages/contracts` |
| Change an endpoint or authentication | `apps/api/src/*.controller.ts` and `session.ts` |
| Change a workflow or transaction | `packages/domain/src` and `packages/database` |
| Change how an external service receives requests | `packages/integrations/src` |

## Navigation and state

Admissions opens at `/`. Follow-ups uses `/admissions/follow-ups`. CRM screens use `/crm/inbox`, `/crm/contacts`, `/crm/deals`, `/crm/tasks`, `/crm/calls`, `/crm/reports` and `/crm/settings`. The school pages use `/erp/students`, `/erp/fees` and `/lms/learning`.

The root layout keeps the workspace mounted across navigation. Each route selects a feature screen. Hooks own filters, mutations and form state. Changing sessions remounts the feature tree so drafts cannot move between schools. URLs identify screens. Selected contacts, open forms and filters remain temporary. The demo still loads the full school workspace and filters it in memory. Staff sessions use an in-memory token and require sign-in after a full reload.

## Shared design

The [shadcn/ui Button](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/button.tsx) is adapted in source under the [upstream MIT licence](../packages/ui/LICENSE-shadcn.md). Its two variants use the existing CSS and class-variance-authority. Radix Slot implements optional `asChild` composition. For example, an anchor can receive the button styles and remain a single focusable link.

```tsx
import { Button } from '@campus/ui'

<Button type="submit">Save</Button>
<Button variant="secondary" asChild>
  <a href="/crm/reports">View reports</a>
</Button>
```

The web layout imports the shared stylesheet once before app styles. Avatar, Select, Dialog, Tabs and Pagination are existing controls extracted into this package. Dialog uses the browser's modal dialog API. Tabs renders a group of pressed filter buttons. No Tailwind setup or shadcn CLI is required. Keep features such as enquiry stages and consent text in web. Test keyboard behaviour and narrow layouts when adapting more components.

## Example change

To add a deal field, update the schema and response type in contracts, the form in `editor/PipelineFields.tsx`, the request mapping in `editor/toCommand.ts` and the display in `DealsView.tsx`. The CRM controller passes the command to the domain. The command entry point validates authority and school scope before `managePipeline.ts` runs. Update `dashboard.ts` for the read path and add a numbered migration for persisted data. Cover invalid input, stale edits and access from a second school.

For delivery changes, the worker delegates to the domain. Provider-specific HTTP code resides in integrations. Account lookup, opt-in, permissions and storage policy stay on the server. Use mock HTTP for tests.

Run `pnpm verify` with demo processes stopped. The architecture tests check workspace imports, and browser tests cover deep links, browser history, school changes, keyboard search and responsive layouts.
