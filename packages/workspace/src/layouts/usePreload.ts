import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import type { App, Permissions } from '@campus/contracts'
import { allowed, isSetting, paths, sections, settingsPages, type Page } from './navigation'

// Gets the pages behind the visible menu ready before anyone clicks them.
export function usePreload(app: App | undefined, section: Page, permissions?: Permissions) {
  const router = useRouter()
  let pages: readonly Page[] = permissions?.apps ?? []
  if (app) pages = isSetting(section) ? settingsPages : [app, ...sections[app]]
  const targets = permissions
    ? pages
        .filter((page) => allowed(page, permissions))
        .map((page) => paths[page])
        .join(' ')
    : ''
  useEffect(() => {
    if (!targets) return
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      // Next.js ignores these in development, where it builds a page on its first request.
      if (app) return targets.split(' ').forEach((path) => router.prefetch(path))
      // My apps opens other servers, which the router cannot prefetch from. In development, start
      // their first build early. One at a time, because each build keeps the computer busy.
      if (process.env.NODE_ENV !== 'development') return
      for (const path of [...targets.split(' '), '/signed-out']) {
        if (stop.signal.aborted) return
        await fetch(path, { signal: stop.signal })
          .then((response) => response.text())
          .catch(() => undefined)
      }
    }, 500)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [app, targets, router])
}
