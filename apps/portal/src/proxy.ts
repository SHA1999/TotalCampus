export { guard as proxy } from '@campus/workspace/guard'

export const config = {
  // Everything except the API, build files and pages that need no sign-in.
  matcher: ['/((?!api/|_next/|[a-z]+-static/|signed-out|apply/|family(?:/|$)|.*\\.[a-z0-9]+$).*)'],
}
