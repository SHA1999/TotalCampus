import type { Page } from './navigation'
import { type Workspace } from '@campus/contracts'
import { createContext, useContext } from 'react'

type Session = {
  open: (page: Page) => void
  data: Workspace
  // Empty when the browser holds the session in a cookie.
  token: string
  // Keycloak keeps the sign-in.
  sso: boolean
  refresh: () => Promise<boolean>
  // Replaces the session token, for example after a password change.
  renew: (token: string) => Promise<boolean>
  inboxLead?: string
  openInbox: (lead: string) => void
  busy: boolean
  // Opens the sign-in or account window.
  account: () => void
  signOut: () => Promise<void>
}
export const WorkspaceContext = createContext<Session | null>(null)
export function useWorkspace() {
  const session = useContext(WorkspaceContext)
  if (!session) throw Error('WorkspaceShell is missing')
  return session
}
