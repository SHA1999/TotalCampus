'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type {
  ServiceCommand,
  ServiceGroup,
  ServiceKind,
  ServiceStop,
  TransportSetup,
} from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
  useReport,
} from '@campus/workspace/features/forms/shared'

import { OneOrAllBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { GstSelect, useGst } from '../billing/GstSelect'
import { MapPicker, placeText, readPlace, tryPlace } from './MapPicker'

// `where` is the map location as it is typed.
type Line = Pick<ServiceStop, 'name' | 'pickup' | 'drop'> & { key: number; where: string }
type Props = {
  kind: ServiceKind
  group?: ServiceGroup
  close: () => void
  done: () => void
}

export function GroupDialog(props: Props) {
  return props.kind === 'Transport' ? <RouteDialog {...props} /> : <Fields {...props} />
}
function RouteDialog(props: Props) {
  const { data, error } = useReport<TransportSetup>('erp/transport')
  // Without the map a route can still be edited.
  if (!data && !error) return <LoadingOverlay />
  return <Fields {...props} setup={data} />
}

function Fields({ kind, group, close, done, setup }: Props & { setup?: TransportSetup }) {
  const { token } = useWorkspace()
  const taxed = useGst()
  const bus = kind === 'Transport'
  const next = useRef(100)
  const [stops, setStops] = useState<Line[]>(() =>
    (group?.stops ?? (bus ? [{ name: '', pickup: '', drop: '', place: null }] : [])).map(
      ({ name, pickup, drop, place }, key) => ({
        name,
        pickup,
        drop,
        where: placeText(place),
        key,
      }),
    ),
  )
  // The stop that a click on the map places.
  const [active, setActive] = useState(0)
  // The branch the bus goes to.
  const [branch, setBranch] = useState(group?.branchId ?? '')
  const school = setup?.schools.find((x) => (branch ? x.branchId === branch : x.main))
  const at = Math.min(active, stops.length - 1)
  const change = (key: number, fields: Partial<Line>) =>
    setStops(stops.map((stop) => (stop.key === key ? { ...stop, ...fields } : stop)))
  return (
    <ActionDialog
      title={`${group ? 'Edit' : 'New'} ${bus ? 'route' : 'room'}`}
      action={bus ? 'Save route' : 'Save room'}
      size={bus ? 'wide' : undefined}
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const body = {
          id: group?.id ?? id,
          kind,
          name: text('name'),
          place: text('place'),
          contact: text('contact'),
          phone: text('phone'),
          capacity: Number(text('capacity')),
          fee: toPaise(text('fee')),
          gst: taxed ? Number(text('gst')) : (group?.gst ?? 0),
          driver: text('driver') || null,
          branchId: text('branch') || null,
          stops: stops.map(({ name, pickup, drop, where }) => ({
            name,
            pickup,
            drop,
            place: readPlace(where),
          })),
          active: text('status') !== 'Inactive',
          version: group?.version ?? 0,
        } satisfies ServiceCommand
        await request('erp/services', token, body)
        done()
      }}
    >
      <label>
        {bus ? 'Route name' : 'Room'}
        <input
          name="name"
          required
          maxLength={80}
          placeholder={bus ? 'North route' : '101'}
          defaultValue={group?.name}
        />
      </label>
      <label>
        {bus ? 'Vehicle number' : 'Building'}
        <input
          name="place"
          maxLength={80}
          placeholder={bus ? '' : 'Block A'}
          defaultValue={group?.place}
        />
      </label>
      <OneOrAllBranches current={group?.branchId} onChange={setBranch}>
        {bus && !branch && 'The bus goes to the main branch.'}
        {bus && branch && !school?.place && 'Set the school location of this branch first.'}
      </OneOrAllBranches>
      <label>
        {bus ? 'Driver' : 'Warden'}
        <input name="contact" maxLength={80} defaultValue={group?.contact} />
      </label>
      <label>
        Phone
        <input name="phone" type="tel" maxLength={20} defaultValue={group?.phone} />
      </label>
      <label>
        {bus ? 'Seats' : 'Beds'}
        <input
          name="capacity"
          type="number"
          required
          min={1}
          max={500}
          defaultValue={group?.capacity}
        />
      </label>
      <label>
        Fee for each bill (₹)
        <input {...rupeeInput} name="fee" defaultValue={toRupees(group?.fee ?? 0)} />
        <small>Use 0 for no charge.</small>
      </label>
      {taxed && (
        <label>
          GST in the fee
          <GstSelect name="gst" label="GST in the fee" defaultValue={group?.gst} />
          <small>The fee above includes it.</small>
        </label>
      )}
      {bus && setup && (
        <label>
          Driver’s sign-in
          <Select
            name="driver"
            label="Driver’s sign-in"
            defaultValue={group?.driver ?? ''}
            options={[
              { value: '', label: 'None, no live bus' },
              ...setup.drivers.map((x) => ({ value: x.login, label: `${x.name} (${x.login})` })),
              // Someone who lost the role stays visible until the office chooses again.
              ...(group?.driver && !setup.drivers.some((x) => x.login === group.driver)
                ? [{ value: group.driver, label: `${group.driver} (no longer a driver)` }]
                : []),
            ]}
          />
          <small>Give someone the Driver role in Team access first.</small>
        </label>
      )}
      {bus && setup && (
        <div className="full">
          <p className="finance-copy">
            Click the map to place {stops[at]?.name || `Stop ${at + 1}`}, or choose another stop
            below. The live bus and its arrival times use these places.
          </p>
          <MapPicker
            style={setup.map}
            school={school?.place ?? null}
            active={at}
            pins={stops.map((x, i) => ({
              place: tryPlace(x.where),
              text: String(i + 1),
              name: x.name || `Stop ${i + 1}`,
            }))}
            pick={(place) => stops[at] && change(stops[at].key, { where: placeText(place) })}
          />
        </div>
      )}
      {bus && (
        <div className="full finance-lines">
          {stops.map((stop, i) => (
            <div
              className={'finance-line stop-line' + (i === at ? ' on' : '')}
              key={stop.key}
              role="group"
              aria-label={`Stop ${i + 1}`}
              onFocus={() => setActive(i)}
            >
              <label>
                Stop
                <input
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Lake View"
                  value={stop.name}
                  onChange={(event) => change(stop.key, { name: event.target.value })}
                />
              </label>
              <label>
                Pickup
                <input
                  type="time"
                  required
                  value={stop.pickup}
                  onChange={(event) => change(stop.key, { pickup: event.target.value })}
                />
              </label>
              <label>
                Drop
                <input
                  type="time"
                  required
                  value={stop.drop}
                  onChange={(event) => change(stop.key, { drop: event.target.value })}
                />
              </label>
              <label>
                Map location
                <input
                  placeholder="17.4401, 78.3489"
                  value={stop.where}
                  onChange={(event) => change(stop.key, { where: event.target.value })}
                />
              </label>
              <button
                type="button"
                className="icon"
                aria-label={`Remove stop ${i + 1}`}
                disabled={stops.length === 1}
                onClick={() => setStops(stops.filter((x) => x.key !== stop.key))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="secondary"
              disabled={stops.length >= 40}
              onClick={() => {
                setStops([
                  ...stops,
                  { key: next.current++, name: '', pickup: '', drop: '', where: '' },
                ])
                setActive(stops.length)
              }}
            >
              <Plus size={16} /> Add stop
            </Button>
          </div>
        </div>
      )}
      {group && (
        <label>
          Status
          <Select
            name="status"
            label="Status"
            options={['Active', 'Inactive']}
            defaultValue={group.active ? 'Active' : 'Inactive'}
          />
        </label>
      )}
    </ActionDialog>
  )
}
