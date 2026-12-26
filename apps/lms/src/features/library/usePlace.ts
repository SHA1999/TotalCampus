import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export type Keep = (place: string, percent: number) => void

// Counts the places saved, so the shelves load again when the last one arrives after they opened.
let saved = 0
const watchers = new Set<() => void>()
const watch = (told: () => void) => {
  watchers.add(told)
  return () => void watchers.delete(told)
}
export const useSavedPlaces = () =>
  useSyncExternalStore(
    watch,
    () => saved,
    () => 0,
  )

// Remembers where this person stopped. It waits for a pause, and saves at once when the reader closes.
export function usePlace(id: string): Keep {
  const { token } = useWorkspace()
  const next = useRef<{ place: string; percent: number }>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const send = useCallback(() => {
    clearTimeout(timer.current)
    if (!next.current) return
    const place = next.current
    next.current = undefined
    // Losing a bookmark must not interrupt the reading.
    request(`library/${id}/place`, token, place)
      .then(() => {
        saved++
        watchers.forEach((told) => told())
      })
      .catch(() => {})
  }, [id, token])
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && send()
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      send()
    }
  }, [send])
  return useCallback(
    (place, percent) => {
      next.current = { place, percent: Math.max(0, Math.min(100, Math.round(percent))) }
      clearTimeout(timer.current)
      timer.current = setTimeout(send, 1500)
    },
    [send],
  )
}
