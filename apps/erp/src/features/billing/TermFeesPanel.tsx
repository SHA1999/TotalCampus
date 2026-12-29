'use client'
import { useState } from 'react'
import { Bell, CalendarDays, Search, X } from 'lucide-react'
import { classTitle, type FeePlan, type TermFees, type TermStudent } from '@campus/contracts'
import { Button, Checkbox, Select } from '@campus/ui'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { academicLabel } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { ReminderDialog, type Reminder } from './ReminderDialog'
import { tones } from './StatusBadge'
import { TermsDialog } from './TermsDialog'
import { toRemind } from './terms'

const filters = ['All students', 'Overdue', 'To pay', 'Paid', 'Not billed']
const owed = (x: TermStudent) => x.bills.reduce((all, b) => all + b.outstanding, 0)
function fits(x: TermStudent, filter: string) {
  if (filter === 'Overdue') return x.bills.some((b) => b.status === 'Overdue')
  if (filter === 'To pay') return owed(x) > 0
  if (filter === 'Paid') return !x.unbilled && !owed(x)
  return filter !== 'Not billed' || x.unbilled
}
const reminderFor = (list: TermStudent[]): Reminder => {
  const each = list.map((x) => ({ name: x.student, bills: toRemind(x.bills) }))
  const bills = each.flatMap((x) => x.bills)
  return {
    bills: bills.map((b) => b.id),
    amount: bills.reduce((all, b) => all + b.outstanding, 0),
    students: each.filter((x) => x.bills.length).map((x) => x.name),
  }
}

