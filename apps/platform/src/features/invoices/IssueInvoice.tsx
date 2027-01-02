import { useState } from 'react'
import {
  invoiceMonths,
  type PlatformInvoice,
  type PlatformSettings,
  type SchoolAccount,
} from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { day, exactMoney } from '@campus/workspace/lib/format'
import { plural } from '../shared/Shared'
import { startMonths } from './period'

export function IssueInvoice({
  schools,
  close,
  done,
}: {
  schools: SchoolAccount[]
  close: () => void
  done: (invoice: PlatformInvoice) => void
}) {
  const { token } = useWorkspace()
  const settings = useQuery<PlatformSettings>('platform/settings').data
  const billable = schools.filter((x) => x.plan && x.monthly > 0)
  const [school, setSchool] = useState(billable[0]?.school)
  const [month, setMonth] = useState(day().slice(0, 7))
  const [months, setMonths] = useState('1')
  const x = billable.find((s) => s.school === school)
  const amount = (x?.monthly ?? 0) * Number(months)
  const tax = settings ? Math.round((amount * settings.gst) / 100) : 0
  return (
    <ActionDialog
      title="Issue an invoice"
      action="Issue invoice"
      close={close}
      disabled={!x || !settings}
      submit={async (_, id) =>
        done(
          await request<PlatformInvoice>('platform/invoices', token, {
            id,
            school,
            month,
            months: Number(months),
          }),
        )
      }
    >
      {!x ? (
        <p className="full finance-copy">
          {schools.length === 1
            ? `${schools[0].name} has nothing to pay. Give it a plan with a price under Edit account.`
            : 'No school has a plan with a price yet. Open a school and choose one under Edit account.'}
        </p>
      ) : (
        <>
          <label className="full">
            School
            <Select
              label="School"
              value={school}
              onChange={setSchool}
              options={billable.map((s) => ({ value: s.school, label: s.name }))}
            />
          </label>
          <label>
            First month
            <Select
              label="First month"
              value={month}
              onChange={setMonth}
              options={startMonths(day())}
            />
          </label>
          <label>
            Covers
            <Select
              label="Covers"
              value={months}
              onChange={setMonths}
              options={invoiceMonths.map((n) => ({ value: String(n), label: plural(n, 'month') }))}
            />
          </label>
          {x.ownServer && (
            <p className="full finance-copy">
              Any price per student is left out, because the students are on the school’s own server
              and are not counted here.
            </p>
          )}
          {settings && (
            <dl className="full owner-sum">
              <dt>
                {x.plan!.name}
                {x.ownServer ? ', fixed price only' : ` for ${plural(x.students, 'student')}`}
                {x.discount > 0 && `, less ${x.discount}%`}
              </dt>
              <dd>{exactMoney(amount)}</dd>
              <dt>GST at {settings.gst}%</dt>
              <dd>{exactMoney(tax)}</dd>
              <dt>Total, due in {plural(settings.dueDays, 'day')}</dt>
              <dd>
                <strong>{exactMoney(amount + tax)}</strong>
              </dd>
            </dl>
          )}
        </>
      )}
    </ActionDialog>
  )
}
