import { useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import type {
  MessageCommand,
  MessageContact,
  Messages,
  ThreadCommand,
  ThreadMessage,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { when } from '@campus/workspace/features/messages/Conversation'
import { firstName, usePhone } from './phone'
import { useData, useToken } from './store'
import { Card, Empty, Initial, Pending, Pill, Problem, Row, Screen, Sheet, useAction } from './ui'

const office = 'office'

export function MessagesScreen() {
  const { child, parent, go } = usePhone()
  const { data, error, reload } = useData<Messages>('messages')
  const [writing, setWriting] = useState(false)
  const threads = data?.threads.filter((x) => x.studentId === child.id) ?? []
  return (
    <Screen title="Messages" sub={'About ' + firstName(child.name)}>
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          {threads.length ? (
            <Card label="Conversations">
              <ul className="m-list">
                {threads.map((x) => (
                  <Row
                    key={x.id}
                    start={<Initial name={x.staffName} />}
                    title={x.subject}
                    sub={[x.staffName, x.last].filter(Boolean).join(': ')}
                    end={
                      x.unread ? (
                        <Pill tone="solid">New</Pill>
                      ) : (
                        <span className="m-when">{when(x.updated).split(',')[0]}</span>
                      )
                    }
                    open={() => go('chat', x.id)}
                  />
                ))}
              </ul>
            </Card>
          ) : (
            <Empty icon="messages">
              {parent ? 'No messages yet.' : 'Messages are between the school and parents.'}
            </Empty>
          )}
          {parent && (
            <button className="m-button" onClick={() => setWriting(true)}>
              New message
            </button>
          )}
        </>
      )}
      {writing && <NewMessage close={() => setWriting(false)} />}
    </Screen>
  )
}

function NewMessage({ close }: { close: () => void }) {
  const { child, go, toast } = usePhone()
  const token = useToken()
  const { data: contacts } = useData<MessageContact[]>(`portal/students/${child.id}/contacts`)
  const threads = useData<Messages>('messages')
  const [ids] = useState(() => ({ id: crypto.randomUUID(), messageId: crypto.randomUUID() }))
  const [to, setTo] = useState(office)
  const { busy, problem, run } = useAction()
  return (
    <Sheet label="New message" close={close} busy={busy}>
      {() => (
        <form
          className="m-form"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            void run(async () => {
              await request('messages', token, {
                ...ids,
                studentId: child.id,
                guardianId: null,
                staff: to === office ? null : to,
                subject: String(form.get('subject') ?? ''),
                body: String(form.get('body') ?? ''),
              } satisfies ThreadCommand)
              await threads.reload()
              toast('Message sent')
              go('chat', ids.id)
            })
          }}
        >
          <h2>New message</h2>
          <label>
            To
            <select value={to} onChange={(event) => setTo(event.target.value)}>
              <option value={office}>School office</option>
              {contacts?.map((x) => (
                <option key={x.login} value={x.login}>
                  {x.name}, {x.subjects}
                </option>
              ))}
            </select>
          </label>
          <label>
            Subject
            <input name="subject" required minLength={3} maxLength={120} />
          </label>
          <label>
            Message
            <textarea name="body" required maxLength={2000} rows={4} />
          </label>
          <Problem>{problem}</Problem>
          <button className="m-button" disabled={busy}>
            {busy ? 'Sending…' : 'Send message'}
          </button>
        </form>
      )}
    </Sheet>
  )
}

const refresh = 20000
export function ChatScreen() {
  const { route, child, parent } = usePhone()
  const token = useToken()
  const path = 'messages/' + encodeURIComponent(route.id ?? '')
  const threads = useData<Messages>('messages')
  const { data, error, reload } = useData<{ messages: ThreadMessage[] }>(path)
  const [draft, setDraft] = useState('')
  const [id, setId] = useState(() => crypto.randomUUID())
  const { busy, problem, run } = useAction()
  const seen = useRef(0)
  const thread = threads.data?.threads.find((x) => x.id === route.id)
  const total = data?.messages.length ?? 0
  // Opening a conversation marks it read, so the list needs its new state.
  useEffect(() => {
    if (total) void threads.reload()
  }, [total])
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void reload()
    }, refresh)
    return () => clearInterval(timer)
  }, [reload])
  useEffect(() => {
    if (!total) return
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: seen.current ? 'smooth' : 'instant',
    })
    seen.current = total
  }, [total])
  return (
    <Screen
      title={thread?.subject ?? 'Conversation'}
      sub={thread && `${thread.staffName}, about ${firstName(child.name)}`}
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <ol className="m-chat" aria-label="Messages">
          {data.messages.map((x, i) => (
            <li
              key={x.id}
              className={x.mine ? 'mine' : undefined}
              data-new={seen.current > 0 && i >= seen.current}
            >
              <p>{x.body}</p>
              <small>
                {x.mine ? '' : x.author + ', '}
                {when(x.created)}
              </small>
            </li>
          ))}
        </ol>
      )}
      {parent && (
        <form
          className="m-reply"
          onSubmit={(event) => {
            event.preventDefault()
            if (!draft.trim()) return
            void run(async () => {
              await request(path, token, { id, body: draft } satisfies MessageCommand)
              setDraft('')
              // A retry keeps the same ID, so a reply cannot post twice.
              setId(crypto.randomUUID())
              await reload()
            })
          }}
        >
          <Problem>{problem}</Problem>
          <div>
            <textarea
              aria-label="Write a reply"
              placeholder="Write a reply"
              rows={1}
              maxLength={2000}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button aria-label="Send" disabled={busy || !draft.trim()}>
              <ArrowUp size={20} strokeWidth={2.6} aria-hidden />
            </button>
          </div>
        </form>
      )}
    </Screen>
  )
}
