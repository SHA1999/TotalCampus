import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Bus } from '@campus/contracts'
import { count } from '@campus/workspace/lib/lectures'
import { color, lifted } from '../../theme'
import { Button, Heading, Press, Round, Small, Txt } from '../basics'
import { Check, ChevronLeft, LocateFixed, Phone as Call } from '../glyphs'
import { joined, time } from '../phone'
import { Disclosure, Initial, Pill, Row } from '../ui'
import { mapMessage, type MapHandle } from './map'
import { MapView } from './MapView'
import { freshness, liveWords, span } from './words'

// A map over the whole screen with the bus on it, and a panel that says how long it still takes.
export function LiveBus({
  bus,
  riders,
  map,
  error,
  back,
  children,
}: {
  bus: Bus
  // The children on it, for a parent with several.
  riders?: string
  map: string
  // Set while the newest place could not be loaded.
  error?: string
  back?: () => void
  // The driver's own panel.
  children?: ReactNode
}) {
  const { top, bottom } = useSafeAreaInsets()
  const [tall, setTall] = useState(260)
  const [away, setAway] = useState(false)
  const [bare, setBare] = useState(false)
  const handle = useRef<MapHandle>(null)
  const message = useMemo(
    () => mapMessage(bus, map, { top: top + 84, bottom: tall + 40 }),
    [bus, map, top, tall],
  )
  return (
    <View role="main" style={styles.page}>
      <MapView
        ref={handle}
        message={message}
        told={(what) => (what === 'moved' ? setAway(true) : setBare(true))}
      />
      {back && (
        <Round aria-label="Back" onPress={back} style={[styles.float, { top: top + 14, left: 16 }]}>
          <ChevronLeft size={22} color={color.text} />
        </Round>
      )}
      {away && (
        <Press
          onPress={() => {
            setAway(false)
            handle.current?.center()
          }}
          style={[styles.float, styles.center, { top: top + 14, right: 16 }]}
        >
          <LocateFixed size={18} color={color.green} />
          <Txt size={14} weight={700} tone={color.green}>
            Show bus
          </Txt>
        </Press>
      )}
      <View style={styles.panel} onLayout={({ nativeEvent }) => setTall(nativeEvent.layout.height)}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.inside, { paddingBottom: 18 + bottom }]}
        >
          {children ?? <Riders bus={bus} names={riders} error={error} />}
          {bare && <Small>The map pictures cannot load. The times still update.</Small>}
        </ScrollView>
      </View>
    </View>
  )
}

function Riders({ bus, names, error }: { bus: Bus; names?: string; error?: string }) {
  const { title, sub } = liveWords(bus)
  const { text, old } = freshness(bus)
  const { contact, phone, place, name } = bus.route
  const number = phone.replace(/[^+\d]/g, '')
  return (
    <>
      <View style={styles.head}>
        <View style={styles.words} aria-live="polite">
          {!!names && (
            <Txt weight={700} tone={color.green}>
              {names}
            </Txt>
          )}
          <Heading level={1} size={27} weight={800}>
            {title}
          </Heading>
          {!!sub && <Txt tone={color.muted}>{sub}</Txt>}
        </View>
        <Pill tone={old || error ? 'warn' : 'solid'}>{error ? 'No connection' : text}</Pill>
      </View>
      <Way bus={bus} />
      <Row
        start={<Initial name={contact || 'Driver'} />}
        title={contact || 'Driver'}
        sub={joined([place, name])}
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
      <Disclosure title="All stops">
        <StopList bus={bus} />
      </Disclosure>
    </>
  )
}

// One piece for each stop, filled up to where the bus is.
function Way({ bus: { trip, stop } }: { bus: Bus }) {
  const { stops, passed } = trip!
  return (
    <View
      accessible
      role="img"
      aria-label={`${passed} of ${count(stops.length, 'stop')} done`}
      style={styles.way}
    >
      {stops.map((x, i) => (
        <View
          key={x.name + i}
          style={[
            styles.piece,
            i < passed && { backgroundColor: color.green },
            i >= passed && x.name === stop && { backgroundColor: '#efa51f' },
          ]}
        />
      ))}
    </View>
  )
}

export function StopList({ bus: { trip, stop } }: { bus: Bus }) {
  const { stops, passed } = trip!
  return (
    <View role="list" aria-label="Stops">
      {stops.map((x, i) => {
        const done = i < passed
        return (
          <View key={x.name + i} role="listitem" style={styles.stop}>
            {i < stops.length - 1 && (
              <View style={[styles.road, i < passed - 1 && { backgroundColor: color.green }]} />
            )}
            <View
              style={[
                styles.dot,
                done && { borderColor: color.green, backgroundColor: color.green },
                !done && x.name === stop && { borderColor: '#efa51f' },
              ]}
            >
              {done && <Check size={11} strokeWidth={4} color={color.white} />}
            </View>
            <View style={styles.words}>
              <Txt weight={x.name === stop ? 800 : 600} tone={done ? color.muted : color.text}>
                {x.name === stop ? x.name + ' (your stop)' : x.name}
              </Txt>
              <Small>
                {joined([
                  x.time && 'Planned ' + time(x.time),
                  x.riders !== null && count(x.riders, 'student'),
                ])}
              </Small>
            </View>
            <Txt size={14} weight={600} tone={done ? color.muted : color.green}>
              {done ? 'Done' : x.minutes === null ? '' : span(x.minutes)}
            </Txt>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#e9eef0', justifyContent: 'flex-end' },
  float: {
    position: 'absolute',
    zIndex: 2,
    backgroundColor: color.white,
    borderRadius: 999,
    boxShadow: lifted,
  },
  center: { minHeight: 44, paddingHorizontal: 16, gap: 7 },
  panel: {
    maxHeight: '62%',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    backgroundColor: color.white,
    boxShadow: '0px -10px 30px rgba(15, 27, 51, 0.14)',
  },
  inside: { paddingTop: 22, paddingHorizontal: 20, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  words: { flex: 1, gap: 2 },
  way: { flexDirection: 'row', gap: 4 },
  piece: { flex: 1, height: 6, borderRadius: 3, backgroundColor: color.track },
  stop: { flexDirection: 'row', gap: 12, minHeight: 52, paddingBottom: 10 },
  dot: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderWidth: 4,
    borderColor: '#aee3cb',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
  },
  road: {
    position: 'absolute',
    top: 14,
    bottom: -8,
    left: 8.5,
    width: 3,
    backgroundColor: '#aee3cb',
  },
})
