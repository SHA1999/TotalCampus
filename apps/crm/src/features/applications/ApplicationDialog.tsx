'use client'
import { useCallback, useEffect, useState } from 'react'
import {
  classTitle,
  type ApplicationCommand,
  type ApplicationDesk,
  type ApplicationDetail,
} from '@campus/contracts'
import { Button, DatePicker, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import { ApplicationBadge } from './ApplicationBadge'

type Step = ApplicationCommand['action']
const labels: Record<Step, string> = {
  slot: 'Book an interview or test',
  fee: 'Record the application fee',
  assess: 'Add assessment notes',
  offer: 'Offer a place',
  waitlist: 'Move to the waitlist',
  reject: 'Do not offer a place',
  answer: 'Record the family’s answer',
  admit: 'Start the admission case',
}
// Which steps each status allows. The server checks the same rules.
const stepsFor = (a: ApplicationDetail): Step[] => {
  const fee: Step[] = a.feeStatus === 'Not required' ? [] : ['fee']
  switch (a.status) {
    case 'Submitted':
    case 'Interview':
      return ['slot', ...fee, 'assess', 'offer', 'waitlist', 'reject', 'answer']
    case 'Waitlisted':
      return ['offer', 'slot', ...fee, 'assess', 'reject', 'answer']
    case 'Offered':
      return ['answer', ...fee, 'assess']
    case 'Accepted':
      return ['admit', ...fee, 'answer']
    default:
      return []
  }
}

export function ApplicationDialog({
  id,
  desk,
  close,
  changed,
}: {
  id: string
  desk: ApplicationDesk
  close: () => void
  changed: (message: string) => void
}) {
  const { token } = useWorkspace()
  const { several, name: branchName } = useBranches()
  const [app, setApp] = useState<ApplicationDetail>()
  const [step, setStep] = useState<Step>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const detail = await request<ApplicationDetail>('applications/' + id, token)
      setApp(detail)
      setStep(desk.canWrite ? stepsFor(detail)[0] : undefined)
    } catch (err) {
      setError((err as Error).message)
    }
  }, [id, token, desk.canWrite])
  useEffect(() => {
    void load()
  }, [load])

  const steps = app && desk.canWrite ? stepsFor(app) : []
  const slots = desk.slots.filter(
    (s) =>
      s.active &&
      s.starts.slice(0, 10) >= desk.today &&
      (s.booked < s.capacity || s.id === app?.slotId),
  )
  return (
    <Dialog size="large" title={app ? app.student : 'Application'} close={() => !saving && close()}>
      {!app ? (
        error ? (
          <div role="alert">{error}</div>
        ) : (
          <LoadingPanel label="application" />
        )
      ) : (
        <div className="application record-split">
          <div>
            <div className="application-summary">
              <ApplicationBadge status={app.status} />
              <span>
                {app.reference} · {classTitle(app.grade)}
                {several && ` · ${branchName(app.branchId)}`} · received {pretty(app.created, true)}
              </span>
            </div>
            <dl className="application-facts">
              <dt>Date of birth</dt>
              <dd>{pretty(app.birthDate, true)}</dd>
              <dt>{app.relationship}</dt>
              <dd>
                {app.guardian}, {app.phone}
                {app.email && `, ${app.email}`}
              </dd>
              {app.address && (
                <>
                  <dt>Address</dt>
                  <dd>{app.address}</dd>
                </>
              )}
              {app.previousSchool && (
                <>
                  <dt>Previous school</dt>
                  <dd>{app.previousSchool}</dd>
                </>
              )}
              <dt>Application fee</dt>
              <dd>
                {app.feeStatus}
                {app.feeReference && ` (${app.feeReference})`}
              </dd>
              {app.slotId && (
                <>
                  <dt>Interview</dt>
                  <dd>
                    {(() => {
                      const s = desk.slots.find((x) => x.id === app.slotId)
                      return s
                        ? `${s.kind}, ${s.starts.replace('T', ' at ')}, ${s.place}`
                        : 'Booked'
                    })()}
                  </dd>
                </>
              )}
              {app.offerExpires && (
                <>
                  <dt>Offer open until</dt>
                  <dd>{pretty(app.offerExpires, true)}</dd>
                </>
              )}
              {app.waitlist && (
                <>
                  <dt>Waitlist</dt>
                  <dd>Position {app.waitlist}</dd>
                </>
              )}
              <dt>Documents</dt>
              <dd>
                {app.documents.length
                  ? app.documents.map((d) => `${d.kind}: ${d.name}`).join(', ')
                  : 'None listed'}
              </dd>
              {app.note && (
                <>
                  <dt>Family’s note</dt>
                  <dd>{app.note}</dd>
                </>
              )}
              {app.assessment && (
                <>
                  <dt>Assessment</dt>
                  <dd>{app.assessment}</dd>
                </>
              )}
            </dl>
            {app.matches.length > 0 && (
              <div className="application-matches" role="note">
                <strong>Possible earlier record</strong>
                {app.matches.map((m) => (
                  <p key={m.studentId}>
                    {m.name}, {m.admissionNo}
                    {m.grade && `, last in ${classTitle(m.grade)}`}
                    {m.leftOn ? `, left on ${pretty(m.leftOn, true)}` : ', still enrolled'} ·
                    matched by {m.reason.toLowerCase()}
                  </p>
                ))}
              </div>
            )}
          </div>
          <div className="record-step">
            {steps.length > 0 && step && (
              <Form
                className="application-step"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (saving) return
                  const form = new FormData(event.currentTarget)
                  const text = (name: string) => String(form.get(name) ?? '').trim()
                  const base = { version: app.version }
                  const body: ApplicationCommand =
                    step === 'slot'
                      ? { ...base, action: 'slot', slotId: text('slotId') || null }
                      : step === 'fee'
                        ? {
                            ...base,
                            action: 'fee',
                            feeStatus: text('feeStatus') as 'Paid' | 'Waived' | 'Due',
                            reference: text('reference'),
                          }
                        : step === 'assess'
                          ? { ...base, action: 'assess', assessment: text('assessment') }
                          : step === 'offer'
                            ? { ...base, action: 'offer', expires: text('expires') }
                            : step === 'reject'
                              ? { ...base, action: 'reject', reason: text('reason') }
                              : step === 'answer'
                                ? {
                                    ...base,
                                    action: 'answer',
                                    answer: text('answer') as 'Accepted' | 'Declined' | 'Withdrawn',
                                  }
                                : { ...base, action: step }
                  setSaving(true)
                  setError('')
                  try {
                    await request('applications/' + id, token, body)
                    changed(
                      step === 'admit'
                        ? `Admission case opened for ${app.student}`
                        : 'Application updated',
                    )
                    await load()
                  } catch (err) {
                    setError((err as Error).message)
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                <fieldset disabled={saving}>
                  <div className="grid finance-grid">
                    <label className="full">
                      Next step
                      <Select
                        label="Next step"
                        value={step}
                        options={steps.map((s) => ({ value: s, label: labels[s] }))}
                        onChange={(value) => {
                          setStep(value as Step)
                          setError('')
                        }}
                      />
                    </label>
                    {step === 'slot' && (
                      <label className="full">
                        Slot
                        <Select
                          name="slotId"
                          label="Slot"
                          defaultValue={app.slotId ?? slots[0]?.id ?? ''}
                          options={[
                            ...slots.map((s) => ({
                              value: s.id,
                              label: `${s.kind}, ${s.starts.replace('T', ' at ')}, ${s.place} (${s.booked}/${s.capacity})`,
                            })),
                            ...(app.slotId ? [{ value: '', label: 'Clear the booking' }] : []),
                          ]}
                        />
                        {!slots.length && <small>Add a slot under Interview slots first.</small>}
                      </label>
                    )}
                    {step === 'fee' && (
                      <>
                        <label>
                          Fee
                          <Select
                            name="feeStatus"
                            label="Fee"
                            options={['Paid', 'Waived', 'Due']}
                            defaultValue={app.feeStatus === 'Due' ? 'Paid' : app.feeStatus}
                          />
                        </label>
                        <label>
                          Receipt or payment reference
                          <input name="reference" maxLength={60} defaultValue={app.feeReference} />
                        </label>
                      </>
                    )}
                    {step === 'assess' && (
                      <label className="full">
                        Assessment notes
                        <textarea
                          name="assessment"
                          rows={3}
                          maxLength={500}
                          defaultValue={app.assessment}
                        />
                      </label>
                    )}
                    {step === 'offer' && (
                      <DatePicker
                        label="Offer open until"
                        name="expires"
                        required
                        today={desk.today}
                      />
                    )}
                    {step === 'reject' && (
                      <label className="full">
                        Reason, kept in the history
                        <input name="reason" required minLength={2} maxLength={200} />
                      </label>
                    )}
                    {step === 'answer' && (
                      <label>
                        The family
                        <Select
                          name="answer"
                          label="The family"
                          options={
                            app.status === 'Offered'
                              ? ['Accepted', 'Declined', 'Withdrawn']
                              : ['Withdrawn']
                          }
                        />
                      </label>
                    )}
                    {step === 'admit' && (
                      <p className="full finance-copy">
                        Opens the family’s admission case with these details. The documents, checks
                        and admission fee happen there, and the case creates the student.
                      </p>
                    )}
                  </div>
                </fieldset>
                {error && <div role="alert">{error}</div>}
                <footer>
                  <Button type="button" variant="secondary" disabled={saving} onClick={close}>
                    Done
                  </Button>
                  <Button disabled={saving || (step === 'slot' && !slots.length && !app.slotId)}>
                    {saving ? 'Saving…' : labels[step]}
                  </Button>
                </footer>
              </Form>
            )}
            {error && !steps.length && <div role="alert">{error}</div>}
          </div>
          <div>
            <div className="history">
              <strong>History</strong>
              {app.history.map((h, i) => (
                <p key={i}>
                  {h.action} · {h.actor ?? 'Family'} · {pretty(h.created, true)}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  )
}
