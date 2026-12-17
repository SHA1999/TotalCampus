---
name: frappe-analysis
description: Trace a requested Frappe feature into independent TotalCampus requirements.
---

# Trace a requested Frappe feature into independent TotalCampus requirements

1. Find the reference DocType in docs/reference-inventory.md. For additional types run `pnpm analyze /absolute/path/to/checkouts` and filter .local/analysis/inventory.json by entity name. Record the repository, commit and definition path.
2. Check controller hooks, permission queries, client validations, scheduled jobs and tests. Resolve dynamic links manually. Mark evidence as observed, inferred or unspecified.
3. Write an original workflow in docs with actor, state transitions, validations, exceptions, roles and side effects. Distinguish a custom workflow from an integration. Preserve source links and consider upstream licence terms before reuse.
