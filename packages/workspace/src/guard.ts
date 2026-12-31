import { NextResponse, type NextRequest } from 'next/server'
import { appsOf, type CurrentSession, type ServerApp } from '@campus/contracts'
import { log } from '@campus/monitoring'
import { allowed, paths, type Page } from './layouts/navigation'

const api = () => 'http://127.0.0.1:' + (process.env.TC_API_PORT || 4010)

// A whole page, so it needs nothing from the app that stays closed.
function closed(path: string, status: number, title: string, text: string, back: boolean) {
  const other = '/api/auth/oidc/login?' + new URLSearchParams({ switch: '1', return: path })
  return new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${title} · CampusWeave</title><style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-content:center;
min-height:100vh;margin:0;padding:24px;box-sizing:border-box}main{max-width:420px}h1{font-size:24px}
a{color:inherit;display:inline-block;padding:8px 0;margin-right:20px}</style></head><body><main>
<h1>${title}</h1><p role="alert">${text}</p>
${back ? '<a href="/">Back to apps</a>' : ''}<a href="${other.replaceAll('&', '&amp;')}">Use another account</a>
</main></body></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        // Only the style above may run here.
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  )
}

const denied = (path: string) =>
  closed(
    path,
    403,
    'No access',
    'You don’t have access to this page. Ask a school administrator if you need it.',
    true,
  )
// Signing in again would not help, so this is a page and not another trip to the sign-in form.
const paused = (path: string) =>
  closed(
    path,
    423,
    'This school’s account is paused',
    'Your records are safe. Contact the school office or CampusWeave to open it again.',
    false,
  )

// Runs in every app server before a page is served, so opening an app's own port is no way around
// the shell. The API still checks each request for data.
export async function guard(request: NextRequest) {
  if (process.env.TC_AUTH === 'local') return NextResponse.next()
  const { pathname, search } = request.nextUrl
  let answer: Response
  try {
    answer = await fetch(api() + '/auth/session', {
      headers: {
        cookie: request.headers.get('cookie') ?? '',
        'x-forwarded-host':
          request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    })
  } catch (err) {
    log.error('The API did not answer', { err })
    answer = new Response(null, { status: 503 })
  }
  if (answer.status === 401 || answer.status === 403) {
    const url = request.nextUrl.clone()
    url.pathname = '/api/auth/oidc/login'
    url.search = '?' + new URLSearchParams({ return: pathname + search })
    return NextResponse.redirect(url, 307)
  }
  if (answer.status === 423) return paused(pathname + search)
  if (!answer.ok)
    return new NextResponse('Sign-in is unavailable for a moment. Reload this page shortly.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '10' },
    })
  const { permissions } = (await answer.json()) as CurrentSession
  if (permissions.platform && pathname === '/')
    return NextResponse.redirect(new URL(paths.Platform, request.url), 307)
  const page = (Object.keys(paths) as Page[]).find((p) => paths[p] === pathname)
  if (page && !allowed(page, permissions)) return denied(pathname + search)
  const response = NextResponse.next()
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

const running = appsOf(process.env.TC_APPS)
// The apps that a server may leave out. See openZones in packages/workspace/zones.mjs.
const optional: Record<string, ServerApp> = { lms: 'LMS', hrms: 'HRMS', platform: 'Platform' }
// The shell guards its own page. The product servers guard theirs, also when a request comes through the
// shell, which only answers for an app that this server does not run.
export async function guardShell(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname === '/') return guard(request)
  if (running.includes(optional[pathname.split('/')[1]])) return NextResponse.next()
  const home = request.nextUrl.clone()
  home.pathname = '/'
  home.search = ''
  return NextResponse.redirect(home, 307)
}
