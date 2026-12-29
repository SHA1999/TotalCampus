'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Eye, KeyRound, PenLine, Send } from 'lucide-react'
import {
  automationLogin,
  classTitle,
  onboardingStateLabels,
  paymentMethods,
  onboardingStates,
  needsForm,
  needsStudent,
  type CaseCheck,
  type CaseDocument,
  type DocumentDecision,
  type DocumentRequirement,
  type OnboardingAction,
  type OnboardingCase,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Dialog, Form, Select, Working } from '@campus/ui'
import { Refused, request, sendCaseDocument } from '@campus/api-client'
import { branchOptions, useBranches } from '@campus/workspace/features/branches/Branches'
import { PaperButton } from '@campus/workspace/features/fees/PaperButton'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { DocumentBadge } from '@campus/workspace/features/documents/DocumentBadge'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { academicLabel, money, pretty } from '@campus/workspace/lib/format'
import { toPaise, rupeeInput } from '@campus/workspace/features/forms/shared'
import { AddDocument } from './AddDocument'
import { CaseProgress } from './CaseProgress'
import { DocumentViewer } from './DocumentViewer'
import { nextStep, readable, stageOf, stages } from './nextStep'
import { StateBadge } from './StateBadge'
import { FamilyMatches, unanswered } from './FamilyMatches'
import { IdCardView } from './IdCardView'

type Step = OnboardingAction['action']
const labels: Record<Step, string> = {
  approve: 'Approve this admission',
  corrections: 'Send back for corrections',
  resolve: 'Mark a check as reviewed',
  concession: 'Set a concession',
  share: 'Copy the family’s link',
  fill_in: 'Fill in with the family',
  resend: 'Send a new link',
  give_code: 'Give a code',
  activation: 'Send new sign-in details',
  retry: 'Retry the failed step',
  reopen: 'Open this admission again',
  cancel: 'Cancel this admission',
  reject: 'Reject this admission',
  pause: 'Pause the automation',
  resume: 'Resume the automation',
  move: 'Move to another stage',
  record_payment: 'Record a payment received at the office',
  place: 'Choose the class section',
  branch: 'Choose the branch',
  answer_match: 'Answer a question about the family',
}
// Copy link and Send link have their own buttons.
// So do the class section, the branch and the questions about the family.
const linkSteps = ['share', 'resend', 'fill_in', 'give_code', 'place', 'branch', 'answer']
// The steps that move an admission forward open by themselves, in this order.
// Everything else, above all ending the case, is only ever a deliberate choice.
// The reason a step failed can be below the part of the case staff are looking at.
// What still needs staff comes first, then what they settled, then what passed.
const urgency = (x: CaseCheck) =>
  x.result === 'Pass' ? 3 : x.settled ? 2 : x.result === 'Fail' ? 0 : 1
const reveal = (alert: HTMLElement | null) => alert?.scrollIntoView({ block: 'center' })
const forward: Step[] = ['retry', 'record_payment', 'approve', 'activation', 'resume']
const order: Step[] = [
  ...forward,
  'corrections',
  'resolve',
  'concession',
  'pause',
  'move',
  'cancel',
  'reject',
  'reopen',
]
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const when = (at: string) =>
  new Date(at).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  })

