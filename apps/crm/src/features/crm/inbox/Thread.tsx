import { useEffect, useState, useRef } from 'react'
import { Plus, Phone, MessageCircle, SquarePen, Mail, NotebookText, History } from 'lucide-react'
import { channels, classLabel } from '@campus/contracts'
import { Button } from '@campus/ui'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { request } from '@campus/api-client'
import { stamp, operator, deadline } from '../format'
import { Props } from './types'
import { FileItem } from './FileItem'
import { Recording } from './Recording'
import { Composer } from './Composer'
import { useComposer } from './useComposer'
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
  const history = crm.log
    .filter((l) => l.lead === lead)
    .slice()
    .reverse()
  const [events, setEvents] = useState<{ summary: string; created: string }[]>([])
  const [activity, setActivity] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const composer = useComposer({ data, lead, send, initial, setActivity })
  const [activityError, setError] = useState('')
  useEffect(() => {
    setError('')
    if (activity)
      request<typeof events>('enquiries/' + lead + '/activity', token)
        .then(setEvents)
        .catch(() => setError('Could not load activity.'))
  }, [activity, lead, token, crm])
  useEffect(() => {
    const el = bottom.current
    if (el) el.scrollTop = activity ? 0 : el.scrollHeight
  }, [history.length, activity])
  const editable = crm.role !== 'Viewer'
  return (
    <div className="thread">
      <div className="thread-head">
        <div className="flex">
          <EditablePhoto
            name={e.guardian}
            who={'contact:' + person.id}
            edit={
              data.permissions.crmWrite &&
              (e.stage !== 'Admitted' || data.permissions.manageAcademics)
            }
          />
          <div>
            <b>{e.guardian}</b>
            <small>
              {e.student} · {classLabel(e.grade)}
            </small>
          </div>
        </div>
        <div className="flex">
          {editable && (
            <>
              <Button variant="secondary" onClick={() => edit({ kind: 'contact', key: person.id })}>
                <SquarePen size={15} />
                Edit contact
              </Button>
              <Button variant="secondary" onClick={() => edit({ kind: 'task', lead })}>
                <Plus size={14} /> Task
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="thread-meta">
        {person.phone && <span>+91 {person.phone}</span>}
        <span>{person.email || 'No email'}</span>
        <span>{operator(data, person.owner)}</span>
        <span className={deadline(person).startsWith('Overdue') ? 'late' : ''}>
          {deadline(person)}
        </span>
      </div>
      <div className="tabs convo-tabs" role="group" aria-label="Communication and activity">
        {editable ? (
          channels.map((ch) => {
            const Icon = { Email: Mail, WhatsApp: MessageCircle, Call: Phone, Note: NotebookText }[
              ch
            ]
            return (
              <button
                key={ch}
                type="button"
                aria-pressed={!activity && composer.channel === ch}
                onClick={() => (composer.channel === ch ? setActivity(false) : composer.swap(ch))}
              >
                <Icon size={15} />
                {ch}
              </button>
            )
          })
        ) : (
          <button aria-pressed={!activity} onClick={() => setActivity(false)}>
            Conversation
          </button>
        )}
        <button aria-pressed={activity} onClick={() => setActivity(true)}>
          <History size={15} />
          Activity
        </button>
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
                  admin={data.permissions.crmAdmin}
                />
              ))}
          </>
        )}
      </div>
      {activityError && <div role="alert">{activityError}</div>}
      {editable && !activity && <Composer model={composer} />}
    </div>
  )
}
