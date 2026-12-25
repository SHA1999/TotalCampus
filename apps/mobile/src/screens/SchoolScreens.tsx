import { Linking, StyleSheet, View } from 'react-native'
import { Phone as Call } from './glyphs'
import { useIsFocused } from '@react-navigation/native'
import type { Bus, FamilyBuses, FamilyChild, FamilyRecord } from '@campus/contracts'
import { listed } from '@campus/workspace/lib/child'
import { TurnOnAlerts } from '../alerts/TurnOn'
import { color } from '../theme'
import { Button, Heading, Note, Small, Txt } from './basics'
import { LiveBus } from './bus/LiveBus'
import { usePolled } from './bus/poll'
import { liveWords, nextWords } from './bus/words'
import { firstName, joined, longDay, shortDay, time, usePhone } from './phone'
import { useData } from './store'
import { Card, Empty, Icon, Initial, List, Pending, Pill, Row, Score, Screen } from './ui'

export const busesPath = 'portal/buses'
// The bus the bus page is about: the one of the child in its address, or the only one there is.
const busFor = (data?: FamilyBuses, child?: string) =>
  child
    ? data?.buses.find((x) => x.children.includes(child))
    : data?.buses.length === 1
      ? data.buses[0]
      : undefined
// Whether the bus page is a map that fills the screen.
export const onMap = (data?: FamilyBuses, child?: string) => !!busFor(data, child)?.trip
type Place = FamilyRecord['services'][number]

export function BusScreen() {
  const { family, child, parent, id, back } = usePhone()
  const { data, error, reload } = usePolled<FamilyBuses>(busesPath, 6, useIsFocused())
  const live = busFor(data, id)
  if (data && live?.trip)
    return (
      <LiveBus
        bus={live}
        riders={parent && family.children.length > 1 ? riders(family.children, live) : ''}
        map={data.map}
        error={error}
        back={back}
      />
    )
  const children = family.children.filter((x) => x.active)
  // One child, or children who all ride the same bus, need no list of buses.
  if (id || children.length < 2) return <ChildBus who={id ?? child.id} live={live} />
  if (data && live && live.children.length === children.length)
    return <ChildBus who={live.children[0]} live={live} names={riders(children, live)} />
  return (
    <Screen title="School bus" sub="All children">
      {!data ? <Pending error={error} reload={reload} /> : <BusList data={data} />}
    </Screen>
  )
}

// The names of the children on one bus.
export const riders = (children: FamilyChild[], bus: { children: string[] }) =>
  listed(children.filter((x) => bus.children.includes(x.id)).map((x) => firstName(x.name)))

function BusList({ data }: { data: FamilyBuses }) {
  const { family, go } = usePhone()
  const children = family.children.filter((x) => x.active)
  return (
    <>
      {data.buses.map((bus) => {
        const words = bus.trip
          ? liveWords(bus)
          : { title: bus.route.name, sub: bus.next ? nextWords(bus.next, bus.today).line : '' }
        return (
          <Card
            key={bus.children[0]}
            title={riders(children, bus)}
            aside={bus.trip && <Pill tone="solid">On the road</Pill>}
          >
            <Row
              start={<Icon name="bus" size={54} />}
              title={words.title}
              sub={joined([bus.trip && bus.route.name, words.sub])}
              open={() => go('bus', bus.children[0])}
            />
          </Card>
        )
      })}
      {children
        .filter((x) => !data.buses.some((bus) => bus.children.includes(x.id)))
        .map((x) => (
          <Card key={x.id} title={firstName(x.name)}>
            <Row
              start={<Icon name="bus" size={54} />}
              title="No live bus"
              sub="Bus or hostel place"
              open={() => go('bus', x.id)}
            />
          </Card>
        ))}
    </>
  )
}

