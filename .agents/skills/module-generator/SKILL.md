---
name: module-generator
description: Scaffold a vertical school feature in the existing monorepo.
---

# Scaffold a vertical school feature in the existing monorepo

1. Identify the authorised actor, state change and smallest user action. Prefer a module within existing packages when the operation shares the same deployment and transaction.
2. Add contracts, numbered migration if needed, domain operation and controller. Connect a real web control. For deferred work write the event within the transaction and make the worker safe to retry.
3. Add two-school integration coverage and a browser journey. Document the implemented scope and policy gaps in docs/first-workflows.md, then run pnpm verify.
