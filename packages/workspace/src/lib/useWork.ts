'use client'
import { useCallback, useRef, useState } from 'react'

// One action at a time on a screen. `working` holds the key of the action that runs, so its button can say so
// and the others can wait. A second press while one runs does nothing.
export function useWork() {
  const [working, setWorking] = useState<string>()
  const busy = useRef(false)
  const run = useCallback(async (key: string, work: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    setWorking(key)
    try {
      await work()
    } finally {
      busy.current = false
      setWorking(undefined)
    }
  }, [])
  return { working, run }
}
