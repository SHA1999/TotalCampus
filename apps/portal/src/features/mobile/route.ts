import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export const views = [
  'home',
  'timetable',
  'lessons',
  'subject',
  'work',
  'task',
  'attendance',
  'results',
  'fees',
  'bus',
  'notices',
  'alerts',
  'messages',
  'chat',
  'profile',
] as const
export type View = (typeof views)[number]
// How a screen arrives: from the menu, one level deeper, or back.
export type Move = 'first' | 'tab' | 'push' | 'pop'
export type Route = { view: View; id?: string; move: Move; depth: number }

// Where the back button goes when the screen was opened from a link.
const parents: Partial<Record<View, View>> = { subject: 'lessons', task: 'work', chat: 'messages' }

const read = (move: Move): Route => {
  const query = new URLSearchParams(window.location.search)
  const view = views.find((x) => x === query.get('view')) ?? 'home'
  return { view, id: query.get('id') ?? undefined, move, depth: window.history.state?.depth ?? 0 }
}
const address = (view: View, id?: string) => {
  const query = new URLSearchParams()
  if (view !== 'home') query.set('view', view)
  if (id) query.set('id', id)
  return window.location.pathname + (query.size ? '?' + query : '')
}

// Each screen has an address, so the phone's own back button and links to a screen both work.
export function useRoute() {
  const [route, setRoute] = useState<Route>(() => read('first'))
  const current = useRef(route)
  const scrolls = useRef(new Map<number, number>())
  const show = useCallback((next: Route) => {
    scrolls.current.set(current.current.depth, window.scrollY)
    current.current = next
    setRoute(next)
  }, [])

  useEffect(() => {
    const before = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    const moved = () => {
      const next = read('pop')
      show({ ...next, move: next.depth > current.current.depth ? 'push' : 'pop' })
    }
    window.addEventListener('popstate', moved)
    return () => {
      window.history.scrollRestoration = before
      window.removeEventListener('popstate', moved)
    }
  }, [show])
  // A new screen starts at the top. Going back returns to where it was.
  useLayoutEffect(() => {
    window.scrollTo(0, route.move === 'pop' ? (scrolls.current.get(route.depth) ?? 0) : 0)
  }, [route])

  const go = useCallback(
    (view: View, id?: string, move: 'tab' | 'push' = 'push') => {
      const at = current.current
      if (at.view === view && at.id === id) return window.scrollTo({ top: 0, behavior: 'smooth' })
      const depth = at.depth + 1
      window.history.pushState({ depth }, '', address(view, id))
      show({ view, id, move, depth })
    },
    [show],
  )
  const back = useCallback(() => {
    const at = current.current
    if (at.depth > 0) return window.history.back()
    const view = parents[at.view] ?? 'home'
    window.history.replaceState({ depth: 0 }, '', address(view))
    show({ view, move: 'pop', depth: 0 })
  }, [show])
  return { route, go, back }
}
