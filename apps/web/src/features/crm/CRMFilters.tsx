import { Search } from 'lucide-react'
import { Tabs } from '@campus/ui'
import type { CRMModel } from '@/features/crm/useCRM'

export function CRMFilters({ model }: { model: CRMModel }) {
  const { data, crm, query, setQuery, tab, setTab, filter, setFilter, sub, count } = model
  return (
    <>
      {sub !== 'Reports' && (
        <div className="flex crm-bar">
          {sub === 'Contacts' && (
            <Tabs values={['People', 'Organisations']} value={tab} select={setTab} />
          )}
          {sub === 'Tasks' && (
            <Tabs
              values={['Open', 'Today', 'Overdue', 'Completed', 'All']}
              value={tab}
              select={setTab}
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
              values={['Connectors', 'Templates', 'Rules', 'Fields', 'Team']}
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
          {((sub === 'Contacts' && tab === 'People') || sub === 'Tasks' || sub === 'Deals') && (
            <select
              aria-label="Filter owner"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option>All owners</option>
              {crm.team
                .filter((t) => t.role !== 'Viewer')
                .map((t) => (
                  <option key={t.login} value={t.login}>
                    {t.name}
                  </option>
                ))}
            </select>
          )}
          {sub === 'Inbox' && (
            <small className="push">
              {count} overdue responses · {data.enquiries.length} enquiries
            </small>
          )}
        </div>
      )}
    </>
  )
}
