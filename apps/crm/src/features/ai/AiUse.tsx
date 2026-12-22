import type { AiSettings } from '@campus/contracts'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { when } from '../security/SessionTable'
import { titleOf } from './providers'

const number = new Intl.NumberFormat('en-IN')

export function AiUse({ data: { used, dailyLimit, recent } }: { data: AiSettings }) {
  const tokens = used.tokensIn + used.tokensOut
  return (
    <section className="panel" aria-label="AI use">
      <div className="finance-heading">
        <div>
          <h2>Use</h2>
          <p>
            {number.format(used.today)} of {number.format(dailyLimit)} requests today,{' '}
            {number.format(used.month)} this month
            {tokens > 0 && ` (${number.format(tokens)} tokens)`}.
          </p>
        </div>
      </div>
      <Rows
        empty="No teacher has used AI yet."
        columns={['Teacher', 'Asked for', 'Provider', 'Result', 'When']}
        rows={recent.map((x) => ({
          key: x.id,
          cells: [
            x.name,
            x.feature,
            x.provider === 'Sample' ? 'Sample text' : `${titleOf(x.provider as never)}, ${x.model}`,
            <span
              key="status"
              className={
                'badge ' + (x.status === 'Done' ? 's4' : x.status === 'Failed' ? 's3' : 's2')
              }
            >
              {x.status}
            </span>,
            when(x.created),
          ],
        }))}
      />
    </section>
  )
}
