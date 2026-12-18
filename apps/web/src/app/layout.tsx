import type { ReactNode } from 'react'
import '@fontsource-variable/inter'
import { WorkspaceShell } from '@/layouts/WorkspaceShell'
import '@campus/ui/styles.css'
import './styles.css'
import './crm.css'
export const metadata = {
  title: 'TotalCampus · School workspace',
  description: 'Admissions, students, fees and learning in one school workspace.',
}
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <WorkspaceShell>{children}</WorkspaceShell>
      </body>
    </html>
  )
}
