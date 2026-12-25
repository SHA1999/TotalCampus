import { useEffect, useState } from 'react'
import { BackHandler, Linking, StyleSheet, View } from 'react-native'
import { request } from '@campus/api-client'
import type { Bus, Buses, StartTripCommand, TripDirection } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { count } from '@campus/workspace/lib/lectures'
import { color } from '../theme'
import { Button, Heading, Note, TextButton, Txt } from '../screens/basics'
import { LiveBus, StopList } from '../screens/bus/LiveBus'
import { usePolled } from '../screens/bus/poll'
import { farFrom, nextWords, span, tripName } from '../screens/bus/words'
import { feel } from '../screens/feel'
import { firstName, joined, time } from '../screens/phone'
import { Sheet } from '../screens/Sheet'
import { useToken } from '../screens/store'
import {
  Card,
  Disclosure,
  Empty,
  Icon,
  Pending,
  Pill,
  Problem,
  Score,
  useAction,
} from '../screens/ui'
import { Page } from './Page'
import { startSharing, stopSharing, useSharing } from './share'

export function DriverApp() {
  const { data: session, signOut } = useWorkspace()
  const { data, error, reload } = usePolled<Buses>('driver/buses', 10)
  const driving = data?.buses.find((x) => x.trip)
  const loaded = !!data
  const trip = driving?.trip?.id
  const token = useToken()
  // A trip goes on after the app was closed. One that ended elsewhere stops the sharing here.
  useEffect(() => {
    if (!loaded) return
    if (trip) void startSharing(trip, token)
    else void stopSharing(token)
  }, [loaded, trip, token])
  // The trip whose map the driver has left for a moment.
  const [left, setLeft] = useState('')
  const open = !!trip && left !== trip
  useEffect(() => {
    if (!open) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setLeft(trip)
      return true
    })
    return () => back.remove()
  }, [open, trip])
  if (data && driving && open)
    return (
      <Drive
        bus={driving}
        map={data.map}
        error={error}
        reload={reload}
        back={() => setLeft(trip!)}
      />
    )
  return (
    <Page title={'Hello ' + firstName(session.operator)} sub={session.name} signOut={signOut}>
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : driving ? (
        <Card label={driving.route.name}>
          <Score
            start={<Icon name="bus" size={64} />}
            title={driving.route.name}
            sub={tripName(driving.trip!.direction) + ' on the road'}
          />
          <Button onPress={() => setLeft('')}>Open the trip</Button>
          <Note>Families and teachers can see where the bus is until you finish the trip.</Note>
        </Card>
      ) : data.buses.length ? (
        data.buses.map((bus) => <Route key={bus.route.id} bus={bus} reload={reload} />)
      ) : (
        <Empty icon="bus">
          You have no route yet. Ask the school office to choose you as its driver.
        </Empty>
      )}
    </Page>
  )
}

function Route({ bus, reload }: { bus: Bus; reload: () => Promise<void> }) {
  const token = useToken()
  const { busy, problem, run } = useAction()
  const { route, next, stops, today } = bus
  const riders = stops.reduce((sum, x) => sum + (x.riders ?? 0), 0)
  // The trip that is due today comes first. Early or extra trips stay possible.
  const first: TripDirection = next?.day === today ? next.direction : 'Pickup'
  const start = (direction: TripDirection) =>
    run(async () => {
      const id = crypto.randomUUID()
      const body: StartTripCommand = { id, routeId: route.id, direction }
      await request('driver/trips', token, body)
      feel.done()
      await reload()
    })
  const label = (x: TripDirection) =>
    x === 'Pickup' ? 'Start morning trip' : 'Start afternoon trip'
  const other = first === 'Pickup' ? 'Drop' : 'Pickup'
  return (
    <Card label={route.name}>
      <Score
        start={<Icon name="bus" size={64} />}
        title={route.name}
        sub={joined([route.place, count(stops.length, 'stop'), count(riders, 'student')])}
      />
      {next && <Note>{nextWords(next, today).line + '.'}</Note>}
      <Button disabled={busy} onPress={() => void start(first)}>
        {label(first)}
      </Button>
      <Button soft disabled={busy} onPress={() => void start(other)}>
        {label(other)}
      </Button>
      <Note>Families and teachers can see where the bus is until you finish the trip.</Note>
      <Problem>{problem}</Problem>
      <Disclosure title="Stops and times">
        <View style={{ gap: 8 }}>
          {stops.map((x) => (
            <Txt key={x.name} size={14.5}>
              {x.name}, {time(x.pickup)} and {time(x.drop)}, {count(x.riders ?? 0, 'student')}
            </Txt>
          ))}
        </View>
      </Disclosure>
    </Card>
  )
}

