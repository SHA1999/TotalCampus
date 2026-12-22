'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '@campus/api-client'
import { useWorkspace } from '../layouts/workspace'

// Loads from the API and keeps the last answer on screen while a new one is on its way.
// An answer that arrives after a newer request is ignored. No path means nothing to load yet.
export function useQuery<T>(path: string | undefined, version?: number) {
  const { token } = useWorkspace()
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  // The path that has been answered, even if with an error.
  const [answered, setAnswered] = useState<string>()
  const step = useRef(0)
  const reload = useCallback(async () => {
    const current = ++step.current
    if (!path) return
    try {
      const result = await request<T>(path, token)
      if (current !== step.current) return
      setData(result)
      setError('')
      setAnswered(path)
    } catch (err) {
      if (current !== step.current) return
      setError((err as Error).message)
      setAnswered(path)
    }
  }, [path, token])
  useEffect(() => {
    void reload()
    return () => {
      step.current++
    }
  }, [reload, version])
  return { data, error, reload, loading: path !== undefined && path !== answered }
}

// Waits until typing pauses, so a search does not ask the server on every key.
export function useSettled(value: string) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (value === settled) return
    const timer = setTimeout(() => setSettled(value), value ? 250 : 0)
    return () => clearTimeout(timer)
  }, [value, settled])
  return settled.trim()
}
