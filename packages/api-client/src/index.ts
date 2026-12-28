// With Keycloak the session lives in a cookie that scripts cannot read, so no token is passed.
// This header shows the API that the request came from one of our own pages.
const own = { 'X-Campus-Request': '1' }
export const sessionEnded = 'campus:session-ended'

// Empty on the website, where the API has the same address as the page.
// The phone app sets the server of the school that someone chose.
let server = ''
// Set by the phone app, where a file or web page opens outside the app.
let outside: ((url: string) => void) | undefined
// Told when the server no longer accepts the sign-in. The website listens for `sessionEnded` instead.
let ended: ((token?: string) => void) | undefined
// A phone can be signed in at schools with different servers. A sign-in only ever goes to its own server,
// also when a request starts just after someone switched to another school.
const homes = new Map<string, string>()
export function connect(origin: string, open: (url: string) => void, token?: string) {
  server = origin
  if (token) homes.set(token, origin)
  outside = open
}
export function whenEnded(listener?: (token?: string) => void) {
  ended = listener
}
export const apiUrl = (path: string, token?: string) =>
  ((token && homes.get(token)) ?? server) + '/api/' + path
export const openOutside = () => outside

// A refusal by the server, so a caller can tell it from a dropped connection.
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

// Where signing in starts. Keycloak returns to the same page afterwards.
export function signInUrl(
  back: string,
  options: { action?: 'password' | 'two-step' | 'two-step-off'; switchAccount?: boolean } = {},
) {
  const query = new URLSearchParams({ return: back })
  if (options.action) query.set('action', options.action)
  if (options.switchAccount) query.set('switch', '1')
  return '/api/auth/oidc/login?' + query
}

const unavailable = 'The server cannot be reached. Check your connection and try again.'
// A dropped connection rejects with the browser's own words, such as "Failed to fetch".
const reach = (url: string, options: RequestInit) =>
  fetch(url, options).catch(() => {
    throw Error(unavailable)
  })

// Tells the page when something is being saved, and when the records are read again just after it.
// The shell shows one bar for it on every screen.
let waiting = 0
let savedAt = -Infinity
const watchers = new Set<(busy: boolean) => void>()
export function whenSaving(watcher: (busy: boolean) => void) {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}
async function shown<T>(save: boolean, work: () => Promise<T>) {
  if (!save && performance.now() - savedAt > 500) return work()
  if (!waiting++) watchers.forEach((tell) => tell(true))
  try {
    return await work()
  } finally {
    if (save) savedAt = performance.now()
    if (!--waiting) watchers.forEach((tell) => tell(false))
  }
}

// `quiet` is for a request that nobody waits for, such as keeping a reader's place.
export const request = <T>(
  url: string,
  token?: string,
  data?: unknown,
  method?: string,
  quiet = false,
): Promise<T> =>
  quiet ? ask<T>(url, token, data, method) : shown(!!data, () => ask<T>(url, token, data, method))

async function ask<T>(url: string, token?: string, data?: unknown, method?: string): Promise<T> {
  const response = await reach(apiUrl(url, token), {
    method: method ?? (data ? 'POST' : 'GET'),
    cache: 'no-store',
    headers: {
      ...own,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!response.ok) {
    const info = await response.json().catch(() => null)
    const message = info?.message || unavailable
    if (response.status === 401 || /membership is inactive/.test(message)) {
      ended?.(token)
      globalThis.dispatchEvent?.(new Event(sessionEnded))
    }
    throw new Refused(message, response.status)
  }
  return response.json()
}

// A browser's File fits this. The phone app reads each part from the phone's storage.
export type Source = {
  name: string
  size: number
  slice: (from: number, to: number) => Blob | Promise<BodyInit>
}

// Sends a file in parts, so a video does not depend on one long request. Returns the ID of the stored file.
export async function upload(
  file: Source,
  token: string,
  id: string,
  progress: (done: number) => void,
  signal: AbortSignal,
) {
  const { size } = await request<{ size: number }>('learning/files', token, {
    id,
    name: file.name.trim().slice(-160),
    bytes: file.size,
  })
  for (let at = 0, part = 0; at < file.size; at += size, part++) {
    for (let attempt = 1; ; attempt++) {
      if (signal.aborted) throw Error('Stopped')
      const response = await fetch(apiUrl(`learning/files/${id}/parts/${part}`, token), {
        method: 'POST',
        headers: {
          ...own,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          'Content-Type': 'application/octet-stream',
        },
        body: await file.slice(at, Math.min(file.size, at + size)),
        signal,
      }).catch(() => null)
      if (response?.ok) break
      // A refusal is final. A dropped connection or a busy server gets two more tries.
      if (response && response.status < 500) {
        const info = await response.json().catch(() => null)
        throw Error(info?.message || 'This file could not be uploaded.')
      }
      if (attempt === 3) throw Error('The connection dropped. Remove this file and add it again.')
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
    }
    progress(Math.min(1, (at + size) / file.size))
  }
}

// Pictures and papers travel as plain bytes, with the same session as every other request.
async function picture(
  path: string,
  token: string,
  body?: Blob,
  failed = 'The picture could not be saved or opened. Try again.',
) {
  const send = () =>
    reach(apiUrl(path, token), {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        ...own,
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body,
    })
  const response = await (body ? shown(true, send) : send())
  if (response.ok) return response
  const info = await response.json().catch(() => null)
  throw new Refused(info?.message || failed, response.status)
}
export const openPhoto = async (id: string, token: string) =>
  (await picture('photos/' + id, token)).blob()
export const sendPhoto = async (who: string, token: string, file: Blob) => {
  await picture('photos/' + who, token, file)
}
// A paper for an admission case, added by staff.
export const sendCaseDocument = async (
  id: string,
  token: string,
  file: File,
  about: { requirement: string; expires?: string },
) => {
  const query = new URLSearchParams({ requirement: about.requirement, name: file.name.slice(-160) })
  if (about.expires) query.set('expires', about.expires)
  await picture(
    `onboarding/${id}/documents?${query}`,
    token,
    file,
    'The file could not be saved. Try again.',
  )
}
// A private file of an admission case or a staff member, and one added to a staff member.
export const openFile = async (path: string, token: string) =>
  (await picture(path, token, undefined, 'This file could not be opened.')).blob()
export const sendStaffFile = async (
  person: string,
  document: string,
  token: string,
  file: File,
) => {
  const query = new URLSearchParams({ name: file.name.slice(-160) })
  await picture(
    `hrms/staff/${person}/documents/${document}/file?${query}`,
    token,
    file,
    'The file could not be saved. Try again.',
  )
}
export const openLogo = async (id: string, token: string) =>
  (await picture('school/logo/' + id, token)).blob()
export const sendLogo = async (token: string, file: Blob) => {
  await picture('school/logo', token, file)
}
