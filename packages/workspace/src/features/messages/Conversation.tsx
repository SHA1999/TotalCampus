'use client'
import { useState } from 'react'
import type { MessageCommand, MessageThread, ThreadMessage } from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingPanel } from '../../layouts/Loading'
import { useReport } from '../forms/shared'
import './messages.css'

const stamp = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})
export const when = (iso: string) => stamp.format(new Date(iso))

// Threads for staff or a family. Each side names the other person.
export function ThreadList({
  threads,
  chosen,
  choose,
  empty,
}: {
  threads: MessageThread[]
  chosen?: string
  choose: (id: string) => void
  empty: string
}) {
  if (!threads.length) return <p className="finance-empty">{empty}</p>
  return (
    <ul className="thread-list" aria-label="Conversations">
      {threads.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            aria-current={t.id === chosen ? 'true' : undefined}
            onClick={() => choose(t.id)}
          >
            <span className="thread-top">
              <strong>{t.subject}</strong>
              <small>{when(t.updated)}</small>
            </span>
            <span className="thread-who">
              {t.side === 'staff'
                ? `${t.guardian} · ${t.student}`
                : `${t.staffName} · ${t.student}`}
              {t.unread && (
                <span className="badge s2">
                  <i />
                  New
                </span>
              )}
            </span>
            {t.last && <small className="thread-last">{t.last}</small>}
          </button>
        </li>
      ))}
    </ul>
  )
}

// Opening a thread marks it read. Replies keep their ID so a retry cannot post twice.
export function ThreadView({ thread, changed }: { thread: MessageThread; changed: () => void }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<{ messages: ThreadMessage[] }>('messages/' + thread.id)
  const [draft, setDraft] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the conversation" />
    )
  return (
    <section className="thread-view" aria-label={thread.subject}>
      <header>
        <h2>{thread.subject}</h2>
        <p>
          {thread.side === 'staff'
            ? `With ${thread.guardian}, about ${thread.student}`
            : `With ${thread.staffName}, about ${thread.student}`}
        </p>
      </header>
      <ol className="thread-messages">
        {data.messages.map((m) => (
          <li key={m.id} className={m.mine ? 'mine' : undefined}>
            <span className="thread-meta">
              {m.mine ? 'You' : m.author} · {when(m.created)}
            </span>
            <p>{m.body}</p>
          </li>
        ))}
      </ol>
      <form
        className="thread-reply"
        onSubmit={async (event) => {
          event.preventDefault()
          if (sending || !draft.trim()) return
          setSending(true)
          setProblem('')
          try {
            await request('messages/' + thread.id, token, {
              id,
              body: draft,
            } satisfies MessageCommand)
            setDraft('')
            setId(crypto.randomUUID())
            await reload()
            changed()
          } catch (err) {
            setProblem((err as Error).message)
          } finally {
            setSending(false)
          }
        }}
      >
        <label>
          Reply
          <textarea
            rows={3}
            maxLength={2000}
            required
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        {problem && <div role="alert">{problem}</div>}
        <Button disabled={sending || !draft.trim()}>{sending ? 'Sending…' : 'Send reply'}</Button>
      </form>
    </section>
  )
}
