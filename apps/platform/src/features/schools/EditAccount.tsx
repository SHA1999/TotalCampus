import { useState } from 'react'
import type { PlatformOperator, PlatformPlan, SchoolAccount } from '@campus/contracts'
import { DatePicker, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { day, exactMoney } from '@campus/workspace/lib/format'
import { priceOf } from '../plans/price'
import { plural } from '../shared/Shared'

const none = 'none'
export function EditAccount({
  account: x,
  close,
  done,
}: {
  account: SchoolAccount
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const plans = useQuery<PlatformPlan[]>('platform/plans')
  const team = useQuery<PlatformOperator[]>('platform/team')
  const [plan, setPlan] = useState(x.plan?.id ?? none)
  const [discount, setDiscount] = useState(String(x.discount))
  if (!plans.data || !team.data)
    return (
      <Dialog title="Edit account" close={close}>
        {plans.error || team.error ? (
          <div role="alert">{plans.error || team.error}</div>
        ) : (
          <LoadingPanel label="Plans" />
        )}
      </Dialog>
    )
  const chosen = plans.data.find((p) => p.id === plan)
  return (
    <ActionDialog
      title={'Edit ' + x.name}
      action="Save account"
      size="wide"
      close={close}
      submit={async (form) => {
        const field = (key: string) => String(form.get(key) ?? '').trim()
        await request('platform/schools/' + x.school, token, {
          version: x.version,
          planId: plan === none ? null : plan,
          discount: Number(discount),
          trialEnds: x.status === 'Trial' ? field('trialEnds') || null : x.trialEnds,
          manager: field('manager') === none ? null : field('manager'),
          contact: field('contact'),
          phone: field('phone'),
          email: field('email'),
          city: field('city'),
          note: field('note'),
        })
        done()
      }}
    >
      <label>
        Plan
        <Select
          label="Plan"
          value={plan}
          onChange={setPlan}
          options={[
            { value: none, label: 'No plan' },
            ...plans.data
              .filter((p) => p.active || p.id === x.plan?.id)
              .map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      </label>
      <label>
        Discount (%)
        <input
          type="number"
          required
          min={0}
          max={100}
          value={discount}
          onChange={(e) => setDiscount(e.target.value)}
        />
      </label>
      {chosen && (
        <p className="full finance-copy">
          {exactMoney(priceOf(chosen, x.students, Number(discount)))} a month for{' '}
          {plural(x.students, 'student')}, before GST. The price follows the number of students when
          you issue an invoice.
        </p>
      )}
      <label>
        Looked after by
        <Select
          label="Looked after by"
          name="manager"
          defaultValue={x.manager ?? none}
          options={[
            { value: none, label: 'Nobody yet' },
            ...team.data
              .filter((p) => p.active || p.login === x.manager)
              .map((p) => ({ value: p.login, label: p.name })),
          ]}
        />
      </label>
      {x.status === 'Trial' && (
        <DatePicker
          label="Trial ends"
          name="trialEnds"
          today={day()}
          defaultValue={x.trialEnds ?? undefined}
        />
      )}
      <label>
        Contact person
        <input name="contact" maxLength={120} defaultValue={x.contact} autoComplete="off" />
      </label>
      <label>
        Mobile number
        <input
          name="phone"
          inputMode="numeric"
          pattern="[6-9]\d{9}"
          data-pattern-message="Enter a 10-digit mobile number."
          defaultValue={x.phone}
          autoComplete="off"
        />
      </label>
      <label>
        Email
        <input
          name="email"
          type="email"
          maxLength={200}
          defaultValue={x.email}
          autoComplete="off"
        />
      </label>
      <label>
        City
        <input name="city" maxLength={80} defaultValue={x.city} autoComplete="off" />
      </label>
      <label className="full">
        Note for your team
        <textarea name="note" rows={3} maxLength={1000} defaultValue={x.note} />
      </label>
    </ActionDialog>
  )
}
