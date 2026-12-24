import { useEffect, useState } from 'react'
import { openLogo } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { loadPhoto } from '../photos/usePhoto'

// Prints the sheet that is on the page, once its logo and photos can be seen, and calls done after.
export function usePrint(done: () => void) {
  const { data, token } = useWorkspace()
  const { logo } = data.letterhead
  const [ready, setReady] = useState(!logo)
  useEffect(() => {
    if (!logo) return
    let open = true
    // Without its logo the page is still worth printing.
    void loadPhoto(logo, token, openLogo)
      .catch(() => undefined)
      .then(() => open && setReady(true))
    return () => {
      open = false
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    window.addEventListener('afterprint', done, { once: true })
    let open = true
    const pictures = [...document.querySelectorAll<HTMLImageElement>('.receipt-sheet img')]
    void Promise.allSettled(pictures.map((picture) => picture.decode())).then(() => {
      if (open) window.print()
    })
    return () => {
      open = false
      window.removeEventListener('afterprint', done)
    }
  }, [ready])
}
