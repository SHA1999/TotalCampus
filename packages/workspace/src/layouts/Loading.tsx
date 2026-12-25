'use client'
import { useEffect, useState } from 'react'
import { whenSaving } from '@campus/api-client'
import { LoaderCircle } from 'lucide-react'

export function LoadingPanel({ label }: { label?: string } = {}) {
  return (
    <div className="workspace-loading" role="status">
      <LoaderCircle className="spin" size={18} aria-hidden />
      {label ? `Loading ${label}…` : 'Loading…'}
      <div aria-hidden className="loading-rows">
        <i />
        <i />
        <i />
      </div>
    </div>
  )
}

export function LoadingOverlay() {
  return (
    <div className="toast" role="status">
      <LoaderCircle className="spin" size={16} aria-hidden />
      Loading…
    </div>
  )
}

// A thin line along the top while something is saved and the screen catches up. Quick saves do not show it.
export function SavingBar() {
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  useEffect(() => whenSaving(setBusy), [])
  useEffect(() => {
    // Waits a little on both sides, so it neither flashes nor blinks between a save and the reload after it.
    const timer = setTimeout(() => setVisible(busy), busy ? 250 : 150)
    return () => clearTimeout(timer)
  }, [busy])
  return visible && <div className="saving-bar" aria-hidden />
}
