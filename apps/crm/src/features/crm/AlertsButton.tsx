import { useState } from 'react'
import { Bell } from 'lucide-react'
import { Button } from '@campus/ui'
import { stamp } from './format'
import type { CRMModel } from './useCRM'

// Leads assigned to me, family replies, tasks and missed deadlines.
export function AlertsButton({ model }: { model: CRMModel }) {
  const { crm, action, write } = model
  const [open, setOpen] = useState(false)
  const unread = crm.alerts.filter((a) => !a.read)
  if (!write) return null
  return (
    <div className="alerts">
      <Button
        variant="secondary"
        aria-expanded={open}
        aria-label={'Alerts, ' + unread.length + ' unread'}
        onClick={() => setOpen(!open)}
      >
        <Bell size={16} />
        Alerts{unread.length ? ' · ' + unread.length : ''}
      </Button>
      {open && (
        <section className="panel alerts-panel" aria-label="Alerts">
          <header className="flex">
            <b>Alerts</b>
            {unread.length > 0 && (
              <button
                className="text-action push"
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
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
