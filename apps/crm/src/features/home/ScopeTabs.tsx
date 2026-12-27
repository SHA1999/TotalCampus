import type { Permissions, WorkScope } from '@campus/contracts'
import { Tabs } from '@campus/ui'

const labels = { mine: 'My work', all: 'Everyone' } as const
export const seesEveryone = (p: Permissions) => p.crmAdmin || p.profiles.includes('CRM Manager')

export function ScopeTabs({
  scope,
  choose,
}: {
  scope: WorkScope
  choose: (scope: WorkScope) => void
}) {
  return (
    <Tabs
      values={Object.values(labels)}
      value={labels[scope]}
      select={(x) => choose(x === labels.all ? 'all' : 'mine')}
    />
  )
}
