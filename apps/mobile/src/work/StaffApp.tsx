import { useEffect, useState } from 'react'
import { BackHandler } from 'react-native'
import type { Bus, Buses } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LiveBus } from '../screens/bus/LiveBus'
import { usePolled } from '../screens/bus/poll'
import { freshness, liveWords, nextWords } from '../screens/bus/words'
import { joined } from '../screens/phone'
import { Card, Empty, Icon, List, Pending, Pill, Row } from '../screens/ui'
import { Page } from './Page'

// Teachers and the office see every bus of the school.
export function StaffApp() {
  const { data: session, signOut } = useWorkspace()
  const [chosen, setChosen] = useState('')
  const { data, error, reload } = usePolled<Buses>('transport/buses', chosen ? 6 : 15)
  const bus = data?.buses.find((x) => x.route.id === chosen && x.trip)
  const open = !!bus
  useEffect(() => {
    if (!open) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setChosen('')
      return true
    })
    return () => back.remove()
  }, [open])
  if (data && bus)
    return <LiveBus bus={bus} map={data.map} error={error} back={() => setChosen('')} />
  const live = data?.buses.filter((x) => x.trip) ?? []
  const waiting = data?.buses.filter((x) => !x.trip) ?? []
  return (
    <Page title="School buses" sub={session.name} signOut={signOut}>
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : !data.buses.length ? (
        <Empty icon="bus">No bus routes yet. The school office adds them under Transport.</Empty>
      ) : (
        <>
          {live.length > 0 && (
            <Card title="On the road now">
              <List>
                {live.map((x) => (
                  <Row
                    key={x.route.id}
                    start={<Icon name="bus" />}
                    title={x.route.name}
                    sub={liveLine(x)}
                    end={
                      <Pill tone={freshness(x).old ? 'warn' : 'solid'}>{freshness(x).text}</Pill>
                    }
                    open={() => setChosen(x.route.id)}
                  />
                ))}
              </List>
            </Card>
          )}
          {waiting.length > 0 && (
            <Card title="Not on the road">
              <List>
                {waiting.map((x) => (
                  <Row
                    key={x.route.id}
                    start={<Icon name="bus" />}
                    title={x.route.name}
                    sub={joined([
                      x.next ? nextWords(x.next, x.today).line : 'No trips planned',
                      x.route.contact,
                    ])}
                  />
                ))}
              </List>
            </Card>
          )}
        </>
      )}
    </Page>
  )
}
const liveLine = (bus: Bus) => {
  const { title, sub } = liveWords(bus)
  return joined([title, sub])
}