function Drive({
  bus,
  map,
  error,
  reload,
  back,
}: {
  bus: Bus
  map: string
  error: string
  reload: () => Promise<void>
  back: () => void
}) {
  const token = useToken()
  const sharing = useSharing()
  const { busy, problem, run } = useAction()
  const [ending, setEnding] = useState(false)
  const trip = bus.trip!
  const next = trip.stops[trip.passed]
  const path = `driver/trips/${trip.id}/`
  const pass = (passed: number) =>
    run(async () => {
      await request(path + 'stops', token, { passed })
      feel.choice()
      await reload()
    })
  const end = () =>
    run(async () => {
      await request(path + 'end', token, {})
      await stopSharing()
      feel.done()
      await reload()
    })
  const trouble = sharing.state === 'problem'
  return (
    <LiveBus bus={bus} map={map} back={back}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt size={14} weight={600} tone={color.muted}>
            {next ? 'Next stop' : tripName(trip.direction)}
          </Txt>
          <Heading level={1} size={27} weight={800}>
            {next ? next.name : 'All stops done'}
          </Heading>
          {next && (
            <Txt tone={color.muted}>
              {joined([
                next.time && 'Planned ' + time(next.time),
                next.riders !== null && count(next.riders, 'student'),
                next.minutes !== null && `${span(next.minutes)}, ${next.km}\u00a0km`,
              ])}
            </Txt>
          )}
        </View>
        <Pill tone={trouble ? 'bad' : sharing.state === 'on' ? 'solid' : 'quiet'}>
          {trouble ? 'Not sharing' : sharing.state === 'on' ? 'Sharing' : 'Starting'}
        </Pill>
      </View>
      {!!trip.far && (
        <Problem>
          {`You are far from ${farFrom(trip)}, about ${trip.far} km. Families see no time until you are near the route.`}
        </Problem>
      )}
      {trouble && (
        <>
          <Problem>{sharing.problem ?? ''}</Problem>
          <Button
            soft
            small
            onPress={() =>
              sharing.settings ? void Linking.openSettings() : void startSharing(trip.id, token)
            }
          >
            {sharing.settings ? 'Open settings' : 'Try again'}
          </Button>
        </>
      )}
      {next && (
        <Button disabled={busy} onPress={() => void pass(trip.passed + 1)}>
          {(next.school ? 'Reached the ' : 'Reached ') + (next.school ? 'school' : next.name)}
        </Button>
      )}
      <Button soft={!!next} disabled={busy} onPress={() => (next ? setEnding(true) : void end())}>
        Finish trip
      </Button>
      <Problem>{problem || error}</Problem>
      {sharing.open && <Note>Keep this app open on the screen during the trip.</Note>}
      <Disclosure title="All stops">
        <StopList bus={bus} />
        {trip.passed > 0 && (
          <TextButton disabled={busy} onPress={() => void pass(trip.passed - 1)}>
            Go back one stop
          </TextButton>
        )}
      </Disclosure>
      {ending && (
        <Sheet label="Finish trip" close={() => setEnding(false)}>
          {(dismiss) => (
            <>
              <Heading size={22} weight={800}>
                Finish the trip now?
              </Heading>
              <Note>
                {count(trip.stops.length - trip.passed, 'stop')} left. Families stop seeing the bus.
              </Note>
              <Button onPress={() => dismiss(() => void end())}>Finish trip</Button>
              <Button soft onPress={() => dismiss()}>
                Keep driving
              </Button>
            </>
          )}
        </Sheet>
      )}
    </LiveBus>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
})
