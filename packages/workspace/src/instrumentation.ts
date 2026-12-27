import type { Instrumentation } from 'next'

// Next.js calls these when an app server starts and when a page fails on the server.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { log, startLogging } = await import('@campus/monitoring')
  startLogging(process.env.CAMPUS_APP || 'web')
  log.info('Started')
}
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { log } = await import('@campus/monitoring')
  // The pattern of the page, because the address itself can hold details.
  log.error('Page failed', { err, method: request.method, route: context.routePath })
}
