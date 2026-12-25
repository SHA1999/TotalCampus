'use client'
import { useEffect, useRef } from 'react'

// How long to wait before each new look, in milliseconds. Most work is done within a second.
const steps = [300, 400, 600, 800, 1000, 1500, 2000, 3000]
const slowest = 5000

// Keeps a screen up to date while the server works in the background. While `working` is true it asks
// again quickly at first and then less often. Otherwise it asks every `idle` milliseconds, or not at all.
// It waits for each answer before it asks again, and rests while the tab is hidden.
export function useFollow(working: boolean, reload: () => Promise<unknown>, idle?: number) {
  const latest = useRef(reload)
  latest.current = reload
  useEffect(() => {
    if (!working && !idle) return
    let timer: ReturnType<typeof setTimeout>
    let stopped = false
    let turn = 0
    const next = () => {
      if (stopped) return
      timer = setTimeout(look, working ? (steps[turn++] ?? slowest) : idle)
    }
    const look = async () => {
      if (document.visibilityState === 'visible') await latest.current().catch(() => undefined)
      next()
    }
    next()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [working, idle])
}
