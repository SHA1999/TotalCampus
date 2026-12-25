'use client'
import { useState } from 'react'
import type { CaseMatch, OnboardingAction, OnboardingCase } from '@campus/contracts'
import { Button } from '@campus/ui'
import { Children, childLine } from '@campus/workspace/features/families/KnownFamily'
import { pretty } from '@campus/workspace/lib/format'

type Answer = Extract<OnboardingAction, { action: 'answer_match' }>['answer']
const isOpen = (m: CaseMatch) => !m.answer || m.answer === 'Not related'
export const unanswered = (c: OnboardingCase) => c.matches.filter(isOpen).length

const choices: Record<CaseMatch['kind'], { answer: Answer; label: string }[]> = {
  Student: [
    { answer: 'Different child', label: 'Different child' },
    { answer: 'Same child', label: 'Same child' },
  ],
  Parent: [
    { answer: 'Same parent', label: 'Same parent' },
    { answer: 'Same family', label: 'Another parent of this family' },
    { answer: 'Not related', label: 'Not related' },
  ],
}
// What an answer does, said before it is saved.
function effect(m: CaseMatch, answer: Answer) {
  if (m.kind === 'Parent')
    return answer === 'Same parent'
      ? `This child joins ${m.name}’s other children. No second record of the parent is made.`
      : answer === 'Same family'
        ? `${m.name} keeps this number and is linked to this child too. ${m.given} is added as a parent without a number.`
        : 'The mobile number has to be corrected before this admission can be approved. Send the form back for corrections next.'
  if (answer === 'Different child') return 'Both children stay separate, such as twins or cousins.'
  return m.left
    ? `${m.name} comes back. The student ID, the admission number and the history continue, and no second student is made.`
    : `This admission is cancelled, because ${m.name} is here already.`
}

function Question({
  m,
  c,
  saving,
  run,
}: {
  m: CaseMatch
  c: OnboardingCase
  saving: boolean
  run: (body: OnboardingAction) => Promise<boolean>
}) {
  const [picked, setPicked] = useState<Answer>()
  const [note, setNote] = useState('')
  const [changing, setChanging] = useState(false)
  const canAnswer = c.actions.includes('answer')
  const manager = c.actions.includes('reject')
  const who =
    m.kind === 'Student' ? [childLine(m), m.reference].filter(Boolean).join(' · ') : m.name
  if (m.answer && !changing)
    return (
      <p>
        <b>{m.answer === 'Same family' ? 'Another parent of this family' : m.answer}</b>: {who}
        {m.kind === 'Parent' && m.children.length > 0 && (
          <>, parent of {m.children.map((x) => x.name).join(', ')}</>
        )}
        <small>
          {[m.answeredBy && 'Answered by ' + m.answeredBy, m.note].filter(Boolean).join('. ')}
        </small>
        {canAnswer && (m.kind === 'Parent' || manager) && (
          <button
            type="button"
            className="text-action"
            disabled={saving}
            onClick={() => setChanging(true)}
          >
            Change answer
          </button>
        )}
      </p>
    )
  return (
    <div
      className="family-question"
      role="group"
      aria-label={(m.kind === 'Student' ? 'Same child as ' : 'Same parent as ') + m.name}
    >
      <b>{m.kind === 'Student' ? 'Is this the same child?' : 'Is this the same parent?'}</b>
      {m.kind === 'Student' ? (
        <dl>
          <dt>On this form</dt>
          <dd>
            {c.submitted?.student.name ?? c.student}
            {c.submitted && ', born ' + pretty(c.submitted.student.birthDate, true)}
          </dd>
          <dt>Here already</dt>
          <dd>{who}</dd>
        </dl>
      ) : (
        <dl>
          <dt>On this form</dt>
          <dd>
            {m.given}, {m.phone}
          </dd>
          <dt>Same number</dt>
          <dd>
            {m.name}
            {m.children.length > 0 && ', parent of:'}
            <Children list={m.children} />
          </dd>
        </dl>
      )}
      <span className="family-facts">
        {m.facts.map((f) => (
          <span key={f} className={'badge ' + (/^(Same|Similar)/.test(f) ? 's2' : 's0')}>
            {f}
          </span>
        ))}
      </span>
      {!canAnswer ? null : m.kind === 'Student' && !manager ? (
        <p className="finance-copy">A CRM Manager or an administrator answers this.</p>
      ) : picked ? (
        <>
          <p className="onboarding-warning">{effect(m, picked)}</p>
          <label>
            Note (optional)
            <input value={note} maxLength={300} onChange={(ev) => setNote(ev.target.value)} />
          </label>
          <div className="onboarding-doc-actions">
            <Button
              type="button"
              disabled={saving}
              onClick={() =>
                void run({
                  action: 'answer_match',
                  version: c.version,
                  match: m.id,
                  answer: picked,
                  note,
                }).then((saved) => {
                  if (!saved) return
                  setPicked(undefined)
                  setChanging(false)
                })
              }
            >
              {saving
                ? 'Saving…'
                : 'Save: ' + choices[m.kind].find((x) => x.answer === picked)!.label.toLowerCase()}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => setPicked(undefined)}
            >
              Back
            </Button>
          </div>
        </>
      ) : (
        <div className="onboarding-doc-actions">
          {choices[m.kind].map((x) => (
            <Button
              key={x.answer}
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => setPicked(x.answer)}
            >
              {x.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

// Who this family already has at the school, and what staff have to say about it before they approve.
export function FamilyMatches(props: {
  c: OnboardingCase
  saving: boolean
  run: (body: OnboardingAction) => Promise<boolean>
}) {
  const { c } = props
  if (!c.matches.length && !c.parents.length && !c.siblings.length) return null
  return (
    <section aria-label="Family" className="onboarding-section">
      <strong>Family at this school</strong>
      {c.returning && c.state !== 'Completed' && (
        <p>This child comes back and keeps the student record from before.</p>
      )}
      {c.parents.map((p) => (
        <div key={p.id}>
          <p>
            {c.phone} belongs to <b>{p.name}</b>
            {p.children.length > 0 && ', parent of:'}
          </p>
          <Children list={p.children} />
        </div>
      ))}
      {c.siblings.length > 0 && (
        <div>
          <p>Brothers and sisters:</p>
          <Children list={c.siblings} />
        </div>
      )}
      {/* Questions still open come first. */}
      {[...c.matches.filter(isOpen), ...c.matches.filter((m) => !isOpen(m))].map((m) => (
        <Question key={m.id + (m.answer ?? '')} m={m} {...props} />
      ))}
    </section>
  )
}
