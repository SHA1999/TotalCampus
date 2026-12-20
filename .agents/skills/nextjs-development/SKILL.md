---
name: nextjs-development
description: Implement a Next.js school workflow with correctly scoped data and forms.
---

# Implement a Next.js school workflow with correctly scoped data and forms

1. Check the installed guides under apps/web/node_modules/next/dist/docs for the APIs being changed. Keep secrets server-side and call the /api proxy using the existing request helper.
2. Use typed contracts for state. Reset filters, popups and selections on school switch. Ignore stale asynchronous results. Keep dates in Asia/Kolkata and format monetary values from paise.
3. Add a browser test that opens the feature from the sidebar, exercises success and validation feedback, changes school and checks the second school's state.
4. Use the App Router page boundary for each screen and WorkspaceShell.open for sidebar navigation. The shell handles pending destinations, loads menu pages ahead of the click and app/loading.tsx covers route suspension. Judge speed on a production build, because development builds each page on its first visit. Keep common controls and the initial screen content together. For alternate views, editors, previews and other substantial conditional components, declare next/dynamic imports at module scope in a client component. Render only when needed. Use LoadingPanel for inline content or LoadingOverlay for popups from @/layouts/Loading. Keep shared helpers outside lazy modules so static imports do not pull them back in. Check a delayed navigation and a second destination in tests/browser.mjs.
