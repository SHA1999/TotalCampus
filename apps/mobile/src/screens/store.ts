import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

type Entry = { data?: unknown; error: string }

// Keeps what the phone app has loaded, so a screen opens at once and then refreshes.
// It lives as long as one sign-in and is never written to the device.
export class Store {
  private entries = new Map<string, Entry>()
  private latest = new Map<string, number>()
  private running = new Map<string, Promise<void>>()
  private listeners = new Set<() => void>()
  // Answers that are written but not handed in, by the path of the work.
  readonly drafts = new Map<string, { body?: string; link?: string; answers?: (number | null)[] }>()

  constructor(private token: string) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  read = (path: string) => this.entries.get(path)

  // How many open screens show each path.
  private shown = new Map<string, number>()
  show = (path: string) => {
    const change = (by: number) => this.shown.set(path, (this.shown.get(path) ?? 0) + by)
    change(1)
    return () => void change(-1)
  }
  // Loads everything on the open screens again.
  refresh = async () => {
    const paths = [...this.shown].filter(([, count]) => count > 0).map(([path]) => path)
    await Promise.all(paths.map(this.reload))
  }

  // Screens that open together share one request.
  load = (path: string) => this.running.get(path) ?? this.reload(path)

  // Ignores an answer that arrives after a newer request for the same path.
  reload = (path: string) => {
    const step = (this.latest.get(path) ?? 0) + 1
    this.latest.set(path, step)
    const keep = (entry: Entry) => {
      if (this.latest.get(path) !== step) return
      this.running.delete(path)
      this.entries.set(path, entry)
      this.listeners.forEach((listener) => listener())
    }
    const task = request<unknown>(path, this.token).then(
      (data) => keep({ data, error: '' }),
      (err: Error) => keep({ data: this.entries.get(path)?.data, error: err.message }),
    )
    this.running.set(path, task)
    return task
  }
}

export const StoreContext = createContext<Store | null>(null)
export function useStore() {
  const store = useContext(StoreContext)
  if (!store) throw Error('The phone app store is missing.')
  return store
}

export function useData<T>(path: string) {
  const store = useStore()
  const entry = useSyncExternalStore(
    store.subscribe,
    () => store.read(path),
    () => undefined,
  )
  useEffect(() => {
    void store.load(path)
    return store.show(path)
  }, [store, path])
  const reload = useCallback(() => store.reload(path), [store, path])
  return { data: entry?.data as T | undefined, error: entry?.error ?? '', reload }
}

export function useToken() {
  return useWorkspace().token
}
