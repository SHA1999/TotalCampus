import { createContext, useContext } from 'react'
import type { PhoneTap } from '@campus/contracts'

// The schools on this phone, and the two sides of someone who works at one and has children there.
export type Schools = {
  list: { code: string; name: string; open: boolean; signedIn: boolean }[]
  open: (code: string) => void
  // Missing in a browser with one sign-in for everything.
  add?: () => void
  sides?: { work: boolean; choose: (work: boolean) => void }
  // A phone alert that someone tapped, until the right page shows it.
  tap?: PhoneTap
  taken: () => void
}
export const SchoolsContext = createContext<Schools>({
  list: [],
  open: () => undefined,
  taken: () => undefined,
})
export const useSchools = () => useContext(SchoolsContext)
