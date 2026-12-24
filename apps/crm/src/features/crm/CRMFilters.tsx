import { Search } from 'lucide-react'
import { leadOwners } from '@campus/contracts'
import { Tabs, Select } from '@campus/ui'
import type { CRMModel } from './useCRM'

export function CRMFilters({ model }: { model: CRMModel }) {
  const { data, crm, query, setQuery, tab, setTab, filter, setFilter, sub, counts } = model
  return (
    <>
      {sub !== 'Reports' && (
        <div className="flex crm-bar">
          {sub === 'Contacts' && (
            <Tabs values={['People', 'Organisations', 'Duplicates']} value={tab} select={setTab} />
          )}
          {sub === 'Tasks' && (
            <Tabs
              values={['Open', 'Today', 'Overdue', 'Completed', 'All', 'Needs sending']}
              value={tab}
              select={setTab}
              counts={counts}
            />
          )}
          {sub === 'Calls' && (
            <Tabs
              values={['All', 'Inbound', 'Outbound', 'Missed', 'Recordings']}
              value={tab}
              select={setTab}
            />
          )}
          {sub === 'CRM settings' ? (
            <Tabs
              values={[
                'Connectors',
                'Messaging',
                'Templates',
                'Rules',
                'Automation',
                'Lead capture',
                'Campaigns',
                'Fields',
                ...(data.permissions.schoolAdmin ? ['Team'] : []),
              ]}
              value={tab}
              select={setTab}
            />
          ) : (
            <label className="search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search CRM"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={'Search ' + sub.toLowerCase() + '…'}
              />
            </label>
          )}
          {((sub === 'Contacts' && tab === 'People') ||
            (sub === 'Tasks' && tab !== 'Needs sending') ||
            sub === 'Deals') && (
            <Select
              label="Filter owner"
              value={filter}
              onChange={setFilter}
              options={[
                'All owners',
                ...leadOwners(crm.team).map((t) => ({ value: t.login, label: t.name })),
              ]}
            />
          )}
          {sub === 'Inbox' && (
            <small className="push">
              {counts.overdue ?? 0} overdue responses · {counts.leads ?? 0} leads
            </small>
          )}
        </div>
      )}
    </>
  )
}
