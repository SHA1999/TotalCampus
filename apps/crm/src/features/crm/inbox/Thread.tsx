import { useEffect, useMemo, useState, useRef } from 'react'
import dynamic from 'next/dynamic'
import { Plus, Phone, MessageCircle, SquarePen, Mail, NotebookText, History } from 'lucide-react'
import { classLabel, type LeadEvent } from '@campus/contracts'
import { Button, useConfirmation } from '@campus/ui'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { stamp, operator, firstReply, replyLate, isNewEmail } from '../format'
import { Props } from './types'
import { FileItem } from './FileItem'
import { Recording } from './Recording'
import { Composer } from './Composer'
import { useComposer } from './useComposer'
import { MailBody } from './MailBody'
import { ReplyLink } from './ReplyLink'
import { askedIn } from '../replies/enquiry'
import { EnquiryStrip } from '../replies/EnquiryStrip'
import type { ReplyKind } from '../replies/useReply'

const ReplyDialog = dynamic(() => import('../replies/ReplyDialog').then((m) => m.ReplyDialog), {
  loading: LoadingOverlay,
})
const isClosed = (stage: string) => stage === 'Admitted' || stage === 'Lost'

export function Thread({
  data,
  token,
  send,
  edit,
  lead,
  initial,
}: { lead: string; initial?: 'Call' } & Props) {
  const { crm } = data
  const { open, refresh } = useWorkspace()
  const { ask, confirmation } = useConfirmation()
  const e = data.enquiries.find((x) => x.id === lead)!
  const person = crm.contacts.find((c) => c.lead === lead)!
  const history = crm.log
    .filter((l) => l.lead === lead)
    .slice()
    .reverse()
  const [events, setEvents] = useState<LeadEvent[]>([])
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
  // An email counts as opened once the conversation has been on the screen of someone who can answer it.
  const unopened = history
    .filter(isNewEmail)
    .map((i) => i.id)
    .join()
  useEffect(() => {
    const el = bottom.current
    if (!el || !unopened || !editable || activity) return
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        watch.disconnect()
        void request('crm', token, { action: 'seen', lead })
          .then(refresh)
          .catch(() => undefined)
      },
      { threshold: 0.3 },
    )
    watch.observe(el)
    return () => watch.disconnect()
    // refresh is new on every render.
  }, [unopened, editable, activity, lead, token])
  const waiting = !!firstReply(person, e.stage) && !person.responded
  async function markReplied() {
    if (
      !(await ask({
        title: 'Mark as replied?',
        description:
          'Use this when you have already phoned, messaged or met ' +
          e.guardian +
          ' outside the CRM. It cannot be undone.',
        action: 'Mark as replied',
      }))
    )
      return
    setError('')
    try {
      await send({ action: 'replied', lead }, 'First reply recorded')
    } catch (err) {
      setError((err as Error).message)
    }
  }
  const asked = useMemo(() => askedIn(crm, lead), [crm, lead])
  const [replying, setReplying] = useState<ReplyKind>()
  // Replies go out as email, so they need an address and a mailbox that is set up.
  const reply = composer.email && person.email ? (kind: ReplyKind) => setReplying(kind) : undefined
  const unanswered =
    reply && asked && !asked.answered && asked.topics.length > 0 && !isClosed(e.stage)
  const onlyNotes = composer.channels.length === 1
  return (
    <div className="thread">
      {confirmation}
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
        {firstReply(person, e.stage) && (
          <span className={replyLate(person, e.stage) ? 'late' : ''}>
            {firstReply(person, e.stage)}
          </span>
        )}
        {editable && waiting && (
          <button type="button" className="text-action" onClick={markReplied}>
            Mark as replied
          </button>
        )}
      </div>
      <div className="tabs convo-tabs" role="group" aria-label="Communication and activity">
        {editable ? (
          composer.channels.map((ch) => {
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
                <small>
                  {x.actor ?? 'Automatic'} · {stamp(x.created)}
                </small>
              </div>
            ))}
            {!events.length && <p className="blank">No processed activity yet.</p>}
          </>
        ) : (
          <>
            {e.note && (
              <div className="bubble Note">
                <div className="flex">
                  <b>Lead note</b>
                  <small>{stamp(e.noteAt ?? e.created)}</small>
                </div>
                <p>{e.note}</p>
                {e.noteAt && <small>{e.noteBy ? 'By ' + e.noteBy : 'Added automatically'}</small>}
              </div>
            )}
            {history.length === 0 && !e.note && (
              <div className="blank">
                <MessageCircle size={24} />
                <b>No messages yet</b>
                <span>
                  {onlyNotes
                    ? 'Notes about this family appear here.'
                    : 'Messages, calls and notes with this family appear here.'}
                </span>
              </div>
            )}
            {history.map((item) => (
              <div className={'bubble ' + item.direction + ' ' + item.channel} key={item.id}>
                <div className="flex">
                  <b>{item.channel === 'Note' ? 'Internal note' : item.provider}</b>
                  <small>
                    {item.channel === 'Note' ? '' : item.direction + ' · '}
                    {stamp(item.created)}
                  </small>
                </div>
                {item.subject && item.channel !== 'Call' && <strong>{item.subject}</strong>}
                {item.channel === 'Email' && item.direction === 'Inbound' ? (
                  <MailBody body={item.body} subject={item.subject} />
                ) : (
                  <p>{item.body}</p>
                )}
                <small className={item.status === 'Failed' ? 'late' : ''}>
                  {item.status === 'Failed' ? 'Not delivered' : item.status}
                  {item.channel === 'Call' ? ' · ' + item.seconds + 's' : ''} ·{' '}
                  {item.direction === 'Inbound' ? 'From ' + e.guardian : operator(data, item.actor)}
                </small>
                {item.applyLink && editable && <ReplyLink item={item} token={token} />}
                {item.detail && <p role="note">{item.detail}</p>}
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
      {onlyNotes && data.permissions.crmAdmin && !activity && (
        <p className="channel-hint">
          Email, WhatsApp and calls appear here once they are set up.{' '}
          <button className="text-action" onClick={() => open('CRM settings')}>
            Set up channels
          </button>
        </p>
      )}
      {activityError && <div role="alert">{activityError}</div>}
      {editable && !activity && unanswered && (
        <EnquiryStrip
          guardian={e.guardian}
          asked={asked}
          grade={e.grade ?? asked.grade ?? null}
          prepare={() => reply('answer')}
        />
      )}
      {editable && !activity && <Composer model={composer} reply={reply} />}
      {replying && (
        <ReplyDialog
          {...{ data, lead, asked, token, send, edit }}
          kind={replying}
          close={() => setReplying(undefined)}
        />
      )}
    </div>
  )
}
