'use client'
import type { Enquiry } from '@campus/contracts'
import { useState } from 'react'
import { Thread } from './inbox/Thread'
import { CallPopup } from './inbox/CallPopup'
import { pretty } from '@campus/workspace/lib/format'
import { useSearchParams } from 'next/navigation'
import { Button } from '@campus/ui'
import { RecordsPage } from '@campus/workspace/features/records/RecordsPage'
import { Editor } from '@campus/workspace/features/admissions/EnquiryEditor'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { CRMEditor } from './editor/CRMEditor'
import { useCRM } from './useCRM'
import { price } from './format'
import { StageBadge } from '@campus/workspace/features/admissions/EnquiryDetails'

export function LeadWorkspace({ section }: { section: 'Leads' | 'Follow-ups' }) {
  const params = useSearchParams()
  const lead = params.get('lead')
  if (!lead)
    return (
      <RecordsPage
        section={section}
        onOpen={(id) => {
          window.history.pushState(null, '', '?lead=' + id)
          window.scrollTo(0, 0)
        }}
      />
    )
  return <LeadRecord key={lead} lead={lead} section={section} />
}

function LeadRecord({ lead, section }: { lead: string; section: string }) {
  const { open } = useWorkspace()
  const [editing, setEditing] = useState<Enquiry>()
  const {
    data,
    crm,
    token,
    owner,
    edit,
    modal,
    setModal,
    send,
    refresh,
    notice,
    call,
    inbound,
    write,
  } = useCRM('Inbox')
  const e = data.enquiries.find((x) => x.id === lead),
    person = crm.contacts.find((x) => x.lead === lead)
  const close = () => window.history.replaceState(null, '', window.location.pathname)
  const back = (
    <button className="text-action" onClick={close}>
      ← Back to {section}
    </button>
  )
  if (!e || !person)
    return (
      <>
        {back}
        <p role="alert">Lead unavailable for this account.</p>
      </>
    )
  const deals = crm.deals.filter((x) => x.lead === lead),
    tasks = crm.tasks.filter((x) => x.lead === lead)
  const admitted = e.stage === 'Admitted'
  const pending = !admitted && deals.some((d) => d.stage === 'Won')
  const profile = e.profile
  const fields = [
    ['Class', 'Class ' + e.grade],
    ['Owner', owner(person.owner)],
    ['Source', e.source],
    ['Follow-up', e.followUp && pretty(e.followUp, true)],
    ['Temperature', profile?.temperature],
    ['Academic year', profile?.academicYear],
    ['Birth date', profile?.birthDate && pretty(profile.birthDate, true)],
    ['Previous school', profile?.previousSchool],
    ['Interests', profile?.interests],
    ['Relationship', profile?.relationship],
    ['Alternate phone', profile?.alternatePhone],
    ['City', profile?.city],
    ['Address', profile?.address],
    ['Campaign', profile?.campaign],
    ['WhatsApp', person.opted ? 'Opted in' : 'No opt-in'],
    ['Recording', person.consent ? 'Allowed' : 'No consent'],
  ]
  return (
    <section className="crm lead-profile">
      {back}
      <header className="heading">
        <div className="lead-title">
          <h1>{e.student}</h1>
          <StageBadge stage={e.stage} />
        </div>
        <div className="lead-actions">
          {write && !admitted && (
            <Button variant="secondary" onClick={() => setEditing(e)}>
              Edit lead
            </Button>
          )}
          {write && !admitted && !deals.length && (
            <Button onClick={() => setModal({ kind: 'deal', lead })}>Convert to deal</Button>
          )}
          {write && pending && <Button onClick={() => setEditing(e)}>Review admission</Button>}
          {admitted && data.permissions.roster && (
            <Button onClick={() => open('Students')}>View students</Button>
          )}
        </div>
      </header>
      {pending && (
        <p className="crm-hint">
          Awaiting admission. Review the details and select Admitted under Stage to confirm.
        </p>
      )}
      <div className="lead-layout">
        <div className="panel lead-conversation">
          <Thread {...{ lead, data, token, send, edit: setModal }} />
        </div>
        <div className="lead-links">
          {deals.length > 0 && (
            <section className="panel">
              <h3>{deals.length === 1 ? 'Deal' : 'Deals'}</h3>
              {deals.map((d) => (
                <div className="linked-deal" key={d.id}>
                  <strong>
                    {d.title} · {price(d.amount)}
                  </strong>
                  <div className="flex">
                    <span className="badge s1">{d.stage}</span>
                    <small>{d.probability}%</small>
                    {edit({ kind: 'deal', key: d.id }, 'Edit deal')}
                  </div>
                  {d.reason && <small>{d.reason}</small>}
                </div>
              ))}
            </section>
          )}
          <section className="panel">
            <h3>Lead details</h3>
            <dl>
              {fields.map(
                ([label, value]) =>
                  value && (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
          </section>
          <section className="panel">
            <h3>Tasks</h3>
            {!tasks.length && <small>No tasks yet</small>}
            {tasks.map((t) => (
              <div key={t.id}>
                {t.title} · {t.done ? 'Completed' : pretty(t.due)}{' '}
                {edit({ kind: 'task', key: t.id })}
              </div>
            ))}
            {edit({ kind: 'task', lead }, 'Add task')}
          </section>
        </div>
      </div>
      {editing && (
        <Editor
          entry={editing}
          token={token}
          close={() => setEditing(undefined)}
          done={async () => {
            await refresh()
            setEditing(undefined)
          }}
        />
      )}
      {modal && (
        <CRMEditor data={data} modal={modal} close={() => setModal(undefined)} send={send} />
      )}
      {call && <CallPopup key={call.id} item={call} data={data} send={send} />}
      {inbound && (
        <a className="toast" href={'/admissions?lead=' + inbound.lead}>
          Incoming call · {data.enquiries.find((x) => x.id === inbound.lead)?.student}
        </a>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </section>
  )
}
