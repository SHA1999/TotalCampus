export { guard as proxy } from '@campus/workspace/guard'

export const config = {
  // The product servers guard their own pages, also when a request comes through the shell.
  matcher: ['/'],
}
