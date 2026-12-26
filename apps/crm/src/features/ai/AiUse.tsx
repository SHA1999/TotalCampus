import type { AiSettings, AiTrouble } from '@campus/contracts'
import { Rows } from '@campus/workspace/features/forms/Rows'
import { when } from '../security/SessionTable'
import { titleOf } from './providers'

// Short enough for the table. The teacher saw a longer message.
const reasons: Record<AiTrouble, string> = {
  Key: 'The provider refused the key',
  Model: 'The provider does not accept this model',
  Busy: 'The account reached a limit or has no credit',
  Crowded: 'The provider was too busy',
  Declined: 'The AI declined the topic',
  Long: 'The answer was too long',
  Unreadable: 'The answer was not usable',
  Down: 'The provider did not answer',
}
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
        empty="Nobody has used AI yet."
        columns={['Person', 'Asked for', 'Provider', 'Result', 'When']}
        rows={recent.map((x) => ({
          key: x.id,
          cells: [
            x.name,
            x.feature === 'Try-out' ? 'Test by an administrator' : x.feature,
            x.provider === 'Sample' ? 'Sample text' : `${titleOf(x.provider as never)}, ${x.model}`,
            <span key="status" className="ai-result">
              <span
                className={
                  'badge ' + (x.status === 'Done' ? 's4' : x.status === 'Failed' ? 's3' : 's2')
                }
              >
                {x.status}
              </span>
              {x.trouble && <small>{reasons[x.trouble]}</small>}
            </span>,
            when(x.created),
          ],
        }))}
      />
    </section>
  )
}
