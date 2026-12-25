import { useEffect, useSyncExternalStore } from 'react'
import type { Photos } from '@campus/contracts'
import { request } from '@campus/api-client'

// Which people on the page have a photo. Everyone who appears together is looked up in one request.
const known = new Map<string, string | null>()
const wanted = new Map<string, Set<string>>()
const watchers = new Set<() => void>()
let changes = 0
let timer: ReturnType<typeof setTimeout> | undefined

function tell() {
  changes++
  watchers.forEach((watcher) => watcher())
}
async function lookUp() {
  timer = undefined
  const groups = [...wanted]
  wanted.clear()
  await Promise.all(
    groups.map(async ([token, names]) => {
      const list = [...names]
      for (let i = 0; i < list.length; i += 300) {
        const who = list.slice(i, i + 300)
        // Initials stay when the lookup fails.
        const found = await request<Photos>('photos/find', token, { who }, 'POST', true).catch(
          () => null,
        )
        if (found) who.forEach((name) => known.set(token + ' ' + name, found[name] ?? null))
      }
    }),
  )
  tell()
}
function ask(token: string, who: string) {
  wanted.set(token, (wanted.get(token) ?? new Set()).add(who))
  timer ??= setTimeout(() => void lookUp(), 0)
}
let round = 0
// After a photo changes, everyone on the page is looked up again: one person can have several records.
export function checkPhotosAgain() {
  round++
  known.clear()
  tell()
}
const watch = (watcher: () => void) => {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}
export function usePhotoId(who: string | undefined, token: string) {
  useSyncExternalStore(
    watch,
    () => changes,
    () => 0,
  )
  const key = token + ' ' + who
  const current = round
  useEffect(() => {
    if (who && !known.has(key)) ask(token, who)
  }, [who, token, key, current])
  return (who && known.get(key)) || undefined
}
