import { Bell } from 'lucide-react'
import { Button, Popover } from '@campus/ui'
import { stamp } from './format'
import type { CRMModel } from './useCRM'

// Leads assigned to me, family replies, tasks and missed deadlines.
export function AlertsButton({ model }: { model: CRMModel }) {
  const { crm, action, write, busy } = model
  const unread = crm.alerts.filter((a) => !a.read)
  if (!write) return null
  return (
    <Popover
      label="Alerts"
      className="alerts-panel"
      trigger={
        <Button variant="secondary" aria-label={'Alerts, ' + unread.length + ' unread'}>
          <Bell size={16} />
          Alerts{unread.length ? ' · ' + unread.length : ''}
        </Button>
      }
    >
      <header className="flex">
        <b>Alerts</b>
        {unread.length > 0 && (
          <button
            className="text-action push"
            disabled={busy}
            onClick={() => action({ action: 'readAlerts', ids: [] }, 'All alerts read')}
          >
            Mark all read
          </button>
        )}
      </header>
      {!crm.alerts.length && <small>Nothing yet.</small>}
      {crm.alerts.map((a) => (
        <div key={a.id} className={'alert-item' + (a.read ? '' : ' unread')}>
          <span>{a.body}</span>
          <small>
            {a.kind} · {stamp(a.created)}
          </small>
          {a.lead && (
            <a
              className="text-action"
              href={'/admissions?lead=' + a.lead}
              onClick={() => {
                if (!a.read) action({ action: 'readAlerts', ids: [a.id] })
              }}
            >
              Open lead
            </a>
          )}
          {a.thread && (
            <a
              className="text-action"
              href={(a.office ? '/crm/support?request=' : '/erp/messages?thread=') + a.thread}
            >
              Open request
            </a>
          )}
        </div>
      ))}
    </Popover>
  )
}
