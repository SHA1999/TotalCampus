import type { ReactNode } from 'react'
import '@fontsource-variable/inter'
import { WorkspaceShell } from './layouts/WorkspaceShell'
import '@campus/ui/styles.css'
import './styles.css'
import type { App } from '@campus/contracts'
import './apps.css'
export const metadata = {
  title: 'TotalCampus · School workspace',
  description: 'Admissions, students, fees and learning in one school workspace.',
  // Served by the shell app, so every product can be installed as one app.
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'TotalCampus', statusBarStyle: 'default' },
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
      </body>
    </html>
  )
}