// The bus or hostel place of one child, while no bus is on the road.
function ChildBus({
  who,
  live,
  names,
}: {
  who: string
  live?: Bus
  // Set when several children ride this bus.
  names?: string
}) {
  const { family, child: shown, parent } = usePhone()
  const child = family.children.find((x) => x.id === who) ?? shown
  const { data: record, error, reload } = useData<FamilyRecord>('portal/students/' + child.id)
  if (!record)
    return (
      <Screen title="School bus" sub={firstName(child.name)}>
        <Pending error={error} reload={reload} />
      </Screen>
    )
  const bus = record.services.find((x) => x.kind === 'Transport')
  const hostel = record.services.find((x) => x.kind === 'Hostel')
  return (
    <Screen
      title={bus || !hostel ? 'School bus' : 'Hostel'}
      sub={
        bus
          ? (parent ? (names ?? firstName(child.name)) + ', morning' : 'Morning') + ' and afternoon'
          : firstName(child.name)
      }
    >
      {!bus && !hostel && (
        <Empty icon="bus">
          {parent ? firstName(child.name) + ' has' : 'You have'} no bus or hostel place. The school
          office can add one.
        </Empty>
      )}
      {bus && (
        <>
          {live?.next && <NextBus bus={live} />}
          <Card label="Route">
            <Score start={<Icon name="bus" size={64} />} title={bus.name} sub={bus.place} />
          </Card>
          {bus.stop && (
            <Card title={bus.stop.name}>
              <View>
                <Stop
                  title={'Pickup at ' + time(bus.stop.pickup)}
                  sub="Be at the stop 5 minutes early"
                  first
                />
                <Stop title={'Drop at ' + time(bus.stop.drop)} sub={bus.stop.name} />
              </View>
            </Card>
          )}
          <TurnOnAlerts title="Know when the bus is near">
            Your phone tells you when the bus is about 10 minutes from the stop.
          </TurnOnAlerts>
          <Contact place={bus} role="Driver" />
        </>
      )}
      {hostel && (
        <>
          <Card label="Hostel">
            <Score start={<Initial name={hostel.name} />} title={hostel.name} sub={hostel.place} />
          </Card>
          <Contact place={hostel} role="Warden" />
        </>
      )}
    </Screen>
  )
}

// No map while no bus is on the road, only when the next one starts.
function NextBus({ bus: { next, today } }: { bus: Bus }) {
  const { small, big, sub } = nextWords(next!, today)
  return (
    <Card label="Next bus" style={styles.next}>
      <Pill tone={next!.late ? 'warn' : 'good'}>{small}</Pill>
      <Heading size={38} weight={800} style={{ letterSpacing: -1 }}>
        {big}
      </Heading>
      <Note style={{ textAlign: 'center' }}>{sub}</Note>
      {next!.stopTime && (
        <Txt weight={700} tone={color.green}>
          At your stop at {time(next!.stopTime)}
        </Txt>
      )}
    </Card>
  )
}

function Stop({ title, sub, first }: { title: string; sub: string; first?: boolean }) {
  return (
    <View style={[styles.stop, first && { paddingBottom: 20 }]}>
      {first && <View style={styles.road} />}
      <View style={[styles.dot, first && styles.start]} />
      <Txt weight={700}>{title}</Txt>
      <Small>{sub}</Small>
    </View>
  )
}

function Contact({ place, role }: { place: Place; role: string }) {
  if (!place.contact && !place.phone) return null
  const number = place.phone?.replace(/[^+\d]/g, '')
  return (
    <Card label={role}>
      <List>
        <Row
          start={<Initial name={place.contact || role} />}
          title={place.contact || role}
          sub={place.contact ? role : (place.phone ?? undefined)}
          end={
            number ? (
              <Button
                small
                role="link"
                icon={<Call size={16} color={color.white} />}
                onPress={() => void Linking.openURL('tel:' + number)}
              >
                Call
              </Button>
            ) : undefined
          }
        />
      </List>
    </Card>
  )
}

export function NoticesScreen() {
  const { family, school } = usePhone()
  const notices = [...family.notices].sort((a, b) => Number(b.pinned) - Number(a.pinned))
  return (
    <Screen title="Notices" sub={school}>
      {!notices.length && <Empty icon="notices">No notices right now.</Empty>}
      {notices.map((x) => (
        <Card key={x.id} label={x.title}>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <Icon name="notices" size={48} />
            <View style={{ flex: 1, gap: 5 }}>
              <View style={styles.tags}>
                {x.pinned && <Pill tone="solid">Pinned</Pill>}
                {x.eventOn ? (
                  <Pill>{longDay(x.eventOn)}</Pill>
                ) : (
                  <Small>{shortDay(x.starts)}</Small>
                )}
              </View>
              <Heading size={17}>{x.title}</Heading>
              <Txt tone={color.muted}>{x.body}</Txt>
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  next: { alignItems: 'center', gap: 6, paddingVertical: 22 },
  stop: { gap: 1, paddingLeft: 32 },
  dot: {
    position: 'absolute',
    top: 2,
    left: 0,
    width: 18,
    height: 18,
    borderWidth: 4,
    borderColor: '#aee3cb',
    borderRadius: 9,
    backgroundColor: color.white,
  },
  start: { borderColor: color.green, backgroundColor: color.green },
  road: {
    position: 'absolute',
    top: 10,
    bottom: -8,
    left: 8,
    width: 3,
    backgroundColor: '#aee3cb',
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
})
