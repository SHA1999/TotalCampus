import { useState } from 'react'
import {
  notificationChannels,
  notificationEvents,
  type FamilyInbox,
  type FamilyNotification,
  type NotificationChannel,
  type NotificationEvent,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { usePhone } from './phone'
import type { View } from './route'
import { useData, useToken } from './store'
import {
  Card,
  Empty,
  Icon,
  Pending,
  Problem,
  Row,
  Screen,
  Segments,
  Sheet,
  useAction,
  type IconName,
} from './ui'

const kinds: Record<NotificationEvent, { icon: IconName; view: View }> = {
  Absence: { icon: 'attendance', view: 'attendance' },
  'Leave decision': { icon: 'leave', view: 'attendance' },
  'Fee due': { icon: 'fees', view: 'fees' },
  'Payment receipt': { icon: 'fees', view: 'fees' },
  'Result published': { icon: 'results', view: 'results' },
  Notice: { icon: 'notices', view: 'notices' },
  Message: { icon: 'messages', view: 'messages' },
}

export function AlertsScreen() {
  const { child, parent, family, go, choose } = usePhone()
  const token = useToken()
  const { data, error, reload } = useData<FamilyInbox>('portal/notifications')
  const [settings, setSettings] = useState(false)
  const { busy, problem, run } = useAction()
  const read = (body: { ids?: string[] }) =>
    run(async () => {
      await request('portal/notifications/read', token, body)
      await reload()
    })
  const open = (x: FamilyNotification) => {
    if (!x.read) void read({ ids: [x.id] })
    // Messages are between the school and parents.
    if (x.event === 'Message' && !parent) return
    go(kinds[x.event].view)
    if (x.studentId !== child.id && family.children.some((y) => y.id === x.studentId))
      choose(x.studentId)
  }
  return (
    <Screen
      title="Alerts"
      sub={data && (data.unread ? `${data.unread} unread` : 'You are up to date')}
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          {data.notifications.length ? (
            <Card label="Alerts">
              <Problem>{problem}</Problem>
              <ul className="m-list">
                {data.notifications.map((x) => (
                  <Row
                    key={x.id}
                    start={<Icon name={kinds[x.event].icon} />}
                    title={x.subject}
                    sub={x.body}
                    end={
                      <span className="m-when">
                        {pretty(x.created)}
                        {!x.read && <i role="img" aria-label="Unread" />}
                      </span>
                    }
                    open={() => open(x)}
                  />
                ))}
              </ul>
            </Card>
          ) : (
            <Empty icon="notices">No alerts yet.</Empty>
          )}
          {data.unread > 0 && (
            <button className="m-button soft" disabled={busy} onClick={() => void read({})}>
              Mark all read
            </button>
          )}
          {data.preferences.length > 0 && (
            <button className="m-button soft" onClick={() => setSettings(true)}>
              Choose how you hear from school
            </button>
          )}
        </>
      )}
      {settings && data && <Preferences inbox={data} close={() => setSettings(false)} />}
    </Screen>
  )
}

function Preferences({ inbox, close }: { inbox: FamilyInbox; close: () => void }) {
  const token = useToken()
  const { reload } = useData<FamilyInbox>('portal/notifications')
  const [channel, setChannel] = useState<NotificationChannel>('In-app')
  const { busy, problem, run } = useAction()
  // The switch moves at once. It goes back if the school's server refuses.
  const [moving, setMoving] = useState<{ event: NotificationEvent; enabled: boolean }>()
  return (
    <Sheet label="How you hear from school" close={close}>
      {(dismiss) => (
        <>
          <h2>How you hear from school</h2>
          <Segments
            label="Channel"
            value={channel}
            choose={setChannel}
            options={notificationChannels.map((x) => ({ value: x, label: x }))}
          />
          <Problem>{problem}</Problem>
          <ul className="m-list">
            {notificationEvents.map((event) => {
              const x = inbox.preferences.find((y) => y.event === event && y.channel === channel)
              return (
                <li key={event}>
                  <label className="m-row m-toggle">
                    <span className="m-row-text">
                      <strong>{event}</strong>
                      {!x?.offered && <small>The school does not send this here</small>}
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`${event} by ${channel}`}
                      checked={
                        !!x?.offered && (moving?.event === event ? moving.enabled : x.enabled)
                      }
                      disabled={!x?.offered || busy}
                      onChange={(input) => {
                        const enabled = input.target.checked
                        setMoving({ event, enabled })
                        void run(async () => {
                          await request('portal/notifications/preferences', token, {
                            event,
                            channel,
                            enabled,
                          })
                          await reload()
                        }).finally(() => setMoving(undefined))
                      }}
                    />
                  </label>
                </li>
              )
            })}
          </ul>
          <button className="m-button" onClick={dismiss}>
            Done
          </button>
        </>
      )}
    </Sheet>
  )
}
