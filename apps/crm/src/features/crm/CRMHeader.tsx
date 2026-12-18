import { availableLeads } from './format'
import { sources } from '@campus/contracts'
import { Download } from 'lucide-react'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { csv } from './csv'
import { crmPages } from '@campus/workspace/layouts/navigation'
import type { CRMModel } from './useCRM'

export function CRMHeader({ model }: { model: CRMModel }) {
  const {
    page,
    data,
    token,
    refresh,
    crm,
    admin,
    write,
    setNotice,
    failure,
    setFailure,
    tab,
    linked,
    setLinked,

    add,
    extra,
    sub,
  } = model
  const descriptions = [
    'Conversations and files for each admission lead.',
    'Guardian contacts, school partners and first-response deadlines.',
    'Track opportunities and forecast enrolment revenue.',
    'Plan work, assign owners and follow up on deadlines.',
    'Review calls, durations and private recordings.',
    'Monitor the admissions funnel and team performance.',
    'Manage connectors, templates, rules and school access.',
  ]

  return (
    <>
      <header className="heading">
        <div>
          {linked && (
            <button className="text-action" onClick={() => setLinked(undefined)}>
              ← Back to {page}
            </button>
          )}
          <h1>{sub}</h1>
          <p>{descriptions[crmPages.indexOf(sub)]}</p>
        </div>
        {write &&
          sub === 'Contacts' &&
          (tab === 'People' ? add('contact', 'New contact') : add('org', 'New organisation'))}
        {write && sub === 'Tasks' && add('task', 'New task')}
        {write &&
          sub === 'Deals' &&
          (availableLeads(data).length ? (
            add('deal', 'New deal')
          ) : (
            <small>All eligible leads already have deals.</small>
          ))}
        {sub === 'Reports' && admin && (
          <Button variant="secondary" onClick={() => csv(data)}>
            <Download size={16} />
            Export CSV
          </Button>
        )}
        {sub === 'Inbox' &&
          admin &&
          crm.connections.some((c) => c.provider === 'Gmail' && c.live && c.enabled) && (
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const r = await request<{ imported: number; checked: number }>(
                    'gmail/sync',
                    token,
                    {},
                  )
                  await refresh()
                  setNotice('Imported ' + r.imported + ' of ' + r.checked + ' messages')
                } catch (e) {
                  setFailure((e as Error).message)
                }
              }}
            >
              Sync Gmail
            </Button>
          )}
        {extra && tab === 'Templates' && add('template', 'New template')}
        {extra && tab === 'Rules' && crm.rules.length < sources.length && add('rule', 'New rule')}
        {extra && tab === 'Fields' && add('field', 'New field')}
        {data.permissions.schoolAdmin && extra && tab === 'Team' && add('staff', 'New member')}
      </header>
      {failure && <div role="alert">{failure}</div>}
    </>
  )
}
