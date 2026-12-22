'use client'
import { useState } from 'react'
import { slotKinds, type AdmissionSlot, type SlotCommand } from '@campus/contracts'
import { Button, DatePicker, Dialog, Form, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export function SlotsDialog({
  slots,
  today,
  close,
  changed,
}: {
  slots: AdmissionSlot[]
  today: string
  close: () => void
  changed: () => void
}) {
  const { token } = useWorkspace()
  const [list, setList] = useState(slots)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [formKey, setFormKey] = useState(0)
  async function save(body: SlotCommand, after: (saved: AdmissionSlot) => void) {
    setSaving(true)
    setError('')
    try {
      await request('admission-slots', token, body)
      after({ ...(body as AdmissionSlot), booked: 0, version: body.version + 1 })
      changed()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const upcoming = list.filter((s) => s.starts.slice(0, 10) >= today)
  return (
    <Dialog title="Interview and test slots" close={() => !saving && close()}>
      <div className="slots">
        {upcoming.length ? (
          <ul aria-label="Upcoming slots">
            {upcoming.map((s) => (
              <li key={s.id}>
                <span>
                  <strong>
                    {s.kind}, {s.starts.replace('T', ' at ')}
                  </strong>
                  <small>
                    {s.place} · {s.booked} of {s.capacity} booked
                    {!s.active && ' · closed'}
                  </small>
                </span>
                <button
                  className="text-action"
                  disabled={saving}
                  aria-label={`${s.active ? 'Close' : 'Reopen'} ${s.kind} slot at ${s.starts.replace('T', ' ')}`}
                  onClick={() => {
                    // The booked count is worked out by the server, which refuses it here.
                    const { booked, ...slot } = s
                    void save({ ...slot, active: !s.active }, (saved) =>
                      setList((all) => all.map((x) => (x.id === s.id ? { ...saved, booked } : x))),
                    )
                  }}
                >
                  {s.active ? 'Close' : 'Reopen'}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="finance-empty">No upcoming slots.</p>
        )}
      </div>
      <Form
        key={formKey}
        onInput={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const body: SlotCommand = {
            id: crypto.randomUUID(),
            kind: String(form.get('kind')) as SlotCommand['kind'],
            starts: `${form.get('day')}T${form.get('time')}`,
            place: String(form.get('place') ?? ''),
            capacity: Number(form.get('capacity')),
            active: true,
            version: 0,
          }
          void save(body, (saved) => {
            setList((all) => [...all, saved].sort((x, y) => x.starts.localeCompare(y.starts)))
            setFormKey((k) => k + 1)
          })
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid finance-grid">
            <label>
              Kind
              <Select name="kind" label="Kind" options={slotKinds} />
            </label>
            <label>
              Place
              <input
                name="place"
                required
                pattern="\s*\S.*\S\s*"
                data-pattern-message="Place needs at least 2 characters."
                maxLength={80}
                placeholder="Room 4"
              />
            </label>
            <DatePicker label="Date" name="day" required today={today} />
            <label>
              Time
              <input name="time" type="time" required defaultValue="10:00" />
            </label>
            <label>
              Families per slot
              <input name="capacity" type="number" required min={1} max={200} defaultValue={4} />
            </label>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Done
          </Button>
          <Button disabled={saving}>{saving ? 'Saving…' : 'Add slot'}</Button>
        </footer>
      </Form>
    </Dialog>
  )
}
