import { useEffect, useRef, useState } from 'react'
import { Switch, View as Box } from 'react-native'
import {
  notificationChannels,
  notificationEvents,
  type FamilyInbox,
  type FamilyNotification,
  type NotificationChannel,
  type NotificationEvent,
  type PhoneTap,
} from '@campus/contracts'
import { request } from '@campus/api-client'
import { pretty } from '@campus/workspace/lib/format'
import { TurnOnAlerts } from '../alerts/TurnOn'
import { onTap } from '../alerts/push'
import { color } from '../theme'
import { Button, Heading, Small, Txt } from './basics'
import { usePhone } from './phone'
import type { View } from './route'
import { Sheet } from './Sheet'
import { useData, useStore, useToken } from './store'
import {
  Card,
  Empty,
  Icon,
  List,
  Pending,
  Problem,
  Row,
  Screen,
  Segments,
  styles,
  useAction,
  type IconName,
} from './ui'

// Pages that show the whole family need no other child.
const shared: View[] = ['fees', 'notices', 'messages', 'bus']
const kinds: Record<NotificationEvent, { icon: IconName; view: View }> = {
  Absence: { icon: 'attendance', view: 'attendance' },
  'Leave decision': { icon: 'leave', view: 'attendance' },
  'Fee due': { icon: 'fees', view: 'fees' },
  'Payment receipt': { icon: 'fees', view: 'fees' },
  'Result published': { icon: 'results', view: 'results' },
  Notice: { icon: 'notices', view: 'notices' },
  Message: { icon: 'messages', view: 'messages' },
  'Bus near': { icon: 'bus', view: 'bus' },
  'Bus arrived': { icon: 'bus', view: 'bus' },
}

export const alertIcon = (x: FamilyNotification) => kinds[x.event].icon

const unreadDot = { width: 9, height: 9, borderRadius: 5, backgroundColor: color.green }

// Opens what an alert is about and marks it read. A notice is read in full where the person is,
// because the Notices page lists every notice and drops the ones that have ended.
export function useOpenAlert() {
  const { child, parent, family, go, choose } = usePhone()
  const token = useToken()
  const { reload } = useData<FamilyInbox>('portal/notifications')
  const [notice, setNotice] = useState<{ title: string; body: string; date: string }>()
  const { busy, problem, run } = useAction()
  const read = (body: { ids?: string[] }) =>
    run(async () => {
      await request('portal/notifications/read', token, body)
      await reload()
    })
  const open = (x: FamilyNotification) => {
    if (!x.read) void read({ ids: [x.id] })
    if (x.event === 'Notice') return setNotice({ title: x.subject, body: x.body, date: x.created })
    openPage(x)
  }
  // An alert on the phone brings the notice or the conversation it is about.
  const openTap = (x: PhoneTap) => {
    const found = family.notices.find((y) => y.id === x.notice)
    if (found) return setNotice({ title: found.title, body: found.body, date: found.starts })
    if (x.thread && parent) return go('chat', x.thread)
    openPage(x)
  }
  const openPage = (x: { event: NotificationEvent; studentId: string }) => {
    // Messages are between the school and parents.
    if (x.event === 'Message' && !parent) return
    const { view } = kinds[x.event]
    if (view === 'bus') return go(view, x.studentId)
    if (
      !shared.includes(view) &&
      x.studentId !== child.id &&
      family.children.some((y) => y.id === x.studentId)
    )
      choose(x.studentId, view)
    else go(view)
  }
  const shown = notice && (
    <Sheet label={notice.title} close={() => setNotice(undefined)}>
      {(dismiss) => (
        <>
          <Heading size={22} weight={800}>
            {notice.title}
          </Heading>
          <Small>{pretty(notice.date)}</Small>
          <Txt size={16}>{notice.body}</Txt>
          <Button onPress={() => dismiss()}>Done</Button>
          <Button soft onPress={() => dismiss(() => go('notices'))}>
            See all notices
          </Button>
        </>
      )}
    </Sheet>
  )
  return { open, openTap, read, busy, problem, shown }
}

// Opens what a tapped phone alert is about, once the screens are there.
export function PhoneTaps({ school }: { school: string }) {
  const { openTap, shown } = useOpenAlert()
  const store = useStore()
  const latest = useRef(openTap)
  useEffect(() => {
    latest.current = openTap
  })
  useEffect(
    () =>
      onTap((tap) => {
        // The alert may be from a school that this phone has left.
        if (tap.school !== school) return
        latest.current(tap)
        void store.refresh()
      }),
    [school, store],
  )
  return shown
}

export function AlertsScreen() {
  const { data, error, reload } = useData<FamilyInbox>('portal/notifications')
  const [settings, setSettings] = useState(false)
  const { open, read, busy, problem, shown } = useOpenAlert()
  return (
    <Screen
      title="Alerts"
      sub={data ? (data.unread ? `${data.unread} unread` : 'You are up to date') : undefined}
    >
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          <TurnOnAlerts title="Alerts on this phone">
            Hear about the bus, absences, results and notices while the app is closed.
          </TurnOnAlerts>
          {data.notifications.length ? (
            <Card label="Alerts">
              <Problem>{problem}</Problem>
              <List>
                {data.notifications.map((x) => (
                  <Row
                    key={x.id}
                    start={<Icon name={alertIcon(x)} />}
                    title={x.subject}
                    sub={x.body}
                    end={
                      <Box style={{ alignSelf: 'flex-start', alignItems: 'flex-end', gap: 6 }}>
                        <Small size={12.5}>{pretty(x.created)}</Small>
                        {!x.read && <Box role="img" aria-label="Unread" style={unreadDot} />}
                      </Box>
                    }
                    open={() => open(x)}
                  />
                ))}
              </List>
            </Card>
          ) : (
            <Empty icon="notices">No alerts yet.</Empty>
          )}
          {data.unread > 0 && (
            <Button soft disabled={busy} onPress={() => void read({})}>
              Mark all read
            </Button>
          )}
          {data.preferences.length > 0 && (
            <Button soft onPress={() => setSettings(true)}>
              Choose how you hear from school
            </Button>
          )}
        </>
      )}
      {shown}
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
          <Heading size={22} weight={800}>
            How you hear from school
          </Heading>
          <Segments
            label="Channel"
            value={channel}
            choose={setChannel}
            options={notificationChannels.map((x) => ({ value: x, label: x }))}
          />
          <Problem>{problem}</Problem>
          <List>
            {notificationEvents.map((event) => {
              const x = inbox.preferences.find((y) => y.event === event && y.channel === channel)
              return (
                <Box key={event} style={styles.row}>
                  <Box style={styles.rowText}>
                    <Txt weight={600}>{event}</Txt>
                    {!x?.offered && <Small>The school does not send this here</Small>}
                  </Box>
                  <Switch
                    aria-label={`${event} by ${channel}`}
                    value={!!x?.offered && (moving?.event === event ? moving.enabled : x.enabled)}
                    disabled={!x?.offered || busy}
                    trackColor={{ true: color.green, false: color.field }}
                    thumbColor={color.white}
                    ios_backgroundColor={color.field}
                    onValueChange={(enabled) => {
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
                </Box>
              )
            })}
          </List>
          <Button onPress={() => dismiss()}>Done</Button>
        </>
      )}
    </Sheet>
  )
}
