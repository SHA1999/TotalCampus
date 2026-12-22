import type { Now } from '../shared/time'

export const greeting = ({ time }: Now, name: string) =>
  `${time < '12:00' ? 'Good morning' : time < '17:00' ? 'Good afternoon' : 'Good evening'}, ${name.split(' ')[0]}`
