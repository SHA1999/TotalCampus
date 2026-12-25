import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

// Says what is being done while the screen waits for it, such as "Creating the student…".
// Inside a button it takes the place of the label. On its own it is read out, so give it `live`.
export function Working({ children, live = false }: { children: ReactNode; live?: boolean }) {
  return (
    <span className="working" role={live ? 'status' : undefined}>
      <LoaderCircle className="spin" size={16} aria-hidden />
      {children}
    </span>
  )
}
