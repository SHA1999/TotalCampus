export { guardShell as proxy } from '@campus/workspace/guard'

export const config = {
  // The product servers guard their own pages. The last three may be missing on a school's server.
  matcher: ['/', '/(lms|hrms|platform)/:path*'],
}
