# TotalCampus development

This file applies to this repository only. The runnable project is a synthetic demo with two schools, and `pnpm school` can add more. See README.md for startup and docs/first-workflows.md for what is still planned. Keep the demo on loopback and use fictional data.

## Change a workflow

1. Identify the actor, school, allowed transition, failure behaviour and effect on fees and access. Treat upstream apps as references. Record the relevant revision and any policy differences in docs.
2. Define input in packages/contracts and keep authoritative checks in packages/domain. Controllers in apps/api authenticate, validate the session and return HTTP responses. apps/web calls the API. apps/worker processes committed events.
3. Add a numbered SQL migration under packages/database/migrations. Applied checksums are immutable. Only add, and keep the last five releases working. See docs/releases.md. Scope keys and foreign keys by school, enable and force row security, specify minimal grants and test through restricted roles. Keep the same transaction for context and queries. No school identity from a mutation body.
4. Exercise the feature in both fictional schools. Check invalid input, stale edits, retries and reused local identifiers. For UI work check narrow screens, keyboard access and error feedback.
5. Run `pnpm format` for TS and JS changes. With Node 24, pnpm 11.25, Python 3.12 and Chromium installed, `pnpm verify` builds and tests the project. Stop active demo app processes first. Use `pnpm db:stop` and `pnpm auth:stop` after a manual demo. After a change to sign-in, sessions or roles, also run `pnpm test:keycloak`, which needs Docker. A new role goes in packages/contracts and infra/keycloak/roles.mjs.

Keep .local, credentials, upstream checkouts, generated data and dependencies out of Git. Report what was tested and any assumptions. Describe future design separately from working code. Local development workflows are under .agents/skills.

## Component and module boundaries

- Keep Next.js page files small. Compose screens from apps/web/src/features, put navigation and session state in layouts, and keep feature-specific state in hooks next to its views.
- Put reusable controls and their base styles in packages/ui. Keep school language, data fetching and permissions in features. Use packages/api-client for browser requests.
- Store file contents only through packages/domain/src/objects.ts, never in PostgreSQL. Only packages/storage may import a storage SDK. See docs/object-storage.md.
- Add provider HTTP code to packages/integrations. Keep account selection, permissions, consent and transaction rules in packages/domain. Expose HTTP endpoints through the relevant Nest controller.
- Update the route map, browser journeys and tests/architecture.test.mjs when adding a route or changing package dependencies. See docs/code-structure.md.
