import { Problem } from './base'

export const conflict = () =>
  new Problem(409, 'This record changed. Refresh the workspace and try again.')
