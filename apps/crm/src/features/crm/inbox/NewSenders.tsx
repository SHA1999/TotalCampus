import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Button } from '@campus/ui'
import { type UnknownMail } from '@campus/contracts'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { contains, stamp } from '../format'
import type { CRMModel } from '../useCRM'
import { MailBody } from './MailBody'

// Email from people who are not leads yet. Adding one opens their conversation.
export function NewSenders({ model }: { model: CRMModel }) {
  const { write, query, busy, send, setFailure, setFocus, setTab, group } = model
  const { data, error, reload } = useReport<UnknownMail>('crm/mail')
  const [added, setAdded] = useState('')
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
                <small>{[m.name, m.sender, stamp(m.received)].filter(Boolean).join(' · ')}</small>
                <MailBody body={m.body} subject={m.subject} most={400} />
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
