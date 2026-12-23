---
name: ui-design-system
description: Extend the TotalCampus staff interface on desktop and mobile.
---

# Extend the TotalCampus staff interface on desktop and mobile

1. Reuse the CSS variables, typography, status labels, Dialog and form patterns in apps/web/src/app. Choose an action label that tells staff exactly what happens, especially for money or locked records. Give a long form a wider dialog with `size`, as described under Dialog sizes in docs/code-structure.md.
2. Verify focus, keyboard dismissal, accessible names and readable errors. Keep the primary amount, course or status visible when table columns collapse. Test with long names and empty results.
3. Run pnpm test:ui after building. Inspect the generated screenshots at desktop and mobile widths, and include a visible-content assertion for any new mobile action.
