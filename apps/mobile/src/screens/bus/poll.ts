import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { useData } from '../store'

// Loads the same path again every few seconds, only while the app is in front.
export function usePolled<T>(path: string, seconds: number, on = true) {
  const answer = useData<T>(path)
  const { reload } = answer
  const busy = useRef(false)
  useEffect(() => {
    if (!on) return
    const load = async () => {
      if (busy.current || AppState.currentState !== 'active') return
      busy.current = true
      await reload()
      busy.current = false
    }
    const timer = setInterval(() => void load(), seconds * 1000)
    const back = AppState.addEventListener('change', () => void load())
    return () => {
      clearInterval(timer)
      back.remove()
    }
  }, [reload, seconds, on])
  return answer
}
