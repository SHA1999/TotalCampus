import { useEffect, useState } from 'react'
import { openPhoto } from '@campus/api-client'

// Photos already fetched in this tab. A changed photo has a new ID, so an entry never goes stale.
const loaded = new Map<string, string>()
const loading = new Map<string, Promise<string>>()

type Open = (id: string, token: string) => Promise<Blob>

export function loadPhoto(id: string, token: string, open: Open = openPhoto) {
  const key = token + ' ' + id
  const done = loaded.get(key)
  if (done) return Promise.resolve(done)
  const current = loading.get(key)
  if (current) return current
  const next = open(id, token)
    .then((file) => {
      const url = URL.createObjectURL(file)
      loaded.set(key, url)
      return url
    })
    .finally(() => loading.delete(key))
  loading.set(key, next)
  return next
}

// The API checks the session on every request, so an image address alone cannot open a photo.
export function usePhoto(id: string | undefined, token: string, open: Open = openPhoto) {
  const key = token + ' ' + id
  const [ready, setReady] = useState<{ key: string; url: string }>()
  useEffect(() => {
    if (!id || loaded.has(key)) return
    let current = true
    loadPhoto(id, token, open).then(
      (url) => current && setReady({ key, url }),
      // Initials stay when a photo cannot be opened.
      () => undefined,
    )
    return () => {
      current = false
    }
  }, [key, id, token, open])
  if (!id) return undefined
  return loaded.get(key) ?? (ready?.key === key ? ready.url : undefined)
}
