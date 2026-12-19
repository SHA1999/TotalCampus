'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { ServiceCommand, ServiceGroup, ServiceKind, ServiceStop } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'

export function GroupDialog({
  kind,
  group,
  close,
  done,
}: {
  kind: ServiceKind
  group?: ServiceGroup
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const bus = kind === 'Transport'
  const next = useRef(100)
  const [stops, setStops] = useState<(ServiceStop & { key: number })[]>(() =>
    (group?.stops ?? (bus ? [{ name: '', pickup: '', drop: '' }] : [])).map((stop, key) => ({
      ...stop,
      key,
    })),
  )
  const change = (key: number, fields: Partial<ServiceStop>) =>
    setStops(stops.map((stop) => (stop.key === key ? { ...stop, ...fields } : stop)))
  return (
    <ActionDialog
      title={`${group ? 'Edit' : 'New'} ${bus ? 'route' : 'room'}`}
      action={bus ? 'Save route' : 'Save room'}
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
          stops: stops.map(({ name, pickup, drop }) => ({ name, pickup, drop })),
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
      {bus && (
        <div className="full finance-lines">
          {stops.map((stop, i) => (
            <div className="finance-line" key={stop.key} role="group" aria-label={`Stop ${i + 1}`}>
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
              onClick={() =>
                setStops([...stops, { key: next.current++, name: '', pickup: '', drop: '' }])
              }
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
