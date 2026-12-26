import type { ReactNode } from 'react'
import { ThemeSelector } from '@campus/ui'
import { Logo } from '@campus/workspace/layouts/Logo'
import './family.css'

// One card in the middle of the page, made for a phone first.
export function FamilyFrame({
  title,
  school,
  children,
}: {
  title: string
  school?: string
  children: ReactNode
}) {
  return (
    <div className="family">
      <header>
        <Logo />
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
