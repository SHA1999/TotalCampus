'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { request } from '@campus/api-client'
import { useWorkspace } from '../layouts/workspace'

// Loads from the API and keeps the last answer on screen while a new one is on its way.
// An answer that arrives after a newer request is ignored. No path means nothing to load yet.
// It loads again when `version` changes, which is the workspace's own version or a counter of the page.
export function useQuery<T>(path: string | undefined, version?: number) {
  const { token, version: refreshed } = useWorkspace()
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  // The path that has been answered, even if with an error.
  const [answered, setAnswered] = useState<string>()
  const step = useRef(0)
  const running = useRef<{ path: string; at: number; step: number }>(undefined)
  const reload = useCallback(async () => {
    const current = ++step.current
    if (!path) return
    running.current = { path, at: performance.now(), step: current }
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
    // The workspace's version is the moment of its last refresh. A request that began after that is new
    // enough, so a screen that calls refresh() and reload() together loads its list once.
    const now = running.current
    const shared =
      version !== undefined &&
      version === refreshed &&
      now !== undefined &&
      now.path === path &&
      now.step === step.current &&
      now.at >= version
    if (!shared) void reload()
  }, [reload, version])
  useEffect(
    () => () => {
      step.current++
    },
    [reload],
  )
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