export function CaseDialog({
  id,
  close,
  changed,
}: {
  id: string
  close: () => void
  changed: (message: string) => void
}) {
  const { data: workspace, token } = useWorkspace()
  const [c, setCase] = useState<OnboardingCase>()
  const { branches, several, name: branchName } = useBranches()
  // The class sections at the branch the student joins.
  const sections = c?.sections.filter((x) => !several || x.branch === c.branch) ?? []
  const [step, setStep] = useState<Step>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [link, setLink] = useState('')
  const [code, setCode] = useState('')
  const [viewing, setViewing] = useState<string>()
  const [withoutFee, setWithoutFee] = useState(false)
  const [method, setMethod] = useState<(typeof paymentMethods)[number]>('Cash')
  // One request ID per payment form, so a retry after a lost answer is not recorded twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const asks = useRef(0)
  const load = useCallback(async () => {
    const asked = ++asks.current
    try {
      // Right after Win the automation may still be opening the case, so wait for it briefly.
      let detail: OnboardingCase | undefined
      for (let tries = 0; !detail; tries++)
        try {
          detail = await request<OnboardingCase>('onboarding/' + id, token)
        } catch (err) {
          if (!/not found/i.test((err as Error).message)) throw err
          if (tries >= 10)
            throw Error(
              'The admission case is not open yet. Check that the lead has a mobile number and a class. If the case is listed under Admissions with an error, retry it there.',
            )
          await new Promise((done) => setTimeout(done, 1500))
        }
      // An answer that a newer question has overtaken shows an earlier moment.
      if (asked !== asks.current) return
      setCase(detail)
      const steps = detail.actions.filter((a) => !linkSteps.includes(a))
      setStep((s) => (s && steps.includes(s) ? s : forward.find((f) => steps.includes(f))))
    } catch (err) {
      setError((err as Error).message)
    }
  }, [id, token])
  useEffect(() => {
    void load()
  }, [load])
  // The automation moves the case a moment after staff act, and families act on their own.
  const open = !!c && !c.ended && c.state !== 'Completed'
  const working = !!c?.working
  useFollow(working && !saving, load, open && !saving ? 5000 : undefined)

  const decide = async (
    doc: CaseDocument,
    decision: DocumentDecision['decision'],
    reason: string,
  ) => {
    await request(`onboarding/${id}/documents/${doc.id}`, token, {
      decision,
      reason,
      version: doc.version,
    })
    changed(`${doc.requirement}: ${decision.toLowerCase()}`)
    await load()
    return true
  }

  const run = async (body: OnboardingAction) => {
    setSaving(true)
    setError('')
    setLink('')
    setCode('')
    try {
      const result = await request<{ link?: string; code?: string; questions?: number }>(
        'onboarding/' + id,
        token,
        body,
      )
      if (result.code) setCode(result.code)
      // Someone of this family was admitted since the case was checked. Nothing is approved yet.
      if (result.questions) {
        await load()
        setError('Not approved yet. Answer the question under Family at this school first.')
        return false
      }
      if (result.link) {
        setLink(result.link)
        await navigator.clipboard?.writeText(result.link).catch(() => undefined)
      }
      if (body.action === 'record_payment') setRequestId(crypto.randomUUID())
      changed(
        body.action === 'activation'
          ? 'New sign-in details are on their way to the family. The link is copied too.'
          : result.link
            ? 'Link copied. Send it to the family on WhatsApp, SMS or email.'
            : body.action === 'record_payment'
              ? 'Payment recorded'
              : body.action === 'approve'
                ? 'Approved'
                : body.action === 'corrections'
                  ? 'Sent back to the family'
                  : body.action === 'give_code'
                    ? 'Code ready'
                    : body.action === 'resend'
                      ? 'New link sent'
                      : body.action === 'place'
                        ? 'Section saved'
                        : body.action === 'answer_match'
                          ? 'Answer saved'
                          : 'Case updated',
      )
      await load()
      return true
    } catch (err) {
      setError((err as Error).message)
      // A colleague may have moved the case on. Show where it is now, next to the reason.
      if (err instanceof Refused && err.status === 409) await load()
      return false
    } finally {
      setSaving(false)
    }
  }

  // For a family at the office: opens the form in a new tab, without a code by SMS.
  const fillIn = async () => {
    if (!c) return
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setSaving(true)
    setError('')
    try {
      const result = await request<{ link: string }>('onboarding/' + id, token, {
        action: 'fill_in',
        version: c.version,
      })
      // Staff are already on the school's site, so the form opens here, not at the public address.
      const link = new URL(result.link)
      const here = link.pathname + link.search + link.hash
      if (tab) tab.location.href = here
      else window.location.assign(here)
      changed('Form opened in a new tab')
      await load()
    } catch (err) {
      tab?.close()
      setError((err as Error).message)
      if (err instanceof Refused && err.status === 409) await load()
    } finally {
      setSaving(false)
    }
  }

  const addDocument = async (requirement: DocumentRequirement, file: File, expires?: string) => {
    setSaving(true)
    setError('')
    try {
      await sendCaseDocument(id, token, file, { requirement: requirement.id, expires })
      changed(`${requirement.name} added`)
    } finally {
      await load()
      setSaving(false)
    }
  }

  const current = c?.documents.filter((d) => d.status !== 'Superseded') ?? []
  // This round only: a check the family's new form ran again would otherwise be listed twice.
  const checks = (c?.checks.filter((x) => x.round === c.round) ?? []).sort(
    (a, b) => urgency(a) - urgency(b),
  )
  // A missing document is added or asked for, not reviewed away.
  const openChecks = checks.filter((x) => !x.settled && x.kind !== 'Completeness')
  const required = c?.requirements.filter((r) => r.mandatory) ?? []
  const unverified = required.filter(
    (r) => !current.some((d) => d.requirementId === r.id && d.status === 'Verified'),
  )
  const verified = required.length - unverified.length
  const shown = current.find((d) => d.id === viewing)
  const steps = order.filter((s) => c?.actions.includes(s))
  // Moved past the form before it was sent: the way on is to fill it in.
  const formMissing = !!c && c.actions.includes('fill_in') && needsForm(c.state)
  // Documents are added in the form until it is sent.
  const inForm = !!c && ['Invited', 'Collecting'].includes(c.state)
  const canAdd = !!c?.actions.includes('add_document')
  const at = c ? stageOf(c.state) : 0
  const paid = !!c?.payments.some((p) => p.status === 'Paid')
  // The school has set no admission fee for the class, so the payment step would be skipped.
  const noFee = !!c?.feeQuote && !c.feeQuote.plan && !paid
  // Past the payment step without a payment, because there was nothing to pay.
  const notCharged = at > 2 && c?.feeNet === 0 && !paid
  // Opens the new fee plan already filled in for this class.
  const feePlanPath =
    c &&
    '/erp/billing?' +
      new URLSearchParams({
        plan: 'Admission fee',
        class: String(c.grade),
        year: String(c.year),
        ...(several && c.branch && { branch: c.branch }),
      })
  const canDecide = !!c?.actions.includes('decide_document')
  return (
    <Dialog size="large" title={c ? c.student : 'Onboarding'} close={() => !saving && close()}>
      {!c ? (
        error ? (
          <div role="alert">{error}</div>
        ) : (
          <LoadingPanel label="onboarding case" />
        )
      ) : (
        <div className="onboarding-case record-split">
          <div>
            {!c.ended && (
              <ol className="case-stages" aria-label="Progress">
                {stages.map((name, i) => (
                  <li
                    key={name}
                    className={i === 2 && notCharged ? 'skipped' : i < at ? 'done' : undefined}
                    aria-current={i === at ? 'step' : undefined}
                  >
                    <i aria-hidden>
                      {i === 2 && notCharged ? '–' : i < at ? <Check size={12} /> : i + 1}
                    </i>
                    {name}
                    {i === 2 && notCharged && <small>Not charged</small>}
                  </li>
                ))}
              </ol>
            )}
            <div className="application-summary">
              <StateBadge row={c} />
              <span>
                {c.reference} · {classTitle(c.grade)}, {academicLabel(c.year)} · {c.admissionType}{' '}
                admission · started {pretty(c.created, true)}
              </span>
            </div>
            {!c.ended && c.state !== 'Completed' && !c.error && !formMissing && (
              <p className="case-next">
                <b>What’s next:</b> {nextStep(c, openChecks.length, noFee)}
              </p>
            )}
            {formMissing ? (
              <section aria-label="Form missing" className="onboarding-section">
                <p role="alert" className="onboarding-warning">
                  This case was moved to “{onboardingStateLabels[c.state]}” before the admission
                  form was filled in, so it cannot go on. Fill in the form now, and the case
                  continues by itself.
                </p>
                <div className="onboarding-doc-actions">
                  <Button type="button" disabled={saving} onClick={() => void fillIn()}>
                    <PenLine size={15} /> Fill in with the family
                  </Button>
                </div>
              </section>
            ) : (
              c.error && (
                <div role="alert" className="onboarding-error">
                  This case stopped at “{onboardingStateLabels[c.state]}”: {c.error}
                </div>
              )
            )}
            {c.studentMissing && (
              <div role="alert" className="onboarding-error">
                This case was moved to “Admitted” by hand, so no student was created.
                {c.actions.includes('reopen')
                  ? ' Choose Open this admission again, then approve it, and the student is created.'
                  : ' Ask a CRM Manager or an administrator to open this admission again.'}
              </div>
            )}
            <dl className="application-facts">
              <dt>Main contact</dt>
              <dd>
                {c.guardian}, {c.phone}
                {c.email && `, ${c.email}`}
              </dd>
              {c.studentNumber && (
                <>
                  <dt>Student ID</dt>
                  <dd>
                    <b>{c.studentNumber}</b> · admission {c.admissionNo}
                  </dd>
                </>
              )}
              {c.submitted && (
                <>
                  <dt>Date of birth</dt>
                  <dd>
                    {pretty(c.submitted.student.birthDate, true)} · {c.submitted.student.gender}
                  </dd>
                  {/* Forms sent before both names were asked for have none here. */}
                  {c.submitted.parents && (
                    <>
                      <dt>Mother’s name</dt>
                      <dd>{c.submitted.parents.mother || 'Not available'}</dd>
                      <dt>Father’s name</dt>
                      <dd>{c.submitted.parents.father || 'Not available'}</dd>
                    </>
                  )}
                  <dt>Identity number</dt>
                  <dd>{c.identityLast4 ? '••••' + c.identityLast4 : 'Not given'}</dd>
                  <dt>Address</dt>
                  <dd>{c.submitted.address}</dd>
                  {c.submitted.guardians[1] && (
                    <>
                      <dt>Second contact</dt>
                      <dd>
                        {c.submitted.guardians[1].name} ({c.submitted.guardians[1].relationship}),{' '}
                        {c.submitted.guardians[1].phone}
                      </dd>
                    </>
                  )}
                  {c.submitted.previousSchool.name && (
                    <>
                      <dt>Previous school</dt>
                      <dd>
                        {c.submitted.previousSchool.name}
                        {c.submitted.previousSchool.lastGrade &&
                          `, ${c.submitted.previousSchool.lastGrade}`}
                      </dd>
                    </>
                  )}
                  {c.submitted.medical && (
                    <>
                      <dt>Medical notes</dt>
                      <dd>{c.submitted.medical}</dd>
                    </>
                  )}
                  <dt>Consent</dt>
                  <dd>
                    {c.consented
                      ? `Given by ${c.consentBy} on ${pretty(c.consented, true)}`
                      : 'Not given yet'}
                  </dd>
                </>
              )}
              <dt>Fee</dt>
              <dd>
                {c.feeQuote
                  ? c.feeQuote.plan
                    ? `${money(c.feeQuote.total)} (${c.feeQuote.plan}${c.feeQuote.instalment ? ', ' + c.feeQuote.instalment : ''})`
                    : at > 2
                      ? 'Not charged. No admission fee was set for this class.'
                      : 'No admission fee is set for this class'
                  : 'Worked out after the checks'}
                {c.concession > 0 && ` · concession ${money(c.concession)}: ${c.concessionReason}`}
                {c.feeNet !== null &&
                  c.feeQuote?.plan &&
                  (paid ? ` · paid ${money(c.feeNet)}` : ` · to pay ${money(c.feeNet)}`)}
              </dd>
              {c.ended && (
                <>
                  <dt>Ended</dt>
                  <dd>{c.ended}</dd>
                </>
              )}
            </dl>

            {c.requirements.length > 0 && (
              <section aria-label="Documents" className="onboarding-section">
                <strong>
                  Documents
                  <small>
                    {verified} of {required.length} required documents verified
                  </small>
                </strong>
                {c.requirements.map((r) => {
                  const doc = current.find((d) => d.requirementId === r.id)
                  return (
                    <div key={r.id} className="onboarding-doc">
                      <span>
                        <span className="onboarding-doc-name">
                          {r.name}
                          {r.mandatory ? '' : ' (optional)'}
                          <DocumentBadge
                            status={doc?.status}
                            mandatory={r.mandatory}
                            stage={inForm ? 'form' : at > 1 ? 'decided' : 'review'}
                          />
                        </span>
                        <small>
                          {doc
                            ? `${doc.name}${doc.status === 'Verified' ? (doc.reviewer ? ' · verified by ' + doc.reviewer : ' · verified by the automatic check') : ''}${doc.expiresOn ? ' · expires ' + pretty(doc.expiresOn, true) : ''}${doc.reason ? ' · ' + doc.reason : ''}`
                            : `${r.formats.map((f) => f.toUpperCase()).join(', ')}, up to ${Math.round(r.maxBytes / 100_000) / 10} MB`}
                        </small>
                        {doc?.checks
                          .filter((x) => x.result !== 'Pass')
                          .map((x, i) => (
                            <small key={i} className="error-text">
                              {x.kind}: {x.detail}
                            </small>
                          ))}
                      </span>
                      <span className="onboarding-doc-actions">
                        {doc && !doc.purged && (
                          <Button
                            variant={
                              canDecide && doc.status === 'Submitted' ? 'default' : 'secondary'
                            }
                            aria-label={
                              (canDecide && doc.status === 'Submitted' ? 'Check ' : 'View ') +
                              r.name
                            }
                            onClick={() => setViewing(doc.id)}
                          >
                            <Eye size={15} />
                            {canDecide && doc.status === 'Submitted' ? 'Check' : 'View'}
                          </Button>
                        )}
                        {canAdd && doc?.status !== 'Verified' && (
                          <AddDocument
                            requirement={r}
                            replaces={!!doc}
                            disabled={saving}
                            add={(file, expires) => addDocument(r, file, expires)}
                          />
                        )}
                      </span>
                    </div>
                  )
                })}
                {inForm && (
                  <p className="finance-copy">
                    {c.origin === 'Desk'
                      ? 'Documents are added in the form. Choose Fill in with the family, add the files there and send the form. You check them here after that.'
                      : 'The family adds these in their form. If they gave you the papers, choose Fill in with the family and add the files there. You check them here after the form is sent.'}
                  </p>
                )}
                {canAdd && c.missingDocuments.length > 0 && (
                  <p className="finance-copy">
                    {c.actions.includes('corrections') ? (
                      <>
                        Add the files the family gave you here. If the family should send them,{' '}
                        <button
                          type="button"
                          className="text-action"
                          onClick={() => {
                            setStep('corrections')
                            // Below the documents on a phone.
                            document
                              .querySelector('.onboarding-case .application-step')
                              ?.scrollIntoView({ block: 'center' })
                          }}
                        >
                          send the form back to them
                        </button>
                        .
                      </>
                    ) : (
                      'The family adds these on their form. If they gave them to you, add the files here. The form still has to be sent again.'
                    )}
                  </p>
                )}
              </section>
            )}

            {!c.requirements.length && ['Invited', 'Collecting', 'Review'].includes(c.state) && (
              <section aria-label="Documents" className="onboarding-section">
                <strong>Documents</strong>
                <p className="finance-copy">
                  The school asks for no documents for this class. An administrator can add them in
                  Onboarding settings.
                </p>
              </section>
            )}

            {checks.length > 0 && (
              <section aria-label="Checks" className="onboarding-section">
                <strong>Checks, round {c.round}</strong>
                {checks.map((x) => (
                  <p key={x.id}>
                    <span
                      className={
                        'badge ' + (x.result === 'Pass' ? 's4' : x.result === 'Fail' ? 's3' : 's2')
                      }
                    >
                      {x.result}
                    </span>{' '}
                    {x.kind}: {x.detail}
                    {x.resolvedBy && (
                      <small>
                        Reviewed by {x.resolvedBy}: {x.resolution}
                      </small>
                    )}
                  </p>
                ))}
              </section>
            )}

            {c.idCard && <IdCardView card={c.idCard} />}
          </div>
          <div className="record-step">
            <FamilyMatches c={c} saving={saving} run={run} />
            {c.actions.includes('place') && (
              <section aria-label="Class section" className="onboarding-section">
                <strong>{several ? 'Branch and class section' : 'Class section'}</strong>
                {several && (
                  <Select
                    key={'branch' + c.version}
                    label="Branch the student joins"
                    placeholder="Select branch"
                    disabled={saving}
                    defaultValue={c.branch ?? undefined}
                    options={branchOptions(branches, c.branch)}
                    onChange={(value) =>
                      void run({ action: 'branch', version: c.version, branch: value })
                    }
                  />
                )}
                <p className="finance-copy">
                  {several && !c.branch
                    ? 'Choose the branch before you approve this admission.'
                    : sections.length
                      ? `The student joins this section of ${classTitle(c.grade)} when the admission is complete.`
                      : `${classTitle(c.grade)} has no sections in ${academicLabel(c.year)}${several ? ` at ${branchName(c.branch)}` : ''} yet. Add one under Classes, or place the student by hand later.`}
                </p>
                <Select
                  key={c.version}
                  label="Section the student joins"
                  disabled={saving || !sections.length}
                  defaultValue={c.section ?? 'any'}
                  options={[
                    { value: 'any', label: 'Any section with room' },
                    ...sections.map((x) => ({
                      value: x.id,
                      label: `Section ${x.name} · ${x.filled} of ${x.seats} filled${x.filled >= x.seats && x.id !== c.section ? ' (full)' : ''}`,
                    })),
                  ]}
                  onChange={(value) =>
                    void run({
                      action: 'place',
                      version: c.version,
                      section: value === 'any' ? null : value,
                    })
                  }
                />
              </section>
            )}
            {c.actions.includes('share') && (
              <section aria-label="Family link" className="onboarding-section onboarding-share">
                <strong>
                  {c.state === 'AwaitingPayment' ? 'Family’s payment link' : 'Family’s form link'}
                </strong>
                {c.state === 'AwaitingPayment' ? (
                  <p className="finance-copy">
                    The family can pay online from this link. If they pay at the office, record the
                    payment below.
                  </p>
                ) : c.linkPending && c.origin === 'Desk' ? (
                  <p className="finance-copy">
                    Fill in the form and add the documents while the family is here. To let them
                    finish at home, copy the link and send it to them.
                  </p>
                ) : c.linkPending ? (
                  <p role="status" className="onboarding-warning">
                    The family has not received the link yet. Copy it and send it on WhatsApp, SMS
                    or email yourself, or use Send link if a connector is set up.
                  </p>
                ) : (
                  <p className="finance-copy">
                    The family fills in the form and uploads the documents from this link. If they
                    are at the office, or sent you the documents, choose Fill in with the family and
                    add the files yourself.
                  </p>
                )}
                {c.codeUnavailable && (
                  <p className="finance-copy">
                    The link asks for a code, and no SMS service or email account that reaches this
                    family is connected to send it. When the family has the link open, call them on{' '}
                    {c.phone} and use Give a code.
                  </p>
                )}
                <div className="onboarding-doc-actions">
                  <Button
                    type="button"
                    variant={c.origin === 'Desk' ? 'secondary' : 'default'}
                    disabled={saving}
                    onClick={() => void run({ action: 'share', version: c.version })}
                  >
                    <Copy size={15} /> Copy link
                  </Button>
                  {c.actions.includes('fill_in') && (
                    <Button
                      type="button"
                      variant={c.origin === 'Desk' ? 'default' : 'secondary'}
                      disabled={saving}
                      onClick={() => void fillIn()}
                    >
                      <PenLine size={15} /> Fill in with the family
                    </Button>
                  )}
                  {c.actions.includes('give_code') && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving}
                      onClick={() => void run({ action: 'give_code', version: c.version })}
                    >
                      <KeyRound size={15} /> Give a code
                    </Button>
                  )}
                  {c.actions.includes('resend') && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={saving}
                      onClick={() => void run({ action: 'resend', version: c.version })}
                    >
                      <Send size={15} /> Send link
                    </Button>
                  )}
                </div>
                {code && (
                  <p role="status" className="onboarding-warning">
                    Code: <b>{code}</b>. It works once, for 10 minutes. Tell it only to {c.guardian}
                    , on the number above, and never send it together with the link.
                  </p>
                )}
                {link && (
                  <p className="onboarding-link">
                    <Copy size={14} aria-hidden /> <span>{link}</span>
                  </p>
                )}
              </section>
            )}

            {c.working && <CaseProgress work={c.working} />}
            {steps.length > 0 && (
              <Form
                className="application-step"
                onSubmit={async (event) => {
                  event.preventDefault()
                  if (saving || !step) return
                  const form = new FormData(event.currentTarget)
                  const text = (name: string) => String(form.get(name) ?? '').trim()
                  const version = c.version
                  const body: OnboardingAction =
                    step === 'corrections'
                      ? { action: step, version, note: text('note') }
                      : step === 'cancel' || step === 'reject'
                        ? { action: step, version, reason: text('reason') }
                        : step === 'concession'
                          ? {
                              action: step,
                              version,
                              amount: toPaise(text('amount')),
                              reason: text('reason'),
                            }
                          : step === 'resolve'
                            ? { action: step, version, check: text('check'), note: text('note') }
                            : step === 'move'
                              ? {
                                  action: step,
                                  version,
                                  to: text('to') as OnboardingCase['state'],
                                  reason: text('reason'),
                                }
                              : step === 'approve'
                                ? {
                                    action: step,
                                    version,
                                    note: text('note') || undefined,
                                    ...(noFee && { withoutFee }),
                                  }
                                : step === 'record_payment'
                                  ? {
                                      action: step,
                                      version,
                                      requestId,
                                      method,
                                      reference: text('reference'),
                                      posted: text('posted'),
                                      amount: toPaise(text('amount')),
                                    }
                                  : step === 'place'
                                    ? { action: step, version, section: null }
                                    : step === 'branch'
                                      ? { action: step, version, branch: c.branch ?? '' }
                                      : step === 'answer_match'
                                        ? { action: 'retry', version }
                                        : { action: step, version }
                  await run(body)
                }}
              >
                <fieldset disabled={saving}>
                  <div className="grid finance-grid">
                    <label className="full">
                      Next step
                      <Select
                        label="Next step"
                        value={step ?? ''}
                        placeholder="Choose a step"
                        options={steps.map((s) => ({ value: s, label: labels[s] }))}
                        onChange={(value) => {
                          setStep(value as Step)
                          setError('')
                        }}
                      />
                    </label>
                    {(step === 'corrections' || step === 'approve') && (
                      <label className="full">
                        {step === 'corrections'
                          ? 'Message to the family'
                          : 'Note, kept in the history'}
                        <textarea name="note" rows={2} maxLength={300} />
                      </label>
                    )}
                    {(step === 'cancel' || step === 'reject' || step === 'move') && (
                      <label className="full">
                        Reason, kept in the history
                        <input name="reason" required minLength={3} maxLength={200} />
                      </label>
                    )}
                    {step === 'move' && (
                      <label className="full">
                        Stage
                        <Select
                          name="to"
                          label="Stage"
                          options={onboardingStates
                            .filter(
                              (s) =>
                                s !== c.state &&
                                (c.submitted || !needsForm(s)) &&
                                (c.studentNumber || !needsStudent(s)),
                            )
                            .map((s) => ({ value: s, label: onboardingStateLabels[s] }))}
                        />
                      </label>
                    )}
                    {step === 'concession' && (
                      <>
                        <label>
                          Concession in rupees
                          <input
                            name="amount"
                            required
                            {...rupeeInput}
                            defaultValue={c.concession ? String(c.concession / 100) : ''}
                          />
                        </label>
                        <label>
                          Reason
                          <input name="reason" maxLength={200} defaultValue={c.concessionReason} />
                        </label>
                      </>
                    )}
                    {step === 'resolve' &&
                      (openChecks.length ? (
                        <>
                          <label className="full">
                            Check
                            <Select
                              name="check"
                              label="Check"
                              options={openChecks.map((x) => ({
                                value: x.id,
                                label: `${x.kind}: ${x.detail}`,
                              }))}
                            />
                          </label>
                          <label className="full">
                            What you checked
                            <input name="note" required minLength={3} maxLength={300} />
                          </label>
                        </>
                      ) : (
                        <p className="full finance-copy">All checks are reviewed.</p>
                      ))}
                    {step === 'approve' && (
                      <p className="full finance-copy">
                        {unanswered(c)
                          ? 'Answer the questions under Family at this school first.'
                          : unverified.length
                            ? `Verify first: ${unverified.map((r) => r.name).join(', ')}.`
                            : openChecks.length
                              ? 'Mark the open checks as reviewed first. Choose that step above.'
                              : noFee
                                ? 'With no fee to pay, the student is created at once.'
                                : c.feeNet && !paid
                                  ? `The family is asked for ${money(c.feeNet)} next. The student is created when it is paid.`
                                  : 'There is nothing left to pay, so the student is created at once.'}
                      </p>
                    )}
                    {step === 'approve' && noFee && (
                      <div
                        className="full onboarding-warning no-fee"
                        role="group"
                        aria-label="No admission fee"
                      >
                        <p>
                          <b>No admission fee is set</b> for {classTitle(c.grade)},{' '}
                          {academicLabel(c.year)}
                          {several && c.branch && ` at ${branchName(c.branch)}`}, so the family will
                          not be asked to pay.{' '}
                          {workspace.permissions.payment ? (
                            <a href={feePlanPath} target="_blank" rel="noreferrer">
                              Set up the admission fee
                            </a>
                          ) : (
                            'Ask an accounts manager to add a fee plan under Fee billing.'
                          )}{' '}
                          The fee then shows here by itself.
                        </p>
                        <label className="check">
                          <Checkbox
                            checked={withoutFee}
                            onCheckedChange={(on) => setWithoutFee(on === true)}
                          />
                          Admit without an admission fee
                        </label>
                      </div>
                    )}
                    {(step === 'cancel' || step === 'reject') && (
                      <p className="full finance-copy">
                        The lead and its deal close as Lost with this reason. If the family comes
                        back, open the admission again from here.
                      </p>
                    )}
                    {step === 'reopen' && (
                      <p className="full finance-copy">
                        {c.studentMissing ? (
                          'The case goes back to where it can continue. The form and the documents are still here.'
                        ) : (
                          <>
                            The lead and its deal open again. The form and the documents are still
                            here, and the family needs a new link.
                          </>
                        )}
                      </p>
                    )}
                    {step === 'resend' && (
                      <p className="full finance-copy">
                        Sends a new link by every connected channel. The old link stops working.
                      </p>
                    )}
                    {step === 'record_payment' && (
                      <>
                        <label>
                          Paid by
                          <Select
                            label="Paid by"
                            value={method}
                            options={paymentMethods.map((m) => ({ value: m, label: m }))}
                            onChange={(value) => setMethod(value as typeof method)}
                          />
                        </label>
                        <label>
                          {method === 'Cash' ? 'Receipt no. (optional)' : 'Reference'}
                          <input
                            name="reference"
                            required={method !== 'Cash'}
                            minLength={method === 'Cash' ? 0 : 3}
                            maxLength={80}
                            placeholder={
                              method === 'UPI'
                                ? 'UPI transaction ID'
                                : method === 'Cheque'
                                  ? 'Cheque number and bank'
                                  : method === 'Bank transfer'
                                    ? 'UTR number'
                                    : ''
                            }
                          />
                        </label>
                        <DatePicker
                          label="Received on"
                          name="posted"
                          required
                          today={today()}
                          max={today()}
                          defaultValue={today()}
                        />
                        <label>
                          Amount in rupees
                          <input
                            name="amount"
                            required
                            {...rupeeInput}
                            defaultValue={String((c.feeNet ?? 0) / 100)}
                          />
                        </label>
                        <p className="full finance-copy">
                          Posts a fee receipt in Accounts and finishes the admission, as an online
                          payment would. The family’s online payment link stops working.
                        </p>
                      </>
                    )}
                  </div>
                </fieldset>
                {link && !c.actions.includes('share') && (
                  <p className="onboarding-link">
                    <Copy size={14} aria-hidden /> <span>{link}</span>
                  </p>
                )}
                {error && (
                  <div role="alert" ref={reveal}>
                    {error}
                  </div>
                )}
                <footer>
                  <Button type="button" variant="secondary" disabled={saving} onClick={close}>
                    Done
                  </Button>
                  {step && (
                    <Button
                      variant={step === 'cancel' || step === 'reject' ? 'destructive' : 'default'}
                      disabled={
                        saving ||
                        (step === 'resolve' && !openChecks.length) ||
                        (step === 'approve' &&
                          (unverified.length > 0 ||
                            unanswered(c) > 0 ||
                            openChecks.length > 0 ||
                            (noFee && !withoutFee)))
                      }
                    >
                      {saving ? (
                        <Working>{step === 'approve' ? 'Approving…' : 'Saving…'}</Working>
                      ) : (
                        labels[step]
                      )}
                    </Button>
                  )}
                </footer>
              </Form>
            )}
            {error && !steps.length && (
              <div role="alert" ref={reveal}>
                {error}
              </div>
            )}
          </div>
          <div>
            {(c.payments.length > 0 || c.messages.length > 0) && (
              <section aria-label="Payments and messages" className="onboarding-section">
                <strong>Payments and messages</strong>
                {/* Newest first, like the timeline below. */}
                {[...c.payments].reverse().map((p) => (
                  <p key={p.id}>
                    Payment {money(p.amount)} · {p.gateway} · {p.status}
                    {p.note && ` · ${p.note}`} ·{' '}
                    {p.gateway.startsWith('Office') ? pretty(p.created, true) : when(p.created)}
                    {p.receipt && (
                      <>
                        {' · '}
                        <PaperButton kind="receipt" id={p.receipt} name="for the admission fee" />
                      </>
                    )}
                  </p>
                ))}
                {[...c.messages].reverse().map((x) => (
                  <p key={x.id}>
                    {x.purpose} {x.channel === 'By hand' ? 'by hand' : `by ${x.channel}`} ·{' '}
                    {x.status}
                    {x.detail && ` · ${x.detail}`} · {when(x.created)}
                  </p>
                ))}
              </section>
            )}
            <div className="history">
              <strong>Timeline</strong>
              {[...c.timeline]
                .reverse()
                .flatMap((h) => {
                  const text = readable(h)
                  return text ? [{ ...h, text }] : []
                })
                .map((h) => (
                  <p key={h.id}>
                    {h.text}
                    {h.toState &&
                      h.toState !== h.state &&
                      ` → ${onboardingStateLabels[h.toState as OnboardingCase['state']] ?? h.toState}`}{' '}
                    ·{' '}
                    {h.actor === automationLogin
                      ? 'Automatic'
                      : (h.actorName ?? h.actor ?? 'Family')}{' '}
                    · {when(h.at)}
                  </p>
                ))}
            </div>
          </div>
          {shown && (
            <DocumentViewer
              caseId={id}
              doc={shown}
              student={c.student}
              decide={
                canDecide && ['Submitted', 'Verified'].includes(shown.status)
                  ? (decision, reason) => decide(shown, decision, reason)
                  : undefined
              }
              close={() => setViewing(undefined)}
            />
          )}
        </div>
      )}
    </Dialog>
  )
}
