---
name: automated-testing
description: Choose and run the TotalCampus regression tests for a feature.
---

# Choose and run the TotalCampus regression tests for a feature

1. Check the Node and pnpm versions in package.json. Run pnpm install --frozen-lockfile when needed. Use an ordinary user for the PostgreSQL binaries. Verify ports 3190, 4010 and 55435 are available before browser tests.
2. Run pnpm verify. The integration suite uses temporary PostgreSQL, the inventory tests use Python fixtures, and the Playwright journey uses compiled servers. Rebuild after source changes before running an individual suite.
3. On failure inspect .local/browser-failure.png and the first failed assertion. Reproduce the issue, fix the cause, add a regression assertion and rerun. Report actual results and any untested platforms.
4. When you add or change a workflow, add or update its entry in docs/use-cases.md and its test in tests/e2e with the same ID. `pnpm test` fails if the two lists differ. Run `pnpm test:use-cases` after `pnpm build`, and read `.local/e2e-failures/` when a use case fails.
