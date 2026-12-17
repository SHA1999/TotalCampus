# TotalCampus development

This file applies to this repository only. The runnable project is a synthetic two-school demo. See README.md for startup and docs/first-workflows.md for what is still planned. Keep the demo on loopback and use fictional data.

## Change a workflow

1. Identify the actor, school, allowed transition, failure behaviour and effect on fees and access. Treat upstream apps as references. Record the relevant revision and any policy differences in docs.
2. Define input in packages/contracts and keep authoritative checks in packages/domain. Controllers in apps/api authenticate, validate the session and return HTTP responses. apps/web calls the API. apps/worker processes committed events.
3. Add a numbered SQL migration under packages/database/migrations. Applied checksums are immutable. Scope keys and foreign keys by school, enable and force row security, specify minimal grants and test through restricted roles. Keep the same transaction for context and queries. No school identity from a mutation body.
4. Exercise the feature in both fictional schools. Check invalid input, stale edits, retries and reused local identifiers. For UI work check narrow screens, keyboard access and error feedback.
5. Run `pnpm format` for TS and JS changes. With Node 24, pnpm 11.25, Python 3.12 and Chromium installed, `pnpm verify` builds and tests the project. Stop active demo app processes first. Use `pnpm db:stop` after a manual demo.

Keep .local, credentials, upstream checkouts, generated data and dependencies out of Git. Report what was tested and any assumptions. Describe future design separately from working code. Local development workflows are under .agents/skills.
