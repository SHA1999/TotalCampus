import { useLayoutEffect, useRef } from 'react'
import { BookOpen, BriefcaseBusiness, Building2, Handshake, House, UsersRound } from 'lucide-react'
import type { Permissions } from '@campus/contracts'
import { allowed, appTabs, tabName, type AppTab } from './navigation'

const icons: Record<AppTab, typeof House> = {
  Apps: House,
  CRM: Handshake,
  ERP: Building2,
  HRMS: BriefcaseBusiness,
  LMS: BookOpen,
  Portal: UsersRound,
}
// The edge in front leaves first and the one behind catches up, so the line stretches as it moves.
const front = { duration: 240, easing: 'cubic-bezier(.2,.9,.25,1)' }
const back = { duration: 460, easing: 'cubic-bezier(.35,1.2,.45,1)' }
const memory = 'tc-app-line'

export function AppTabs({
  current,
  permissions,
  open,
}: {
  // Nothing is marked on the school settings pages, which belong to no app.
  current?: AppTab
  permissions: Permissions
  open: (page: AppTab) => void
}) {
  const bar = useRef<HTMLElement>(null)
  const line = useRef<HTMLSpanElement>(null)
  const previous = useRef<AppTab>(undefined)
  useLayoutEffect(() => {
    const slide = (from: AppTab, elapsed: number) => {
      const marker = line.current
      const to = marker?.parentElement
      const start = bar.current?.querySelector<HTMLElement>(`[data-app="${from}"]`)
      if (!marker || !to || !start || start === to || elapsed >= back.duration) return
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const inset = parseFloat(getComputedStyle(marker).left)
      const left = start.offsetLeft - to.offsetLeft
      const right = -left + to.offsetWidth - start.offsetWidth
      const forward = left < 0
      for (const move of [
        marker.animate({ left: [`${left + inset}px`, `${inset}px`] }, forward ? back : front),
        marker.animate({ right: [`${right + inset}px`, `${inset}px`] }, forward ? front : back),
      ])
        move.currentTime = elapsed
    }
    const from = previous.current
    previous.current = current
    if (from) {
      if (!current || from === current) return
      slide(from, 0)
      try {
        sessionStorage.setItem(memory, JSON.stringify({ from, to: current, at: Date.now() }))
      } catch {
        // The line still moves on this page when browser storage is disabled.
      }
      return
    }
    // Every app is a document of its own. This one goes on with the slide that the last one began.
    try {
      const last = JSON.parse(sessionStorage.getItem(memory) ?? 'null')
      sessionStorage.removeItem(memory)
      if (last?.to === current) slide(last.from, Date.now() - last.at)
    } catch {
      // Without browser storage the line starts in its place.
    }
  }, [current])
  return (
    <nav className="app-tabs" aria-label="Apps" ref={bar}>
      {appTabs
        .filter((page) => allowed(page, permissions))
        .map((page) => {
          const Icon = icons[page]
          return (
            <button
              key={page}
              data-app={page}
              aria-current={current === page ? 'page' : undefined}
              onClick={() => open(page)}
            >
              <Icon size={17} aria-hidden />
              {tabName(page)}
              {current === page && <span className="tab-line" ref={line} aria-hidden />}
            </button>
          )
        })}
    </nav>
  )
}
