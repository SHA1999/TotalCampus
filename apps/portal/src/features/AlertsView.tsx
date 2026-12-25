'use client'
import { useState } from 'react'
import {
  notificationChannels,
  notificationEvents,
  type FamilyInbox,
  type FamilyPreference,
} from '@campus/contracts'
import { Button, Checkbox, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { when } from '@campus/workspace/lib/format'

// Alerts for every linked child, and the events this parent wants on each channel.
export function AlertsView({ changed }: { changed: () => void }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<FamilyInbox>('portal/notifications')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState('')
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="alerts" />
    )
  const act = async (key: string, path: string, body: unknown) => {
    setBusy(key)
    setProblem('')
    try {
      await request(path, token, body)
      await reload()
      changed()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy('')
    }
  }
  const find = (event: string, channel: string) =>
    data.preferences.find((p) => p.event === event && p.channel === channel) as FamilyPreference
  return (
    <>
      {problem && <div role="alert">{problem}</div>}
      <section className="panel" aria-label="Alerts">
        <div className="finance-heading">
          <div>
            <h2>Alerts</h2>
            <p>{data.unread ? `${data.unread} unread` : 'You are up to date.'}</p>
          </div>
          {data.unread > 0 && (
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() => void act('all', 'portal/notifications/read', {})}
            >
              {busy === 'all' ? <Working>Saving…</Working> : 'Mark all read'}
            </Button>
          )}
        </div>
        {data.notifications.length ? (
          <ul className="alert-list">
            {data.notifications.map((n) => (
              <li key={n.id} className={n.read ? undefined : 'unread'}>
                <span className="thread-top">
                  <strong>{n.subject}</strong>
                  <small>{when(n.created)}</small>
                </span>
                <p>{n.body}</p>
                <span className="thread-who">
                  {n.event} · {n.student}
                  {!n.read && (
                    <button
                      className="text-action"
                      disabled={!!busy}
                      aria-label={'Mark read: ' + n.subject}
                      onClick={() => void act(n.id, 'portal/notifications/read', { ids: [n.id] })}
                    >
                      {busy === n.id ? <Working>Saving…</Working> : 'Mark read'}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="finance-empty">No alerts yet.</p>
        )}
      </section>
      {data.preferences.length > 0 && (
        <section className="panel" aria-label="Alert settings">
          <div className="finance-heading">
            <div>
              <h2>Alert settings</h2>
              <p>Choose how you hear about each event. Greyed boxes are not sent by the school.</p>
            </div>
          </div>
          <div className="table-wrap finance-table preference-table">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  {notificationChannels.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {notificationEvents.map((event) => (
                  <tr key={event}>
                    <td>{event}</td>
                    {notificationChannels.map((channel) => {
                      const p = find(event, channel)
                      const key = event + channel
                      return (
                        <td key={channel} data-label={channel}>
                          <Checkbox
                            aria-label={`${event} by ${channel}`}
                            // The box shows the choice at once. It goes back if the server refuses it.
                            checked={p.offered && (busy === key ? !p.enabled : p.enabled)}
                            disabled={!p.offered || !!busy}
                            onCheckedChange={(value) =>
                              void act(key, 'portal/notifications/preferences', {
                                event,
                                channel,
                                enabled: value === true,
                              })
                            }
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}
