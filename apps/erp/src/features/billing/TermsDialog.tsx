'use client'
import { useRef, useState } from 'react'
import { equalShares, type TermFees, type TermsCommand, type TermStudent } from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney } from '@campus/workspace/lib/format'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'
import { daysLater, evenly, spreadDates, termChoices, termNames, type Part } from './terms'

// Puts what students still have to pay for a plan in 1 to 12 terms. One student's terms are typed
// in rupees. Several students share percentages, because each may owe a different sum.
export function TermsDialog({
  plan,
  today,
  students,
  close,
  done,
}: {
  plan: TermFees['plan']
  today: string
  students: TermStudent[]
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const single = students.length === 1 ? students[0] : undefined
  const whole = single ? single.open : 10_000
  const kept = students.flatMap((x) => x.kept)
  const next = useRef(0)
  const spread = (count: number): Part[] => {
    const names = termNames(count, kept)
    const dates = spreadDates(daysLater(today, 7), count, plan.year)
    // Whole rupees read best. A sum too small for that is split to the paisa.
    const step = single && whole >= count * 100 ? 100 : 1
    return evenly(whole, count, step).map((value, i) => ({
      key: next.current++,
      label: names[i],
      due: dates[i],
      value: toRupees(value),
    }))
  }
  const [parts, setParts] = useState(() => spread(3))
  const change = (key: number, fields: Partial<Part>) =>
    setParts(parts.map((part) => (part.key === key ? { ...part, ...fields } : part)))
  const sum = parts.reduce((all, part) => all + (toPaise(part.value) || 0), 0)
  const shown = (value: number) => (single ? exactMoney(value) : value / 100 + '%')
  const billed = students.some((x) => !x.unbilled)
  return (
    <ActionDialog
      title="Set terms"
      action="Save terms"
      size="wide"
      close={close}
      submit={async (_form, requestId) => {
        if (sum !== whole)
          throw new Error(`The terms add up to ${shown(sum)}. They must add up to ${shown(whole)}.`)
        const weights = parts.map((x) => toPaise(x.value))
        const equal = !single && equalShares(weights)
        const body = {
          requestId,
          students: students.map((x) => ({ enrolmentId: x.enrolmentId, amount: x.open })),
          terms: parts.map((x, i) => ({
            label: x.label,
            due: x.due,
            weight: equal ? 1 : weights[i],
          })),
        } satisfies TermsCommand
        await request(`erp/fee-plans/${plan.id}/terms`, token, body)
        done(
          single ? `Terms set for ${single.student}` : `Terms set for ${students.length} students`,
        )
      }}
    >
      <p className="full finance-copy">
        {single
          ? `${single.student} has ${exactMoney(single.open)} of ${plan.name} to put in terms.`
          : `Each of the ${students.length} students pays their own fees for ${plan.name} in these terms.`}{' '}
        {billed
          ? 'Each term gets its own bill, and the bills that nothing was paid on are cancelled. Bills that are paid or part paid stay as they are.'
          : 'Each term gets its own bill now.'}
      </p>
      <label className="full">
        How to pay
        <Select
          label="How to pay"
          value={String(parts.length)}
          options={termChoices}
          onChange={(count) => setParts(spread(Number(count)))}
        />
      </label>
      <div className="full finance-lines">
        {parts.map((part, i) => (
          <div
            className="finance-line term-line"
            key={part.key}
            role="group"
            aria-label={`Term ${i + 1}`}
          >
            <label>
              Name
              <input
                required
                maxLength={60}
                value={part.label}
                onChange={(event) => change(part.key, { label: event.target.value })}
              />
            </label>
            <DatePicker
              label="Due date"
              name={'due-' + part.key}
              required
              defaultValue={part.due}
              today={today}
              onChange={(due) => change(part.key, { due })}
            />
            <label>
              {single ? 'Amount (₹)' : 'Share (%)'}
              <input
                {...rupeeInput}
                {...(single
                  ? {}
                  : {
                      pattern: '\\d{1,3}(\\.\\d{1,2})?',
                      'data-pattern-message': 'Enter a share as a number, such as 25 or 33.33.',
                    })}
                required
                value={part.value}
                onChange={(event) => change(part.key, { value: event.target.value })}
              />
            </label>
          </div>
        ))}
      </div>
      <div className="full finance-total" aria-live="polite">
        <span>
          {sum === whole ? 'All terms together' : `Must add up to ${shown(whole)}, now it is`}
        </span>
        <strong>{shown(sum)}</strong>
      </div>
    </ActionDialog>
  )
}
