import { useState } from 'react'
import { Link2 } from 'lucide-react'
import type { Interaction } from '@campus/contracts'
import { request } from '@campus/api-client'
import { stamp } from '../format'

// The family's personal application link, so staff can send it another way too.
export function ReplyLink({ item, token }: { item: Interaction; token: string }) {
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const copy = async () => {
    setError('')
    try {
      const link = url || (await request<{ url: string }>(`crm/replies/${item.id}/link`, token)).url
      setUrl(link)
      await navigator.clipboard.writeText(link).then(
        () => setCopied(true),
        () => undefined,
      )
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <div className="reply-link">
      <button type="button" className="text-action" onClick={() => void copy()}>
        <Link2 size={14} />
        {copied ? 'Link copied' : 'Copy application link'}
      </button>
      <small>
        {item.linkOpened ? 'Opened by the family ' + stamp(item.linkOpened) : 'Not opened yet'}
      </small>
      {url && !copied && (
        <input
          readOnly
          aria-label="Application link"
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
      {error && <small className="late">{error}</small>}
    </div>
  )
}
