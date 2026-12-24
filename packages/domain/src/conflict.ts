import { Problem } from './base'

export const conflict = () =>
  new Problem(
    409,
    'Someone else changed this while you had it open. Refresh the page, then make your change again.',
  )
