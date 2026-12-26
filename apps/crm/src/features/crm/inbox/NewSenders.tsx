import { useEffect, useRef, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Button } from '@campus/ui'
import { type UnknownMail } from '@campus/contracts'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { request } from '@campus/api-client'
import { useReport } from '@campus/workspace/features/forms/shared'
import { contains, stamp } from '../format'
import type { CRMModel } from '../useCRM'
import { MailBody } from './MailBody'

const thanked = ({ status, detail }: { status: string; detail: string }) =>
  status === 'Sent'
    ? 'Thank-you email sent'
    : status === 'Queued' || status === 'Sending'
      ? 'Thank-you email is on its way'
      : [status === 'Failed' ? 'Thank-you email not delivered.' : 'Thank-you email.', detail]
          .filter(Boolean)
          .join(' ')

// Email from people who are not leads yet. Adding one opens their conversation.
export function NewSenders({ model }: { model: CRMModel }) {
  const { crm, token, refresh, write, query, busy, send, setFailure, setFocus, setTab, group } =
    model
  const { data, error, reload } = useReport<UnknownMail>('crm/mail')
  const [added, setAdded] = useState('')
  // More mail came in while this list was open.
  const count = useRef(crm.newSenders)
  useEffect(() => {
    if (crm.newSenders > count.current) void reload()
    count.current = crm.newSenders
  }, [crm.newSenders, reload])
  // Everything listed here now counts as opened. The mark stays on this screen until the list loads again.
  const unopened = data?.mail
    .filter((m) => !m.seen)
    .map((m) => m.id)
    .join()
  useEffect(() => {
    if (!unopened || !write) return
    const opened = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', opened)
      void request('crm', token, { action: 'seen', mail: unopened.split(',') })
        .then(refresh)
        .catch(() => undefined)
    }
    document.addEventListener('visibilitychange', opened)
    opened()
    return () => document.removeEventListener('visibilitychange', opened)
    // refresh is new on every render.
  }, [unopened, write, token])
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    )
  if (!data) return <LoadingPanel label="emails" />
  const decide = async (id: string, action: 'mailLead' | 'dismissMail', lead?: string) => {
    try {
      setAdded(id)
      let opened = ''
      await send(
        action === 'mailLead' ? { action, id, lead } : { action, id },
        (result) => {
          opened = (result as { id?: string }).id ?? ''
          return action === 'mailLead'
            ? lead
              ? 'Email added to the lead'
              : 'Lead added'
            : 'Sender dismissed'
        },
        reload,
      )
      if (opened) {
        setFocus(opened)
        setTab('All')
      }
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setAdded('')
    }
  }
  return (
    <>
      {data.checks.map((c) => (
        <p key={c.provider} className={'crm-hint' + (c.problem ? ' late' : '')} role="status">
          {c.problem ||
            `${c.provider} is checked every two minutes. Last checked ${stamp(c.checked)}.`}
        </p>
      ))}
      {group(
        data.mail
          .filter((m) => contains([m.name, m.sender, m.subject, m.body].join(' '), query))
          .map((m) => (
            <article className="entry waiting-message" key={m.id}>
              <div className="cell">
                <b>{m.subject || 'No subject'}</b>
                {!m.seen && <span className="new-email">New</span>}
                <small>{[m.name, m.sender, stamp(m.received)].filter(Boolean).join(' · ')}</small>
                <MailBody body={m.body} subject={m.subject} most={400} />
                {m.thanks && (
                  <small className={m.thanks.status === 'Failed' ? 'late' : ''}>
                    {thanked(m.thanks)}
                  </small>
                )}
              </div>
              {write && (
                <div className="flex">
                  <button
                    className="text-action"
                    disabled={busy}
                    aria-label={'Dismiss · ' + m.sender}
                    onClick={() => void decide(m.id, 'dismissMail')}
                  >
                    {m.leads.length > 1 ? 'Dismiss' : 'Dismiss sender'}
                  </button>
                  {m.leads.length > 1 ? (
                    m.leads.map((l) => (
                      <Button
                        key={l.id}
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void decide(m.id, 'mailLead', l.id)}
                      >
                        For {l.student}
                      </Button>
                    ))
                  ) : (
                    <Button
                      disabled={busy}
                      aria-label={'Add as lead · ' + m.sender}
                      onClick={() => void decide(m.id, 'mailLead')}
                    >
                      <UserPlus size={15} />
                      {added === m.id ? 'Saving…' : 'Add as lead'}
                    </Button>
                  )}
                </div>
              )}
            </article>
          )),
        'No emails from new senders.',
      )}
      {data.automatic > 0 && (
        <p className="crm-hint">
          {data.automatic} newsletters and automatic emails were left out in the last 30 days.
        </p>
      )}
    </>
  )
}
