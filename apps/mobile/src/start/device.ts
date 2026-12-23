import { App } from '@capacitor/app'
import { SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { apiUrl, request } from '@campus/api-client'
import { appReturn, type SchoolEntry } from '@campus/contracts'
import type { Kept } from './kept'

const base64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)))

export const reasons: Record<string, string> = {
  'unknown-school': 'This school code no longer works. Ask the school office for the new one.',
  'other-school': 'That account belongs to another school. Check the school code or the username.',
  expired: 'That sign-in took too long. Try again.',
  unavailable: 'Sign-in is not available right now. Try again in a moment.',
  'no-access': 'This account is not linked to the school. Ask the school office to check it.',
  roles: 'The school is still updating your access. Ask the school office, then try again.',
}

// Opens the school's sign-in page in the phone's own browser, so the app never sees the password.
export async function beginSignIn(
  school: SchoolEntry,
  save: (kept: Partial<Kept>) => Promise<void>,
) {
  const waiting = { state: random(), verifier: random() }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(waiting.verifier))
  // The phone may close the app while the browser is open.
  await save({ waiting })
  const query = new URLSearchParams({
    school: school.code,
    state: waiting.state,
    challenge: base64(new Uint8Array(digest)),
  })
  await Browser.open({ url: apiUrl('auth/app/login?' + query) })
}

// Turns the address that the browser came back with into a token. Ignores one we did not start.
export async function finishSignIn(address: string, waiting: Kept['waiting']) {
  if (!waiting || !address.startsWith(appReturn + '?')) return
  const query = new URLSearchParams(address.slice(appReturn.length + 1))
  if (query.get('state') !== waiting.state) return
  // Android has already closed the browser page. An iPhone needs to be told.
  await Browser.close().catch(() => undefined)
  const code = query.get('code')
  if (!code) throw Error(reasons[query.get('error') ?? ''] ?? reasons.unavailable)
  const { verifier } = waiting
  return (await request<{ token: string }>('auth/app/token', undefined, { code, verifier })).token
}

// Calls back with every address that opens the app, also the one that started it.
export function onReturn(back: (address: string) => void) {
  const listener = App.addListener('appUrlOpen', ({ url }) => back(url))
  void App.getLaunchUrl().then((launch) => launch && back(launch.url))
  return () => void listener.then((x) => x.remove())
}

// White symbols on the green header, and a dark handle on the light page below.
export function showBars() {
  const show = (bar: SystemBarType, style: SystemBarsStyle) =>
    void SystemBars.setStyle({ bar, style }).catch(() => undefined)
  show(SystemBarType.StatusBar, SystemBarsStyle.Dark)
  show(SystemBarType.NavigationBar, SystemBarsStyle.Light)
}

// The phone's back button closes an open sheet, goes one screen back, or leaves the app.
export function watchBack() {
  const listener = App.addListener('backButton', () => {
    const sheet = document.querySelector('dialog[open]')
    if (sheet) sheet.dispatchEvent(new Event('cancel', { cancelable: true }))
    else if (window.history.state?.depth > 0) window.history.back()
    else void App.minimizeApp()
  })
  return () => void listener.then((x) => x.remove())
}
