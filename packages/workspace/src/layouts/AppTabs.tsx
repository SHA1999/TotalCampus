import { useLayoutEffect, useRef } from 'react'
import { BookOpen, BriefcaseBusiness, Building2, Handshake, House, UsersRound } from 'lucide-react'
import type { Permissions } from '@campus/contracts'
import { allowed, appTabs, tabName, type AppTab } from './navigation'
import { slide as front, still } from './motion'
import { lineMemory } from './handoff'

const icons: Record<AppTab, typeof House> = {
  Apps: House,
  CRM: Handshake,
  ERP: Building2,
  HRMS: BriefcaseBusiness,
  LMS: BookOpen,
  Portal: UsersRound,
}
// The edge in front leaves first and the one behind catches up, so the line stretches as it moves.
const back = { duration: 460, easing: 'cubic-bezier(.35,1.2,.45,1)' }
type Move = [PropertyIndexedKeyframes, KeyframeAnimationOptions]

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
    const play = (moves: Move[], elapsed: number) => {
      if (still() || elapsed >= back.duration) return
      for (const [keys, timing] of moves) {
        const move = line.current?.animate(keys, timing)
        if (move) move.currentTime = elapsed
      }
    }
    const path = (from: AppTab): Move[] => {
      const marker = line.current
      const to = marker?.parentElement
      const start = bar.current?.querySelector<HTMLElement>(`[data-app="${from}"]`)
      if (!marker || !to || !start || start === to) return []
      const inset = parseFloat(getComputedStyle(marker).left)
      const left = start.offsetLeft - to.offsetLeft
      const right = -left + to.offsetWidth - start.offsetWidth
      const forward = left < 0
      return [
        [{ left: [`${left + inset}px`, `${inset}px`] }, forward ? back : front],
        [{ right: [`${right + inset}px`, `${inset}px`] }, forward ? front : back],
      ]
    }
    const from = previous.current
    previous.current = current
    if (from) {
      if (!current || from === current) return
      const moves = path(from)
      play(moves, 0)
      try {
        // Someone who wants less motion gets none in the next app either.
        if (still()) sessionStorage.removeItem(lineMemory)
        else
          sessionStorage.setItem(lineMemory, JSON.stringify({ to: current, at: Date.now(), moves }))
      } catch {
        // The line still moves on this page when browser storage is disabled.
      }
      return
    }
    // Every app is a document of its own. This one goes on with the slide that the last one began.
    try {
      const last = JSON.parse(sessionStorage.getItem(lineMemory) ?? 'null')
      sessionStorage.removeItem(lineMemory)
      if (last?.to === current) play(last.moves, Date.now() - last.at)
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
