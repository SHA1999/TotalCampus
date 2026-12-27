import { Download } from 'lucide-react'
import { Button, Select, Working } from '@campus/ui'
import { leadOwners } from '@campus/contracts'
import { request } from '@campus/api-client'
import { csv } from './csv'
import { periods } from './reportFormat'
import { crmPages } from '@campus/workspace/layouts/navigation'
import { useWork } from '@campus/workspace/lib/useWork'
import type { CRMModel } from './useCRM'
import { AlertsButton } from './AlertsButton'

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
  const { working, run } = useWork()
  const descriptions = [
    'Conversations and files for each admission lead.',
    '',
    'Guardian contacts, school partners and first-response deadlines.',
    'Track opportunities and forecast enrolment revenue.',
    'Plan work, assign owners and follow up on deadlines.',
    'Review calls, durations and private recordings.',
    'Monitor the admissions funnel and team performance.',
    'Manage connectors, templates, rules and school access.',
  ]

  return (
    <>
      <header
        className={
          'heading' +
          (sub === 'Reports'
            ? ' report-heading'
            : sub === 'CRM settings'
              ? ' settings-heading'
              : '')
        }
      >
        <div>
          {linked && (
            <button className="text-action" onClick={() => setLinked(undefined)}>
              ← Back to {page}
            </button>
          )}
          <h1>{sub}</h1>
          <p>{descriptions[crmPages.indexOf(sub)]}</p>
        </div>
        {sub !== 'Reports' && <AlertsButton model={model} />}
        {write &&
          sub === 'Contacts' &&
          tab !== 'Duplicates' &&
          (tab === 'People' ? add('contact', 'New contact') : add('org', 'New organisation'))}
        {write && sub === 'Tasks' && add('task', 'New task')}
        {write && sub === 'Deals' && add('deal', 'New deal')}
        {sub === 'Reports' && (
          <div className="report-filters">
            <Select
              label="Report period"
              value={model.period}
              onChange={model.setPeriod}
              options={periods(model.years)}
            />
            <Select
              label="Counsellor"
              value={model.filter}
              onChange={model.setFilter}
              options={[
                { value: 'All owners', label: 'All counsellors' },
                ...leadOwners(crm.team).map((t) => ({ value: t.login, label: t.name })),
              ]}
            />
          </div>
        )}
        {sub === 'Reports' && admin && (
          <Button
            variant="secondary"
            onClick={() =>
              void csv(data, token, model.period, model.filter).catch((e) => setFailure(e.message))
            }
          >
            <Download size={16} />
            Export CSV
          </Button>
        )}
        {/* The filters and the export belong together, so Alerts follows them here. */}
        {sub === 'Reports' && <AlertsButton model={model} />}
        {sub === 'Inbox' &&
          admin &&
          crm.connections
            .filter(
              (c) => (c.provider === 'Gmail' || c.provider === 'Outlook') && c.live && c.enabled,
            )
            .map((c) => (
              <Button
                key={c.provider}
                variant="secondary"
                disabled={!!working}
                onClick={() =>
                  run(c.provider, async () => {
                    try {
                      const r = await request<{
                        imported: number
                        waiting: number
                        checked: number
                      }>(c.provider.toLowerCase() + '/sync', token, {})
                      await refresh()
                      setNotice(
                        r.checked
                          ? `${r.imported} added to conversations · ${r.waiting} from new senders`
                          : 'No new email',
                      )
                    } catch (e) {
                      setFailure((e as Error).message)
                    }
                  })
                }
              >
                {working === c.provider ? <Working>Syncing…</Working> : 'Sync ' + c.provider}
              </Button>
            ))}
        {extra && tab === 'Templates' && add('template', 'New template')}
        {extra && tab === 'Answers' && add('answer', 'New answer')}
        {extra && tab === 'Rules' && add('rule', 'New rule')}
        {extra && tab === 'Campaigns' && add('campaign', 'New campaign')}
        {extra && tab === 'Fields' && add('field', 'New field')}
        {data.permissions.schoolAdmin && extra && tab === 'Team' && add('staff', 'New member')}
      </header>
      {(failure || model.loadError) && <div role="alert">{failure || model.loadError}</div>}
    </>
  )
}
