import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'

export function CopyIdentifier({
  value,
  label,
  owner,
  compact = false,
}: {
  value: string
  label: string
  owner: string
  compact?: boolean
}) {
  const [feedback, setFeedback] = useState<'success' | 'error'>()
  const action = 'Copy ' + label.charAt(0).toLowerCase() + label.slice(1) + ' for ' + owner

  useEffect(() => {
    if (!feedback) return
    const timeout = setTimeout(() => setFeedback(undefined), 3500)
    return () => clearTimeout(timeout)
  }, [feedback])

  return (
    <div className={'student-identifier' + (compact ? ' compact-identifier' : '')}>
      <span>{label}</span>
      <div>
        <code>{value}</code>
        <button
          type="button"
          title={action}
          aria-label={action}
          className="identifier-copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              setFeedback('success')
            } catch {
              setFeedback('error')
            }
          }}
        >
          {feedback === 'success' ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      {feedback === 'success' && (
        <span role="status" className="student-visually-hidden">
          {label} copied
        </span>
      )}
      {feedback === 'error' && (
        <small role="status">Could not copy. Select the ID to copy it.</small>
      )}
    </div>
  )
}