// Every student of a fee plan with their terms: what is paid, due and late.
export function TermFeesPanel({
  plans,
  openBill,
  changed,
}: {
  plans: FeePlan[]
  openBill: (id: string) => void
  changed: (message: string) => void
}) {
  const { data: workspace, version } = useWorkspace()
  const canPost = workspace.permissions.payment
  const { several, name: branchName } = useBranches()
  const [planId, setPlanId] = useState(
    () => (plans.find((p) => p.active && p.students) ?? plans[0])?.id,
  )
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState(filters[0])
  const [picked, setPicked] = useState<string[]>([])
  const [setting, setSetting] = useState<TermStudent[]>()
  const [reminder, setReminder] = useState<Reminder>()
  const { data, error, reload } = useQuery<TermFees>(
    planId && `erp/fee-plans/${planId}/terms`,
    version,
  )
  if (!planId)
    return (
      <section className="panel">
        <p className="finance-empty">
          No fee plans yet.{canPost && ' Create one, then set the terms families pay in.'}
        </p>
      </section>
    )
  // The answer for the plan before this one stays away while the new one loads.
  const ready = data?.plan.id === planId ? data : undefined
  const words = q.trim().toLowerCase()
  const shown = (ready?.students ?? []).filter(
    (x) =>
      fits(x, filter) &&
      [x.student, x.admissionNo, x.section].some((text) => text?.toLowerCase().includes(words)),
  )
  const chosen = shown.filter((x) => picked.includes(x.enrolmentId))
  const list = chosen.length ? chosen : shown
  const settable = chosen.filter((x) => x.open > 0)
  const reminders = reminderFor(list)
  const pick = (ids: string[], on: boolean) =>
    setPicked(on ? [...new Set([...picked, ...ids])] : picked.filter((id) => !ids.includes(id)))
  const bills = ready?.students.flatMap((x) => x.bills) ?? []
  const total = (key: 'amount' | 'paid' | 'outstanding', of = bills) =>
    exactMoney(of.reduce((all, b) => all + b[key], 0))
  const finish = (message: string) => {
    setSetting(undefined)
    setReminder(undefined)
    setPicked([])
    changed(message)
  }
  return (
    <section className="panel" aria-labelledby="term-fees-title">
      <div className="finance-heading">
        <div>
          <h2 id="term-fees-title">Term fees</h2>
          <p>
            Who has paid which term.{canPost && ' Tick students to put their fees in other terms.'}
          </p>
        </div>
        {canPost && (
          <div className="finance-actions">
            <Button
              variant="secondary"
              disabled={!settable.length}
              onClick={() => setSetting(settable)}
            >
              <CalendarDays size={16} /> Set terms
              {settable.length > 0 && ` (${settable.length})`}
            </Button>
            <Button
              variant="secondary"
              disabled={!reminders.bills.length}
              onClick={() => setReminder(reminders)}
            >
              <Bell size={16} />{' '}
              {chosen.length ? `Remind (${reminders.students.length})` : 'Remind all shown'}
            </Button>
          </div>
        )}
      </div>
      <div className="toolbar">
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search students"
            placeholder="Search student or section…"
            maxLength={80}
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
              <X size={16} />
            </button>
          )}
        </label>
        <div className="tools">
          <Select
            label="Fee plan"
            value={planId}
            options={plans.map((p) => ({
              value: p.id,
              label: [
                p.name,
                classTitle(p.grade),
                academicLabel(p.year),
                several && p.branchId && branchName(p.branchId),
                !p.active && 'archived',
              ]
                .filter(Boolean)
                .join(' · '),
            }))}
            onChange={(id) => {
              setPlanId(id)
              setPicked([])
            }}
          />
          <Select label="Show" value={filter} options={filters} onChange={setFilter} />
        </div>
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!ready ? (
        !error && <LoadingPanel label="term fees" />
      ) : (
        <>
          <div className="finance-ageing term-totals">
            {(
              [
                ['Billed', total('amount')],
                ['Paid', total('paid')],
                ['To pay', total('outstanding')],
                [
                  'Overdue',
                  total(
                    'outstanding',
                    bills.filter((b) => b.status === 'Overdue'),
                  ),
                ],
              ] as const
            ).map(([label, amount]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{amount}</strong>
              </div>
            ))}
          </div>
          {shown.length ? (
            <>
              {canPost && (
                <label className="check term-all">
                  <Checkbox
                    checked={chosen.length === shown.length}
                    onCheckedChange={(on) =>
                      pick(
                        shown.map((x) => x.enrolmentId),
                        on === true,
                      )
                    }
                  />
                  Select all {shown.length}
                </label>
              )}
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Terms</th>
                      <th className="amount">To pay</th>
                      <th>Last reminded</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((x) => (
                      <tr key={x.enrolmentId}>
                        <td>
                          <span className="term-student">
                            {canPost && (
                              <Checkbox
                                aria-label={`Select ${x.student}`}
                                checked={picked.includes(x.enrolmentId)}
                                onCheckedChange={(on) => pick([x.enrolmentId], on === true)}
                              />
                            )}
                            <span>
                              <strong>{x.student}</strong>
                              <small>
                                {[x.admissionNo, x.section].filter(Boolean).join(' · ')}
                              </small>
                            </span>
                          </span>
                        </td>
                        <td data-label="Terms" className="wrap">
                          {x.bills.length ? (
                            <span className="term-bills">
                              {x.bills.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  className="term-bill"
                                  aria-label={`Open bill ${b.voucher}, ${b.label}, ${b.status}`}
                                  onClick={() => openBill(b.id)}
                                >
                                  <span className={'badge ' + tones[b.status]}>
                                    <i />
                                    {b.label}
                                  </span>
                                  <small>
                                    {exactMoney(b.outstanding || b.amount)} ·{' '}
                                    {b.outstanding
                                      ? (b.status === 'Overdue' ? 'was due ' : 'due ') +
                                        pretty(b.due)
                                      : 'paid'}
                                  </small>
                                </button>
                              ))}
                            </span>
                          ) : (
                            <small>Not billed yet</small>
                          )}
                        </td>
                        <td className="amount" data-label="To pay">
                          {exactMoney(owed(x))}
                        </td>
                        <td data-label="Last reminded">
                          {x.reminded ? pretty(x.reminded, true) : 'Never'}
                        </td>
                        <td>
                          {canPost && x.open > 0 && (
                            <button
                              className="text-action"
                              aria-label={`Set terms for ${x.student}`}
                              onClick={() => setSetting([x])}
                            >
                              Set terms
                            </button>
                          )}
                          {canPost && owed(x) > 0 && (
                            <button
                              className="text-action"
                              aria-label={`Remind the family of ${x.student}`}
                              onClick={() => setReminder(reminderFor([x]))}
                            >
                              Remind
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="finance-empty">
              {ready.students.length
                ? 'No students match this search.'
                : 'No students are placed in this class and academic year yet.'}
            </p>
          )}
          {setting && (
            <TermsDialog
              plan={ready.plan}
              today={ready.today}
              students={setting}
              close={() => setSetting(undefined)}
              done={finish}
            />
          )}
          {reminder && (
            <ReminderDialog {...reminder} close={() => setReminder(undefined)} done={finish} />
          )}
        </>
      )}
    </section>
  )
}
