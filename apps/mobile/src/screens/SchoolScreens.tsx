import { Linking, StyleSheet, View } from 'react-native'
import { Phone as Call } from './glyphs'
import type { FamilyRecord } from '@campus/contracts'
import { color } from '../theme'
import { Button, Heading, Small, Txt } from './basics'
import { firstName, longDay, shortDay, time, usePhone } from './phone'
import { Card, Empty, Icon, Initial, List, Pill, Row, Score, Screen } from './ui'

type Place = FamilyRecord['services'][number]

export function BusScreen() {
  const { record, child, parent } = usePhone()
  const bus = record.services.find((x) => x.kind === 'Transport')
  const hostel = record.services.find((x) => x.kind === 'Hostel')
  return (
    <Screen
      title={bus || !hostel ? 'School bus' : 'Hostel'}
      sub={
        bus
          ? (parent ? firstName(child.name) + ', morning' : 'Morning') + ' and afternoon'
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
