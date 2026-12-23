import { useEffect } from 'react'
import { Platform } from 'react-native'
import {
  CommonActions,
  StackActions,
  createNavigationContainerRef,
  useRoute,
  type LinkingOptions,
} from '@react-navigation/native'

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
export type Pages = Record<View, { id?: string } | undefined>

// The screen that lies under another when that one was opened from a link.
const parents: Partial<Record<View, View>> = { subject: 'lessons', task: 'work', chat: 'messages' }
export const under = (view: View): View => parents[view] ?? view

export const pages = createNavigationContainerRef<Pages>()

// Home, then what lies above it. Back always ends at Home, as on every phone.
export const stack = (view: View, id?: string) => {
  const above = [parents[view], view].filter((x): x is View => !!x && x !== 'home')
  const routes = [
    { name: 'home' as View },
    ...above.map((name) => ({ name, params: name === view && id ? { id } : undefined })),
  ]
  return { index: routes.length - 1, routes }
}

// Pressing the menu item of the open screen goes to the top of it, as in the phone's own apps.
const tops = new Map<string, () => void>()
export function useToTop(tab: boolean, scroll: () => void) {
  const { name } = useRoute()
  useEffect(() => {
    if (!tab) return
    tops.set(name, scroll)
    return () => void tops.delete(name)
  })
}

export function go(view: View, id: string | undefined, tab: boolean) {
  const at = pages.getCurrentRoute()
  if (at?.name === view && (at.params as { id?: string } | undefined)?.id === id)
    return tops.get(view)?.()
  if (!tab) return pages.dispatch(StackActions.push(view, id ? { id } : undefined))
  if (view === 'home') return pages.dispatch(StackActions.popToTop())
  // A menu item replaces what was open above Home, so the app does not grow all day.
  pages.dispatch((state) =>
    CommonActions.reset({
      ...state,
      index: 1,
      routes: [
        state.routes[0],
        { key: `${view}-${Date.now()}`, name: view, params: id ? { id } : undefined },
      ],
    }),
  )
}
export const back = () => {
  if (pages.canGoBack()) pages.goBack()
}

// On the website each screen has an address, such as /m?view=fees.
export const linking: LinkingOptions<Pages> | undefined =
  Platform.OS === 'web'
    ? {
        prefixes: [],
        getStateFromPath: (path) => {
          const query = new URLSearchParams(path.split('?')[1])
          const view = views.find((x) => x === query.get('view')) ?? 'home'
          return stack(view, query.get('id') ?? undefined)
        },
        getPathFromState: (state) => {
          const { name, params } = state.routes[state.index ?? state.routes.length - 1]
          const { id } = (params ?? {}) as { id?: string }
          const query = new URLSearchParams()
          if (name !== 'home') query.set('view', name)
          if (id) query.set('id', id)
          return '/m' + (query.size ? '?' + query : '')
        },
      }
    : undefined
