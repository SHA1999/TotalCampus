import type { ReactNode } from 'react'
import { ThemeSelector } from '@campus/ui'
import { SignInLogo } from '@campus/workspace/layouts/SignInLogo'
import './family.css'

// One card in the middle of the page, made for a phone first.
export function FamilyFrame({
  title,
  school,
  schoolId,
  children,
}: {
  title: string
  school?: string
  schoolId?: string
  children: ReactNode
}) {
  return (
    <div className="family">
      <header>
        <SignInLogo school={schoolId} />
        <ThemeSelector />
      </header>
      <main className="panel family-card">
        <div className="family-title">
          {school && <p>{school}</p>}
          <h1>{title}</h1>
        </div>
        {children}
      </main>
    </div>
  )
}
export const staffLink = (request: string) =>
  '/api/auth/family/staff?' + new URLSearchParams({ request })
