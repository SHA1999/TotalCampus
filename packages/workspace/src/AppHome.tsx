'use client'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { App } from '@campus/contracts'
import { useWorkspace } from './layouts/workspace'
import { allowed, sectionsOf } from './layouts/navigation'
import { NoticeBoard } from './features/notices/NoticeBoard'

export function AppHome({
  app,
  title,
  samples = [],
  links: showLinks = true,
  children,
}: {
  app: App
  title: string
  samples?: [string, string][]
  // A home page with its own way into each page leaves the list of links out.
  links?: boolean
  children?: ReactNode
}) {
  const { data, open } = useWorkspace()
  const links = showLinks
    ? sectionsOf(app, data.permissions).filter((page) => allowed(page, data.permissions))
    : []
  return (
    <>
      <header className="heading">
        <div>
          <h1>{app}</h1>
          <p>
            {title} · {data.name}
          </p>
        </div>
      </header>
      <NoticeBoard />
      {links.length > 0 && (
        <section className="app-grid">
          {links.map((page) => (
            <button className="panel app-line app-link" key={page} onClick={() => open(page)}>
              Open {page}
              <ArrowRight size={16} />
            </button>
          ))}
        </section>
      )}
      {children}
      {!!samples.length && (
        <section className="panel app-preview">
          <h2>Sample data</h2>
          {samples.map(([title, value]) => (
            <div key={title}>
              {title}
              <span>{value}</span>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
