import { useState, useEffect, useRef, type FormEvent } from 'react'
import {
  Phone,
  Send as SendIcon,
  Paperclip,
  Play,
  Download,
  Trash2,
  Mail,
  MessageCircle,
  NotebookText,
  Plus,
  PhoneOff,
  SquarePen,
} from 'lucide-react'
import {
  type Workspace,
  type Contact,
  type Interaction,
  type Media,
  type Command,
  channels,
} from '@campus/contracts'
import { Avatar, Dialog, request, StageBadge } from './ui'
import type { Modal, Send } from './crm-editor'
export function stamp(d: string) {
  return new Date(d).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
}
export const leadName = (data: Workspace, id: string) =>
  data.enquiries.find((e) => e.id === id)?.student || 'Unknown'
export const operator = (data: Workspace, login: string) =>
  data.crm.team.find((t) => t.login === login)?.name || login
export function deadline(c: Contact) {
  if (!c.deadline) return 'No deadline'
  if (c.responded) return c.responded <= c.deadline ? 'SLA met' : 'Late response'
  return (Date.parse(c.deadline) < Date.now() ? 'Overdue · ' : 'Due · ') + stamp(c.deadline)
}
type Props = { data: Workspace; token: string; send: Send; edit: (m: Modal) => void }
function FileItem({
  file,
  token,
  send,
  admin,
}: {
  file: Media
  token: string
  send: Send
  admin: boolean
}) {
  const [src, setSrc] = useState(''),
    [error, setError] = useState('')
  const audio = file.kind.startsWith('audio/')
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src)
    },
    [src],
  )
  async function open() {
    try {
      const r = await request<{ base64: string; kind: string }>('media/' + file.id, token)
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))
      const url = URL.createObjectURL(
        new Blob([bytes], { type: audio ? r.kind : 'application/octet-stream' }),
      )
      if (audio) setSrc(url)
      else {
        const link = document.createElement('a')
        link.href = url
        link.download = file.filename
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 3000)
      }
    } catch (err) {
      setError((err as Error).message)
    }
  }
  return (
    <div className="asset">
      <div className="flex">
        <button type="button" onClick={open} className="text-action">
          {audio ? <Play size={14} /> : <Download size={14} />}
          {file.filename}
        </button>
        <small>{Math.ceil(file.bytes / 1024)} KB</small>
        {admin && (
          <button
            type="button"
            className="icon"
            aria-label="Delete file"
            onClick={async () => {
              if (window.confirm('Permanently delete this file?'))
                try {
                  await send({ action: 'deleteFile', id: file.id })
                } catch (err) {
                  setError((err as Error).message)
                }
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {src && <audio aria-label="Call recording" autoPlay controls src={src} />}
      {file.expires && <small>Expires {stamp(file.expires)}</small>}
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
export function Upload({ lead, call, send }: { lead: string; call?: string; send: Send }) {
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  return (
    <div>
      <input
        hidden
        type="file"
        ref={input}
        aria-label={call ? 'Recording file' : 'Attachment file'}
        accept={call ? '.mp3,.wav' : '.pdf,.png,.jpg,.jpeg,.txt'}
        onChange={async (ev) => {
          const file = ev.target.files?.[0]
          ev.target.value = ''
          if (!file) return
          setError('')
          try {
            if (file.size > 5000000) throw Error('File exceeds 5 MB.')
            const bytes = new Uint8Array(await file.arrayBuffer())
            let raw = ''
            for (let i = 0; i < bytes.length; i += 16384)
              raw += String.fromCharCode(...bytes.subarray(i, i + 16384))
            const kind = (file.type === 'audio/x-wav' ? 'audio/wav' : file.type) as Extract<
              Command,
              { action: 'upload' }
            >['kind']
            await send(
              {
                action: 'upload',
                lead,
                call_id: call || null,
                filename: file.name,
                kind,
                base64: btoa(raw),
              },
              'File saved',
            )
          } catch (err) {
            setError((err as Error).message)
          }
        }}
      />
      <button className="text-action" type="button" onClick={() => input.current?.click()}>
        <Paperclip size={15} />
        {call ? 'Add recording' : 'Attach file'}
      </button>
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
export function Recording({
  item,
  data,
  send,
  token,
}: Omit<Props, 'edit'> & { item: Interaction }) {
  const file = data.crm.media.find((x) => x.call_id === item.id)
  if (file)
    return <FileItem file={file} token={token} send={send} admin={data.crm.role === 'Admin'} />
  if (
    item.status === 'Completed' &&
    data.crm.role !== 'Viewer' &&
    data.crm.contacts.find((c) => c.lead === item.lead)?.consent
  )
    return <Upload lead={item.lead} call={item.id} send={send} />
  return null
}
export function CallPopup({
  item,
  data,
  send,
}: {
  item: Interaction
  data: Workspace
  send: Send
}) {
  const [error, setError] = useState(''),
    [elapsed, setElapsed] = useState(0),
    [busy, setBusy] = useState(false)
  const ringing = item.status === 'Ringing'
  useEffect(() => {
    if (ringing) return
    const start = Date.now()
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(interval)
  }, [ringing])
  async function update(status: 'Missed' | 'Connected' | 'Completed') {
    setBusy(true)
    try {
      await send({ action: 'call', status, id: item.id, seconds: elapsed })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={ringing ? 'Incoming demo call' : 'Demo call in progress'}
      close={() => {
        if (!busy) void update(ringing ? 'Missed' : 'Completed')
      }}
    >
      <div className="callcard">
        <span className="phonebubble">
          <Phone />
        </span>
        <h2>{data.enquiries.find((e) => e.id === item.lead)?.guardian}</h2>
        <p>
          +91 {item.destination} · {item.provider}
        </p>
        <small>
          {leadName(data, item.lead)} · {item.direction}
        </small>
        {!ringing && (
          <strong>
            {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}
          </strong>
        )}
        <p>
          {item.subject === 'Record'
            ? 'A short test tone will be saved as the demo recording.'
            : 'Recording is off.'}
        </p>
        {error && <div role="alert">{error}</div>}
        <div className="flex">
          <button
            className="primary hangup"
            disabled={busy}
            onClick={() => update(ringing ? 'Missed' : 'Completed')}
          >
            <PhoneOff size={16} />
            {ringing ? 'Decline' : 'End call'}
          </button>
          {ringing && (
            <button className="primary" disabled={busy} onClick={() => update('Connected')}>
              Answer
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
export function Thread({
  data,
  token,
  send,
  edit,
  lead,
  initial,
}: { lead: string; initial?: 'Call' } & Props) {
  const { crm } = data
  const e = data.enquiries.find((x) => x.id === lead)!
  const person = crm.contacts.find((c) => c.lead === lead)!
  const [channel, change] = useState<(typeof channels)[number]>(initial || 'Email'),
    [body, setBody] = useState(''),
    [subject, setSubject] = useState(''),
    [provider, setProvider] = useState<'Twilio' | 'Exotel'>('Exotel')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [inbound, setInbound] = useState(false)
  const history = crm.log
    .filter((l) => l.lead === lead)
    .slice()
    .reverse()
  const [events, setEvents] = useState<{ summary: string; created: string }[]>([])
  const [activity, setActivity] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (activity)
      request<typeof events>('enquiries/' + lead + '/activity', token)
        .then(setEvents)
        .catch(() => setError('Could not load activity.'))
  }, [activity, lead, token])
  useEffect(() => {
    const el = bottom.current
    if (el) el.scrollTop = el.scrollHeight
  }, [history.length, activity])
  const note = channel === 'Note',
    call = channel === 'Call',
    email = channel === 'Email'
  const connector = note ? 'Internal' : call ? provider : email ? 'Gmail' : 'WhatsApp'
  const enabled = crm.connections.find((p) => p.provider === connector)
  const live = crm.staffOnly && !note
  function swap(ch: typeof channel) {
    setSubject('')
    setBody('')
    setInbound(false)
    setError('')
    change(ch)
    setActivity(false)
  }
  const fill = (s: string) =>
    s.replaceAll('{{student}}', () => e.student).replaceAll('{{guardian}}', () => e.guardian)
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const record = new FormData(ev.currentTarget).has('record')
      if (
        live &&
        !confirm(
          'Send via ' + connector + ' to ' + (email ? person.email : '+91 ' + person.phone) + '?',
        )
      )
        return
      const ok = await send({
        action: 'interact',
        channel,
        lead,
        provider: connector,
        id: crypto.randomUUID(),
        direction: inbound ? 'Inbound' : 'Outbound',
        subject,
        body,
        record,
        live,
      })
      if (ok) {
        setSubject('')
        setBody('')
        setActivity(false)
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const editable = crm.role !== 'Viewer'
  return (
    <div className="thread">
      <div className="thread-head">
        <div className="flex">
          <Avatar name={e.guardian} />
          <div>
            <b>{e.guardian}</b>
            <small>
              {e.student} · Class {e.grade}
            </small>
          </div>
        </div>
        <div className="flex">
          {editable && (
            <>
              <button
                className="secondary"
                onClick={() => edit({ kind: 'contact', key: person.id })}
              >
                <SquarePen size={15} />
                Edit contact
              </button>
              <button className="primary" onClick={() => swap('Call')}>
                <Phone size={15} />
                Call
              </button>
            </>
          )}
        </div>
      </div>
      <div className="thread-meta">
        <span>+91 {person.phone}</span>
        <span>{person.email || 'No email'}</span>
        <span>{operator(data, person.owner)}</span>
        <span className={deadline(person).startsWith('Overdue') ? 'late' : ''}>
          {deadline(person)}
        </span>
      </div>
      <div className="flex convo-tabs">
        <button aria-pressed={!activity} onClick={() => setActivity(false)}>
          Conversation
        </button>
        <button aria-pressed={activity} onClick={() => setActivity(true)}>
          Activity
        </button>
        {editable && (
          <button className="text-action push" onClick={() => edit({ kind: 'task', lead })}>
            <Plus size={14} />
            Task
          </button>
        )}
      </div>
      <div className="history-panel" ref={bottom}>
        {activity ? (
          <>
            {events.map((x, i) => (
              <div className="entry" key={i}>
                <span>{x.summary}</span>
                <small>{stamp(x.created)}</small>
              </div>
            ))}
            {!events.length && <p className="blank">No processed activity yet.</p>}
          </>
        ) : (
          <>
            {e.note && <div className="bubble Note">{e.note}</div>}
            {history.length === 0 && !e.note && (
              <div className="blank">
                <MessageCircle size={24} />
                <b>No messages yet</b>
                <span>Emails, WhatsApp messages, calls and notes appear here.</span>
              </div>
            )}
            {history.map((item) => (
              <div className={'bubble ' + item.direction + ' ' + item.channel} key={item.id}>
                <div className="flex">
                  <b>{item.channel === 'Note' ? 'Internal note' : item.provider}</b>
                  <small>
                    {item.direction} · {stamp(item.created)}
                  </small>
                </div>
                {item.subject && item.channel !== 'Call' && <strong>{item.subject}</strong>}
                <p>{item.body}</p>
                <small>
                  {item.status}
                  {item.channel === 'Call' ? ' · ' + item.seconds + 's' : ''} ·{' '}
                  {operator(data, item.actor)}
                </small>
                {item.channel === 'Call' && (
                  <Recording item={item} data={data} token={token} send={send} />
                )}
              </div>
            ))}
            {crm.media
              .filter((f) => f.lead === lead && !f.call_id)
              .map((f) => (
                <FileItem
                  key={f.id}
                  file={f}
                  token={token}
                  send={send}
                  admin={crm.role === 'Admin'}
                />
              ))}
          </>
        )}
      </div>
      {editable && (
        <form className="compose" onSubmit={submit}>
          <div className="flex tabs">
            {channels.map((ch, i) => {
              const Icon = [Mail, MessageCircle, Phone, NotebookText][i]
              return (
                <button
                  key={ch}
                  type="button"
                  aria-pressed={channel === ch}
                  onClick={() => swap(ch)}
                >
                  <Icon size={14} />
                  {ch}
                </button>
              )
            })}
          </div>
          <div className="flex">
            {call ? (
              <>
                <select
                  aria-label="Telephony provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as typeof provider)}
                >
                  <option>Exotel</option>
                  <option>Twilio</option>
                </select>
                <label className="check">
                  <input type="checkbox" name="record" disabled={!person.consent} />
                  Record call
                </label>
              </>
            ) : (
              !note && (
                <select
                  aria-label="Message template"
                  value=""
                  onChange={(ev) => {
                    const t = crm.templates.find((t) => t.id === ev.target.value)
                    if (t) {
                      setSubject(fill(t.subject))
                      setBody(fill(t.body))
                    }
                  }}
                >
                  <option value="">Use template</option>
                  {crm.templates
                    .filter((t) => t.channel === channel)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              )
            )}
            {!live && !note && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={inbound}
                  onChange={(e) => setInbound(e.target.checked)}
                />
                Simulate incoming
              </label>
            )}
            {!note && (
              <small className="push">
                {!enabled?.enabled
                  ? 'Disabled'
                  : live
                    ? enabled.live
                      ? 'Live delivery'
                      : 'Setup required'
                    : 'Simulation only'}
              </small>
            )}
          </div>
          {(email || (channel === 'WhatsApp' && live)) && (
            <input
              aria-label="Subject"
              placeholder={email ? 'Subject' : 'Approved Meta template name, if required'}
              required={email}
              value={subject}
              maxLength={140}
              onChange={(e) => setSubject(e.target.value)}
            />
          )}
          {email && !person.email && (
            <small>Add a guardian email in Edit contact to use Gmail.</small>
          )}
          {channel === 'WhatsApp' && !person.opted && !inbound && (
            <small>Confirm WhatsApp opt-in in Edit contact before sending.</small>
          )}
          {call && !person.consent && <small>Recording requires consent in Edit contact.</small>}
          {live && channel === 'WhatsApp' && subject && (
            <small>
              Meta will send the approved template by name. The text below is a local reference.
            </small>
          )}
          <textarea
            aria-label="Message"
            rows={2}
            required={!call}
            value={body}
            placeholder={
              note ? 'Add a private note…' : call ? 'Call notes (optional)…' : 'Write a message…'
            }
            onChange={(e) => setBody(e.target.value)}
            maxLength={4000}
          />
          {error && <div role="alert">{error}</div>}
          <div className="flex">
            <Upload lead={lead} send={send} />
            <button
              className="primary push"
              disabled={busy || (!note && (!enabled?.enabled || (live && !enabled.live)))}
            >
              {call ? <Phone size={14} /> : <SendIcon size={14} />}
              {note
                ? 'Save note'
                : inbound
                  ? call
                    ? 'Simulate call'
                    : 'Receive demo'
                  : live
                    ? call
                      ? 'Place call'
                      : 'Send message'
                    : call
                      ? 'Start demo call'
                      : 'Send demo'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
export function Inbox(
  props: Props & { lead: string; select: (lead: string) => void; initial?: 'Call'; query: string },
) {
  const { data, lead, select, query } = props
  const recent = new Map(
    data.crm.log
      .slice()
      .reverse()
      .map((i) => [i.lead, i]),
  )
  const list = data.enquiries
    .filter((e) =>
      [e.student, e.guardian, e.phone, recent.get(e.id)?.body]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      (recent.get(b.id)?.created || '').localeCompare(recent.get(a.id)?.created || ''),
    )
  return (
    <div className="inbox-grid panel">
      <div className="thread-list">
        {list.map((e) => (
          <button key={e.id} aria-pressed={lead === e.id} onClick={() => select(e.id)}>
            <Avatar name={e.guardian} />
            <span>
              <b>{e.guardian}</b>
              <small>
                {e.student} · Class {e.grade}
              </small>
              {recent.has(e.id) ? (
                <small>{recent.get(e.id)?.body || recent.get(e.id)?.channel}</small>
              ) : (
                <StageBadge stage={e.stage} />
              )}
            </span>
          </button>
        ))}
        {!list.length && <p className="blank">No matching enquiries</p>}
      </div>
      {lead && <Thread key={lead} {...props} />}
    </div>
  )
}
