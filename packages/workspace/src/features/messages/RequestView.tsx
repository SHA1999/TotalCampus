'use client'
import { useState } from 'react'
import { Check, Lock, RotateCcw, Send } from 'lucide-react'
import {
  classTitle,
  type Conversation,
  type FamilyRequest,
  type MessageCommand,
  type RequestCommand,
} from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request as call } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingPanel } from '../../layouts/Loading'
import { deadline, when } from '../../lib/format'
import { useFollow } from '../../lib/useFollow'
import { useQuery } from '../../lib/useQuery'
import './messages.css'

const nobody = 'none'

// Messages, private notes and what was done, in the order they happened.
function timeline({ messages, request }: Conversation) {
  return [
    ...messages.map((m) => ({
      ...m,
      kind: m.fromFamily ? ('Family' as const) : ('Staff' as const),
    })),
    ...(request?.notes ?? []),
  ].sort((a, b) => Date.parse(a.created) - Date.parse(b.created))
}
function standing(r: FamilyRequest) {
  if (r.status === 'Resolved')
    return `Resolved${r.resolvedBy ? ' by ' + r.resolvedBy : ''}, ${when(r.resolved!)}`
  if (r.status === 'Waiting') return 'Waiting for the family'
  return when(r.due!)
}

// What a family asked, for the person who has to resolve it.
export function RequestView({
  id,
  changed,
  handedOver,
}: {
  id: string
  changed: () => void
  // Somebody who sees only their own requests can no longer open this one.
  handedOver: (name: string) => void
}) {
  const { data: workspace, token } = useWorkspace()
  const { data, error, reload } = useQuery<Conversation>('messages/' + id)
  const [draft, setDraft] = useState('')
  const [asNote, setAsNote] = useState(false)
  // A retry keeps the same ID, so a message cannot post twice.
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  useFollow(
    false,
    async () => {
      if (!busy) await reload()
    },
    30_000,
  )
  const r = data?.request
  if (!r)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the request" />
    )
  const act = async (name: string, step: () => Promise<unknown>, after?: () => void) => {
    if (busy) return
    setBusy(name)
    setProblem('')
    try {
      await step()
      if (after) after()
      else await reload()
      changed()
    } catch (err) {
      setProblem((err as Error).message)
      // Someone else may have changed it first, so show what they did.
      await reload()
      changed()
    } finally {
      setBusy('')
    }
  }
  const change = (command: RequestCommand) => call(`messages/${id}/request`, token, command)
  const message = { id: key, body: draft } satisfies MessageCommand
  const sent = () => {
    setDraft('')
    setAsNote(false)
    setKey(crypto.randomUUID())
    void reload()
  }
  const send = () =>
    act(
      'send',
      () =>
        asNote ? change({ action: 'note', ...message }) : call('messages/' + id, token, message),
      sent,
    )
  const assign = (value: string) => {
    const owner = value === nobody ? null : value
    const leaves = !r.manager && !workspace.permissions.manageAcademics
    void act(
      'assign',
      () => change({ action: 'assign', version: r.version, owner }),
      leaves && owner !== workspace.crm.login
        ? () => handedOver(r.owners.find((x) => x.login === owner)?.name ?? 'a colleague')
        : undefined,
    )
  }
  const late = r.status === 'Open' && deadline(r.due!).late
  const written = !!draft.trim()
  return (
    <section className="request-view" aria-label={r.subject}>
      <header>
        <div className="request-title">
          <h2>{r.subject}</h2>
          {r.status === 'Resolved' ? (
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                void act('reopen', () => change({ action: 'reopen', version: r.version }))
              }
            >
              <RotateCcw size={16} /> {busy === 'reopen' ? 'Opening…' : 'Open again'}
            </Button>
          ) : (
            <Button
              disabled={!!busy}
              onClick={() => {
                if (written) return setProblem('Send or clear what you typed first.')
                void act('resolve', () => change({ action: 'resolve', version: r.version }))
              }}
            >
              <Check size={16} /> {busy === 'resolve' ? 'Saving…' : 'Mark as resolved'}
            </Button>
          )}
        </div>
        <dl>
          <div>
            <dt>Parent</dt>
            <dd>{r.guardian}</dd>
          </div>
          <div>
            <dt>Child</dt>
            <dd>
              {r.student}
              {r.grade !== null && ', ' + classTitle(r.grade)}
            </dd>
          </div>
          <div>
            <dt>With</dt>
            <dd>
              {r.office && r.status !== 'Resolved' ? (
                <Select
                  label="With"
                  value={r.owner ?? nobody}
                  disabled={!!busy}
                  onChange={assign}
                  options={[
                    ...(r.manager || !r.owner ? [{ value: nobody, label: 'Any manager' }] : []),
                    ...r.owners.map((x) => ({ value: x.login, label: x.name })),
                    // Someone who has left still shows as the person it was with.
                    ...(r.owner && !r.owners.some((x) => x.login === r.owner)
                      ? [{ value: r.owner, label: r.ownerName ?? r.owner }]
                      : []),
                  ]}
                />
              ) : (
                (r.ownerName ?? 'Any manager')
              )}
            </dd>
          </div>
          <div>
            <dt>{r.status === 'Open' ? 'Due' : 'Status'}</dt>
            <dd className={late ? 'late' : undefined}>{standing(r)}</dd>
          </div>
        </dl>
      </header>
      <ol className="request-messages" aria-label="Messages">
        {timeline(data).map((m) =>
          m.kind === 'Event' ? (
            <li key={m.id} className="event">
              {m.body} · {m.author} · {when(m.created)}
            </li>
          ) : (
            <li key={m.id} className={m.kind.toLowerCase()}>
              <p>{m.body}</p>
              <small>
                {m.kind === 'Note' && 'Private note · '}
                {m.author} · {when(m.created)}
              </small>
            </li>
          ),
        )}
      </ol>
      <form
        className={asNote ? 'request-reply note' : 'request-reply'}
        onSubmit={(event) => {
          event.preventDefault()
          if (written) void send()
        }}
      >
        <textarea
          rows={3}
          maxLength={2000}
          aria-label={asNote ? 'Private note' : 'Message to ' + r.guardian}
          placeholder={asNote ? 'Only staff see this note…' : `Write to ${r.guardian}…`}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setProblem('')
          }}
        />
        {problem && <div role="alert">{problem}</div>}
        <div className="request-actions">
          <Button
            type="button"
            variant="secondary"
            aria-pressed={asNote}
            onClick={() => setAsNote(!asNote)}
          >
            <Lock size={15} /> Private note
          </Button>
          {!asNote && r.status === 'Open' && (
            <Button
              type="button"
              variant="secondary"
              className="push"
              disabled={!!busy || !written}
              onClick={() =>
                void act(
                  'wait',
                  () => change({ action: 'wait', version: r.version, message }),
                  sent,
                )
              }
            >
              {busy === 'wait' ? 'Sending…' : 'Ask and wait for family'}
            </Button>
          )}
          <Button
            className={asNote || r.status !== 'Open' ? 'push' : undefined}
            disabled={!!busy || !written}
          >
            {asNote ? <Lock size={15} /> : <Send size={15} />}
            {busy === 'send' ? 'Saving…' : asNote ? 'Save note' : 'Send'}
          </Button>
        </div>
      </form>
    </section>
  )
}
