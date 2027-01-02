'use client'
import { useEffect, useState } from 'react'
import { CircleCheck, LoaderCircle, LogIn, TriangleAlert } from 'lucide-react'
import { Button, ThemeSelector } from '@campus/ui'
import { signInUrl } from '@campus/api-client'
import { Logo } from './layouts/Logo'
import { SignInLogo } from './layouts/SignInLogo'
import campus from './layouts/campus.svg'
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
const signedOut = {
  title: 'You are signed out',
  text: 'Your session is closed. Sign in again whenever you are ready.',
}

// Shown after signing out, or when Keycloak accepted someone this school cannot let in.
// The server renders the whole message, so the page is never blank while scripts load.
// The owner portal belongs to the company, so it never shows a school's logo.
export function SignedOut({ reason, company }: { reason?: string | string[]; company?: boolean }) {
  const [opening, setOpening] = useState(false)
  // Coming back from the sign-in page can restore this one as it was left.
  useEffect(() => {
    const restore = () => setOpening(false)
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])
  const known = typeof reason === 'string' && Object.hasOwn(messages, reason)
  const { title, text } = known ? messages[reason] : signedOut
  const problem = known && reason !== 'partial'
  const Icon = known ? TriangleAlert : CircleCheck
  return (
    <div className="farewell">
      <header>
        {company ? <Logo /> : <SignInLogo />}
        <ThemeSelector />
      </header>
      <section className="panel farewell-card">
        <img src={campus.src} alt="" />
        <span className={'farewell-mark' + (known ? ' attention' : '')}>
          <Icon size={28} aria-hidden />
        </span>
        <h1>{title}</h1>
        <p role={problem ? 'alert' : 'status'}>{text}</p>
        <Button asChild>
          <a
            href={signInUrl('/', { switchAccount: reason === 'no-access' })}
            aria-busy={opening || undefined}
            onClick={(event) => {
              // A new tab leaves this page as it is.
              if (!event.ctrlKey && !event.metaKey && !event.shiftKey) setOpening(true)
            }}
          >
            {opening ? (
              <LoaderCircle className="spin" size={16} aria-hidden />
            ) : (
              <LogIn size={16} aria-hidden />
            )}
            {opening ? 'Opening sign-in…' : 'Sign in'}
          </a>
        </Button>
        {!known && <small>On a shared computer, close this window too.</small>}
      </section>
    </div>
  )
}
