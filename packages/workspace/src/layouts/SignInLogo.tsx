'use client'
import { useEffect, useState } from 'react'
import { Logo } from './Logo'

// The school's own logo on the pages around sign-in, or the CampusWeave one when it has none. Without
// a school, the API answers for a server that has only one. Nothing shows until that is known, so one
// logo never changes into the other.
export function SignInLogo({ school }: { school?: string }) {
  const src = '/api/public/logo' + (school ? '?' + new URLSearchParams({ school }) : '')
  const [found, setFound] = useState<boolean>()
  useEffect(() => {
    let current = true
    const image = new Image()
    image.onload = () => current && setFound(true)
    image.onerror = () => current && setFound(false)
    image.src = src
    return () => {
      current = false
    }
  }, [src])
  if (found) return <img className="sign-in-logo" src={src} alt="School logo" />
  return (
    <div className={found === undefined ? 'sign-in-brand waiting' : 'sign-in-brand'}>
      <Logo />
    </div>
  )
}
