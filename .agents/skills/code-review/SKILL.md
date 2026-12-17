---
name: code-review
description: Review a TotalCampus change for data leaks, financial correctness and workflow regressions.
---

# Review a TotalCampus change for data leaks, financial correctness and workflow regressions

1. Read the relevant changes with their migrations, API contracts and tests. Trace one valid operation and one rejected operation from UI to persisted data.
2. Check role and school separation, replay and concurrency, error leakage, data migrations, currency precision, session changes and keyboard access. Compare actual behaviour with the feature documentation.
3. Prioritise concrete defects with file and line references, reproduction steps and their impact. Distinguish proposed production work from defects in the stated demo scope. Record verification and remaining risk.
