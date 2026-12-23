import { Phone as Call } from 'lucide-react'
import type { FamilyRecord } from '@campus/contracts'
import { firstName, longDay, shortDay, time, usePhone } from './phone'
import { Card, Empty, Icon, Initial, Pill, Row, Screen } from './ui'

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
            <div className="m-score">
              <Icon name="bus" size={64} />
              <div>
                <strong>{bus.name}</strong>
                <small>{bus.place}</small>
              </div>
            </div>
          </Card>
          {bus.stop && (
            <Card title={bus.stop.name}>
              <ol className="m-stops">
                <li>
                  <strong>Pickup at {time(bus.stop.pickup)}</strong>
                  <small>Be at the stop 5 minutes early</small>
                </li>
                <li>
                  <strong>Drop at {time(bus.stop.drop)}</strong>
                  <small>{bus.stop.name}</small>
                </li>
              </ol>
            </Card>
          )}
          <Contact place={bus} role="Driver" />
        </>
      )}
      {hostel && (
        <>
          <Card label="Hostel">
            <div className="m-score">
              <Initial name={hostel.name} />
              <div>
                <strong>{hostel.name}</strong>
                <small>{hostel.place}</small>
              </div>
            </div>
          </Card>
          <Contact place={hostel} role="Warden" />
        </>
      )}
    </Screen>
  )
}

function Contact({ place, role }: { place: Place; role: string }) {
  if (!place.contact && !place.phone) return null
  return (
    <Card label={role}>
      <ul className="m-list">
        <Row
          start={<Initial name={place.contact || role} />}
          title={place.contact || role}
          sub={place.contact ? role : place.phone}
          end={
            place.phone ? (
              <a className="m-button small" href={'tel:' + place.phone.replace(/[^+\d]/g, '')}>
                <Call size={16} aria-hidden /> Call
              </a>
            ) : undefined
          }
        />
      </ul>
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
          <article className="m-notice">
            <Icon name="notices" size={48} />
            <div>
              <span>
                {x.pinned && <Pill tone="solid">Pinned</Pill>}
                {x.eventOn ? (
                  <Pill>{longDay(x.eventOn)}</Pill>
                ) : (
                  <small>{shortDay(x.starts)}</small>
                )}
              </span>
              <h2>{x.title}</h2>
              <p>{x.body}</p>
            </div>
          </article>
        </Card>
      ))}
    </Screen>
  )
}
