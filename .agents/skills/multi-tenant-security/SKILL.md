---
name: multi-tenant-security
description: Review school separation across TotalCampus records, background jobs and UI.
---

# Review school separation across TotalCampus records, background jobs and UI

1. Trace the identity from the session through asStaff and scoped into the SQL policy. Check that client data cannot change the actor or school. The open demo selector is never a production identity provider.
2. Test matching identifiers in two schools, stale membership, missing scope, reused database connections and denied writes. Check reports, cache keys, file access and background operations wherever present.
3. Verify that activity payloads, errors and logs contain no unrelated records. Add negative tests to tests/journey.test.mjs and report any untested boundaries.
