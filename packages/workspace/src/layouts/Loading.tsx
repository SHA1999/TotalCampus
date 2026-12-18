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
