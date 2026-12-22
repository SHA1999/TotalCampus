import { useState } from 'react'
import { Button } from '@campus/ui'
import { messageCatalogue, type WaitingMessage } from '@campus/contracts'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { contains } from './format'
import type { CRMModel } from './useCRM'

// Messages no channel could carry. Staff send them from their own WhatsApp, phone or mailbox.
export function NeedsSending({ model }: { model: CRMModel }) {
  const { write, query, busy, send, setNotice, setFailure, open, group } = model
  const { data, error, reload } = useReport<{ messages: WaitingMessage[] }>('crm/messages')
  const [copied, setCopied] = useState('')
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    )
  if (!data) return <LoadingPanel label="messages" />
  const copy = async (m: WaitingMessage) => {
    try {
      await navigator.clipboard.writeText(m.body)
      setCopied(m.id)
      setNotice('Message copied')
    } catch {
      setFailure('The browser blocked copying. Select the message text and copy it.')
    }
  }
  const sent = async (m: WaitingMessage) => {
    try {
      await send({ action: 'messageSent', id: m.id }, 'Marked as sent')
    } catch (e) {
      setFailure((e as Error).message)
    }
    await reload()
  }
  return group(
    data.messages
      .filter((m) => contains(m.student + ' ' + m.guardian + ' ' + m.phone, query))
      .map((m) => {
        const label = messageCatalogue[m.kind].name
        const text = encodeURIComponent(m.body)
        return (
          <article className="entry waiting-message" key={m.id}>
            <div className="cell">
              <b>
                {label} · {m.student}
              </b>
              <small>
                {[m.guardian, m.phone, m.email].filter(Boolean).join(' · ')}
                {m.detail && ' · ' + m.detail}
              </small>
              <p>{m.body}</p>
            </div>
            <div className="flex">
              {m.phone && (
                <>
                  <a
                    className="text-action"
                    href={`https://wa.me/91${m.phone}?text=${text}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open WhatsApp
                  </a>
                  <a className="text-action phone-only" href={`sms:+91${m.phone}?body=${text}`}>
                    Open SMS
                  </a>
                </>
              )}
              {m.email && (
                <a
                  className="text-action"
                  href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(m.subject)}&body=${text}`}
                >
                  Open email
                </a>
              )}
              <button className="text-action" onClick={() => void copy(m)}>
                {copied === m.id ? 'Copied' : 'Copy message'}
              </button>
              {open(m.lead)}
              {write && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Mark as sent · ${label} · ${m.student}`}
                  onClick={() => void sent(m)}
                >
                  Mark as sent
                </Button>
              )}
            </div>
          </article>
        )
      }),
    'Nothing to send by hand.',
  )
}
