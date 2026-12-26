'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { PlatformPlan } from '@campus/contracts'
import { Button, Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
  useNotice,
} from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney } from '@campus/workspace/lib/format'
import { count, Loading } from '../shared/Shared'
import { priceOf } from './price'
import '../shared/owner.css'

const sizes = [200, 500, 1000, 2000]
export function PlansPage() {
  const { data: workspace, version } = useWorkspace()
  const { data, error, reload } = useQuery<PlatformPlan[]>('platform/plans', version)
  const [editing, setEditing] = useState<PlatformPlan | 'new'>()
  const { setNotice, toast } = useNotice()
  if (!data) return <Loading {...{ error, reload }} label="Plans" />
  const manages = workspace.permissions.platform !== 'Viewer'
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Plans</h1>
          <p>What schools pay a month, before GST. Invoices already issued keep their price.</p>
        </div>
        {manages && (
          <Button onClick={() => setEditing('new')}>
            <Plus size={16} />
            Add plan
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Plans">
        {data.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Price a month</th>
                  <th>Covers</th>
                  {sizes.map((n) => (
                    <th key={n} className="amount">
                      {count(n)} students
                    </th>
                  ))}
                  <th className="amount">Schools</th>
                  <th aria-label="Change" />
                </tr>
              </thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id}>
                    <td className="wrap">
                      <strong>{p.name}</strong>{' '}
                      {!p.active && <span className="badge s1">Not offered</span>}
                      <small>{p.about}</small>
                    </td>
                    <td data-label="Price a month">
                      <div>
                        {p.base > 0 && exactMoney(p.base)}
                        {p.base > 0 && p.perStudent > 0 && ' plus '}
                        {p.perStudent > 0 && `${exactMoney(p.perStudent)} per student`}
                      </div>
                    </td>
                    <td data-label="Covers">
                      {p.studentLimit ? `Up to ${count(p.studentLimit)} students` : 'Any size'}
                    </td>
                    {sizes.map((n) => (
                      <td key={n} data-label={`${count(n)} students`} className="amount">
                        {p.studentLimit && n > p.studentLimit
                          ? 'Too large'
                          : exactMoney(priceOf(p, n))}
                      </td>
                    ))}
                    <td data-label="Schools" className="amount">
                      {count(p.schools)}
                    </td>
                    <td>
                      {manages && (
                        <button
                          className="text-action"
                          aria-label={'Edit ' + p.name}
                          onClick={() => setEditing(p)}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">Add a plan, then give it to a school to issue invoices.</p>
        )}
      </section>
      {editing && (
        <PlanDialog
          plan={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Plan saved')
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}

function PlanDialog({
  plan,
  close,
  done,
}: {
  plan?: PlatformPlan
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [active, setActive] = useState(plan?.active ?? true)
  return (
    <ActionDialog
      title={plan ? 'Edit ' + plan.name : 'Add a plan'}
      action="Save plan"
      close={close}
      submit={async (form, requestId) => {
        const field = (key: string) => String(form.get(key) ?? '').trim()
        await request('platform/plans', token, {
          id: plan?.id ?? requestId,
          version: plan?.version ?? 0,
          name: field('name'),
          about: field('about'),
          base: toPaise(field('base')),
          perStudent: toPaise(field('perStudent')),
          studentLimit: field('studentLimit') ? Number(field('studentLimit')) : null,
          active,
        })
        done()
      }}
    >
      <label className="full">
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={40}
          defaultValue={plan?.name}
          autoComplete="off"
        />
      </label>
      <label className="full">
        Who it is for
        <input name="about" maxLength={160} defaultValue={plan?.about} autoComplete="off" />
      </label>
      <label>
        Fixed price a month (₹)
        <input name="base" {...rupeeInput} defaultValue={plan ? toRupees(plan.base) : '0'} />
      </label>
      <label>
        Per student a month (₹)
        <input
          name="perStudent"
          {...rupeeInput}
          defaultValue={plan ? toRupees(plan.perStudent) : ''}
        />
      </label>
      <label className="full">
        Most students
        <input
          name="studentLimit"
          type="number"
          min={1}
          max={100000}
          placeholder="Any size"
          defaultValue={plan?.studentLimit ?? undefined}
        />
        <small>A school that grows past this keeps working. You are told on the overview.</small>
      </label>
      {plan && (
        <label className="full owner-check">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
          Offer this plan to more schools
        </label>
      )}
    </ActionDialog>
  )
}
