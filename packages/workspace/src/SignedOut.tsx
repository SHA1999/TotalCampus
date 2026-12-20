'use client'
import { useEffect, useState } from 'react'
import { Button, ThemeSelector } from '@campus/ui'
import { signInUrl } from '@campus/api-client'
import { Logo } from './layouts/Logo'
import './features/auth/auth.css'

const messages: Record<string, { title: string; text: string }> = {
  'no-access': {
    title: 'No school access',
    text: 'This account is not linked to an active member of a school. Ask a school administrator to check Team access.',
  },
  roles: {
    title: 'Your access is being updated',
    text: 'Your school roles do not match yet. Ask a school administrator to save your access again in Team access.',
  },
  expired: {
    title: 'That sign-in took too long',
    text: 'The sign-in page had expired or was opened twice. Start again.',
  },
  unavailable: {
    title: 'Sign-in is unavailable',
    text: 'The sign-in server did not answer. Try again in a moment.',
  },
  partial: {
    title: 'You are signed out of CampusWeave',
    text: 'The sign-in server did not confirm it. On a shared computer, close every browser window too.',
  },
}
const signedOut = { title: 'You are signed out', text: 'Sign in again to continue.' }

// Shown after signing out, or when Keycloak accepted someone this school cannot let in.
export function SignedOut() {
  const [reason, setReason] = useState<string>()
  useEffect(() => setReason(new URLSearchParams(window.location.search).get('reason') ?? ''), [])
  if (reason === undefined) return null
  const { title, text } = messages[reason] ?? signedOut
  return (
    <div className="loading">
      <Logo />
      <ThemeSelector />
      <section className="panel sign signed-out">
        <h1>{title}</h1>
        <p role={reason && reason !== 'partial' ? 'alert' : 'status'}>{text}</p>
        <Button asChild>
          <a href={signInUrl('/', { switchAccount: reason === 'no-access' })}>Sign in</a>
        </Button>
      </section>
    </div>
  )
}
