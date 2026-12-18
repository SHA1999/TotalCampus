'use client'
import { ArrowUpRight } from 'lucide-react'

import { allowed, sections } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

import { catalog } from '@campus/workspace/catalog'
export function Launcher() {
  const { data, open } = useWorkspace()
  const { apps } = data.permissions
  return (
    <>
      <header className="heading">
        <div>
          <h1>My apps</h1>
          <p>
            Welcome, {data.operator}. Choose a workspace at {data.name}.
          </p>
        </div>
      </header>
      <div className="app-grid">
        {apps.map((app) => {
          const item = catalog[app]
          const { icon: Icon, name, tone, description } = item
          const count = sections[app].filter((page) => allowed(page, data.permissions)).length
          return (
            <button
              key={app}
              className="panel app-card"
              aria-label={'Open ' + app}
              onClick={() => open(app)}
            >
              <span className="app-line">
                <span className={'metric-icon ' + tone}>
                  <Icon size={22} />
                </span>
                <b>{app}</b>
                <ArrowUpRight size={18} />
              </span>
              <strong>{name}</strong>
              <span>
                {!count && 'limitedDescription' in item ? item.limitedDescription : description}
              </span>
              <small>
                {count
                  ? count + (count === 1 ? ' section' : ' sections')
                  : 'limitedLabel' in item
                    ? item.limitedLabel
                    : 'Sample workspace'}
              </small>
            </button>
          )
        })}
      </div>
      {!apps.length && <p className="banner">Ask your school administrator for app access.</p>}
    </>
  )
}
