import type { ReactNode } from 'react'
import '@fontsource-variable/inter'
import { showFrame } from './layouts/handoff'
import { WorkspaceShell } from './layouts/WorkspaceShell'
import mark from './layouts/campus-weave.svg'
import '@campus/ui/styles.css'
import './styles.css'
import type { App } from '@campus/contracts'
import './apps.css'
export const metadata = {
  // Each page gives its own name, which screen readers say first and tabs and history show.
  title: { default: 'CampusWeave · School workspace', template: '%s · CampusWeave' },
  icons: { icon: { url: mark.src, type: 'image/svg+xml', sizes: 'any' } },
  description: 'Admissions, students, fees and learning in one school workspace.',
  // Served by the shell app, so every product can be installed as one app.
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'CampusWeave', statusBarStyle: 'default' },
}
export default function Layout({ children, app }: { children: ReactNode; app?: App }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try {
          if (localStorage.getItem('tc-theme') === 'dark') document.documentElement.dataset.theme = 'dark'
        } catch {}`,
          }}
        />
      </head>
      <body>
        <WorkspaceShell app={app}>{children}</WorkspaceShell>
        <script dangerouslySetInnerHTML={{ __html: showFrame }} />
      </body>
    </html>
  )
}
