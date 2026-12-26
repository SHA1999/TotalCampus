'use client'
import { classLabel, type Enquiry } from '@campus/contracts'
import { useState } from 'react'
import { Thread } from './inbox/Thread'
import { CallPopup } from './inbox/CallPopup'
import { academicLabel, pretty } from '@campus/workspace/lib/format'
import { useSearchParams } from 'next/navigation'
import { Button, useConfirmation, Working } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { RecordsPage } from '@campus/workspace/features/records/RecordsPage'
import { Editor } from '@campus/workspace/features/admissions/EnquiryEditor'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { request } from '@campus/api-client'
import { CRMEditor } from './editor/CRMEditor'
import { useCRM } from './useCRM'
import { firstReply, openChannels, price, replyLate } from './format'
import { StageBadge } from '@campus/workspace/features/admissions/EnquiryDetails'
import { leadScore } from './score'
import { stamp } from './format'
import { LeadTools } from '../leads/LeadTools'

export function LeadWorkspace({ section }: { section: 'Leads' | 'Follow-ups' }) {
  const params = useSearchParams()
  const lead = params.get('lead')
  if (!lead) return <LeadList section={section} />
  return <LeadRecord key={lead} lead={lead} section={section} />
}

// The lead table, with stage, owner and message actions for ticked leads.
function LeadList({ section }: { section: 'Leads' | 'Follow-ups' }) {
  const [first, setFirst] = useState('')
  // Loads the ticked lead, so the forms can name it.
  const { data, modal, setModal, send, notice, write } = useCRM('Inbox', false, first)
  const [clear, setClear] = useState<() => void>()
  const manager =
    data.permissions.crmAdmin ||
    data.crm.team.some((t) => t.login === data.crm.login && t.profiles?.includes('CRM Manager'))
  const messages = openChannels(data.crm).some((c) => c === 'Email' || c === 'WhatsApp')
  return (
    <>
      <RecordsPage
        section={section}
        onOpen={(id) => {
          window.history.pushState(null, '', '?lead=' + id)
          window.scrollTo(0, 0)
        }}
        tools={
          section === 'Leads' ? (model, ids) => <LeadTools model={model} ids={ids} /> : undefined
        }
        bulk={
          write
            ? (leads, done) => (
                <>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setClear(() => done)
                      setFirst(leads[0])
                      setModal({ kind: 'bulkStage', leads })
                    }}
                  >
                    Change stage
                  </Button>
                  {manager && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setClear(() => done)
                        setFirst(leads[0])
                        setModal({ kind: 'reassign', leads })
                      }}
                    >
                      Change owner
                    </Button>
                  )}
                  {messages && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setClear(() => done)
                        setFirst(leads[0])
                        setModal({ kind: 'broadcast', leads })
                      }}
                    >
                      Send message
                    </Button>
                  )}
                </>
              )
            : undefined
        }
      />
      {modal && (
        <CRMEditor
          data={data}
          modal={modal}
          close={() => setModal(undefined)}
          send={async (cmd, msg) => {
            const ok = await send(cmd, msg)
            if (ok) clear?.()
            return ok
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  )
}

function LeadRecord({ lead, section }: { lead: string; section: string }) {
  const { open } = useWorkspace()
  const branches = useBranches()
  const [editing, setEditing] = useState<Enquiry>()
  const { ask, confirmation } = useConfirmation()
  const [winning, setWinning] = useState(false)
  const [winError, setWinError] = useState('')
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
    action,
    failure,
    busy,
    opened,
    loadError,
  } = useCRM('Inbox', false, lead)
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
        {opened || loadError ? (
          <p role="alert">{loadError || 'Lead unavailable for this account.'}</p>
        ) : (
          <LoadingPanel />
        )}
      </>
    )
  const deals = crm.deals.filter((x) => x.lead === lead),
    tasks = crm.tasks.filter((x) => x.lead === lead)
  const admitted = e.stage === 'Admitted'
  const won = deals.some((d) => d.stage === 'Won')
  // An admission case is under way. It can start before the deal is won, from the link in a reply.
  const pending = !admitted && (won || !!e.caseOpen)
  // Win opens the admission case; the student is created there, never from Edit lead.
  const win = async () => {
    const yes = await ask({
      title: `Win ${e.student}?`,
      description:
        'This marks the deal as won and opens the admission case, where the form, documents and fee are collected. No student is created yet.',
      action: 'Mark as won',
    })
    if (!yes) return
    setWinning(true)
    setWinError('')
    try {
      await request('onboarding/start', token, { lead })
      await refresh()
    } catch (err) {
      setWinError((err as Error).message)
    } finally {
      setWinning(false)
    }
  }
  const caseLink = '/admissions/onboarding?case=' + lead
  const profile = e.profile
  const history = crm.assignments.filter((x) => x.lead === lead)
  const visits = crm.visits.filter((x) => x.lead === lead)
  const runs = crm.runs.filter((x) => x.lead === lead)
  const score = leadScore(e, data)
  const manager =
    data.permissions.crmAdmin ||
    crm.team.some((t) => t.login === crm.login && t.profiles?.includes('CRM Manager'))
  const closed = admitted || e.stage === 'Lost'
  const reply = firstReply(person, e.stage)
  // What is still missing on an open lead, with the place to fill it in.
  const steps: [string, () => void][] = []
  if (write && !closed && !pending) {
    if (!e.followUp) steps.push(['Set a follow-up date', () => setEditing(e)])
    if (/^(child of |name not given)/i.test(e.student))
      steps.push(['Add the child’s name', () => setEditing(e)])
    if (!e.phone) steps.push(['Add a mobile number', () => setEditing(e)])
    if (!person.email) steps.push(['Add an email address', () => setEditing(e)])
    if ((profile?.temperature ?? 'Unrated') === 'Unrated')
      steps.push(['Rate the lead as hot, warm or cold', () => setEditing(e)])
    if (!visits.length)
      steps.push(['Invite the family for a visit', () => setModal({ kind: 'visit', lead })])
  }
  const fields = [
    ['Lost because', e.stage === 'Lost' ? e.lostReason : ''],
    ['Class', classLabel(e.grade)],
    ['Branch', branches.several ? branches.name(e.branchId) : ''],
    ['Source', e.source],
    [
      'First reply',
      reply && reply.replace('First reply ', '').replace(/^./, (c) => c.toUpperCase()),
    ],
    ['Follow-up', e.followUp ? pretty(e.followUp, true) : closed ? '' : 'Not set'],
    ['Temperature', profile?.temperature],
    [
      'Academic year',
      // Leads keep the year as staff typed it. A bare year reads as the school year it starts.
      /^\d{4}$/.test(profile?.academicYear ?? '')
        ? academicLabel(Number(profile?.academicYear))
        : profile?.academicYear,
    ],
    ['Birth date', profile?.birthDate && pretty(profile.birthDate, true)],
    ['Previous school', profile?.previousSchool],
    ['Interests', profile?.interests],
    ['Relationship', profile?.relationship],
    ['Alternate phone', profile?.alternatePhone],
    ['City', profile?.city],
    ['Address', profile?.address],
    ['Campaign', profile?.campaign],
    ['Came from', [e.utmSource, e.utmMedium].filter(Boolean).join(' · ')],
    [
      'Referred by',
      e.referredBy
        ? e.referredBy +
          (e.referralReward && e.referralReward !== 'None'
            ? ' · reward ' + e.referralReward.toLowerCase()
            : '')
        : '',
    ],
    ['WhatsApp', person.opted ? 'Opted in' : 'No opt-in'],
    ['Recording', person.consent ? 'Allowed' : 'No consent'],
  ]
  return (
    <section className="crm lead-profile">
      {back}
      <header className="heading">
        <div className="lead-title">
          <EditablePhoto
            name={e.student}
            who={'lead:' + e.id}
            edit={write && (!admitted || data.permissions.manageAcademics)}
          />
          <h1>{e.student}</h1>
          <StageBadge stage={e.stage} won={pending && won} />
        </div>
        <div className="lead-actions">
          {write && !admitted && (
            <Button variant="secondary" onClick={() => setEditing(e)}>
              Edit lead
            </Button>
          )}
          {write && !admitted && !pending && !deals.length && (
            <Button variant="secondary" onClick={() => setModal({ kind: 'deal', lead })}>
              Convert to deal
            </Button>
          )}
          {write && !admitted && !pending && e.stage !== 'Lost' && (
            <Button disabled={winning} onClick={() => void win()}>
              {winning ? <Working>Winning…</Working> : 'Win'}
            </Button>
          )}
          {pending && (
            <Button onClick={() => window.location.assign(caseLink)}>Open admission case</Button>
          )}
          {admitted && deals.some((d) => d.stage === 'Won') && (
            <Button variant="secondary" onClick={() => window.location.assign(caseLink)}>
              Admission case
            </Button>
          )}
          {admitted && data.permissions.roster && (
            <Button onClick={() => open('Students')}>View students</Button>
          )}
        </div>
      </header>
      {failure && <div role="alert">{failure}</div>}
      {confirmation}
      {winError && <div role="alert">{winError}</div>}
      {pending && (
        <p className="crm-hint">
          {won
            ? 'Won. The admission case collects the form, documents and fee, then creates the student.'
            : 'The family is applying online. Check the form and documents in the admission case and approve them there.'}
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
          {steps.length > 0 && (
            <section className="panel">
              <h3>Next steps</h3>
              {replyLate(person, e.stage) && <small className="late">{reply}</small>}
              {steps.map(([label, act]) => (
                <button key={label} className="text-action" onClick={act}>
                  {label}
                </button>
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
          {score && (
            <section className="panel">
              <h3>
                Lead score · {score.score} ({score.label})
              </h3>
              <small className="assignment-line">{score.start} · Every lead starts here</small>
              {score.reasons.map(([why, points]) => (
                <small key={why} className="assignment-line">
                  {points > 0 ? '+' : ''}
                  {points} · {why}
                </small>
              ))}
              <small className="muted">
                How likely the family is to join, out of 100. From 40 is Possible, from 70 is
                Likely.
              </small>
            </section>
          )}
          <section className="panel">
            <h3>Visits</h3>
            {!visits.length && <small>No visits booked</small>}
            {visits.map((v) => (
              <div key={v.id} className="flex">
                <span>
                  {v.kind} · {stamp(v.starts)} · {owner(v.host)}
                </span>
                <span
                  className={
                    'badge ' +
                    (v.status === 'Attended' ? 's4' : v.status === 'Scheduled' ? 's1' : 's3')
                  }
                >
                  {v.status}
                </span>
                {!admitted && edit({ kind: 'visit', key: v.id }, 'Update')}
              </div>
            ))}
            {!admitted && e.stage !== 'Lost' && edit({ kind: 'visit', lead }, 'Book visit')}
          </section>
          {runs.length > 0 && (
            <section className="panel">
              <h3>Sequences</h3>
              {runs.map((r) => {
                const s = crm.sequences.find((x) => x.id === r.sequence)
                return (
                  <small key={r.id} className="assignment-line">
                    {s?.name ?? 'Removed sequence'} ·{' '}
                    {r.status === 'Active'
                      ? 'step ' +
                        (r.step + 1) +
                        ' of ' +
                        (s?.steps.length ?? '?') +
                        ' on ' +
                        stamp(r.due)
                      : r.status.toLowerCase() + (r.reason ? ' · ' + r.reason : '')}
                  </small>
                )
              })}
              {write && runs.some((r) => r.status === 'Active') && (
                <button
                  className="text-action"
                  disabled={busy}
                  onClick={() => action({ action: 'stopSequence', lead }, 'Sequence stopped')}
                >
                  Stop sequence
                </button>
              )}
            </section>
          )}
          {e.referralReward === 'Due' && manager && (
            <section className="panel">
              <h3>Referral reward</h3>
              <small>Owed to {e.referredBy} now that the family has joined.</small>
              <button
                className="text-action"
                disabled={busy}
                onClick={() => action({ action: 'referralPaid', lead }, 'Reward recorded')}
              >
                Mark reward given
              </button>
            </section>
          )}
          <section className="panel">
            <h3>Owner</h3>
            <div className="flex">
              <b>{owner(person.owner)}</b>
              {!admitted && edit({ kind: 'reassign', lead }, 'Change owner')}
            </div>
            {history.slice(0, 5).map((h) => (
              <small key={h.id} className="assignment-line">
                {pretty(h.created.slice(0, 10), true)} · {owner(h.owner)} ·{' '}
                {h.reason === 'Rule'
                  ? 'rule “' + h.rule + '”'
                  : h.reason === 'Family'
                    ? 'same family'
                    : h.reason === 'Default'
                      ? 'no rule matched'
                      : h.reason.toLowerCase()}
                {h.note ? ' · ' + h.note : ''}
              </small>
            ))}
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
          close={(stale) => {
            setEditing(undefined)
            if (stale) void refresh()
          }}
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
