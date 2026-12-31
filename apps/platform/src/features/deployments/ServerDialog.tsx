import { useState } from 'react'
import type { FleetServer, PlatformOverview, ServerCode } from '@campus/contracts'
import { Checkbox, DatePicker, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { day } from '@campus/workspace/lib/format'
import { CodeDialog } from './ServerCode'
import { clock } from './text'

const any = 'any'
export function ServerDialog({
  server: s,
  servers,
  close,
  done,
  other,
}: {
  server?: FleetServer
  servers: FleetServer[]
  close: () => void
  done: () => void
  other?: (kind: 'code' | 'remove') => void
}) {
  const { token } = useWorkspace()
  const overview = useQuery<PlatformOverview>('platform')
  const [schools, setSchools] = useState(s?.schools.map((x) => x.school) ?? [])
  const [environment, setEnvironment] = useState<string>(s?.environment ?? 'Live')
  const [start, setStart] = useState(s?.window ? String(s.window.from) : any)
  const [made, setMade] = useState<{ name: string; code: string }>()
  if (made) return <CodeDialog {...made} close={close} />
  const title = s ? 'Edit ' + s.name : 'Add a server'
  if (!overview.data)
    return (
      <Dialog title={title} close={close}>
        {overview.error ? (
          <div role="alert">{overview.error}</div>
        ) : (
          <LoadingPanel label="Schools" />
        )}
      </Dialog>
    )
  const elsewhere = (school: string) =>
    servers.find((x) => x.id !== s?.id && x.schools.some((y) => y.school === school))?.name
  return (
    <ActionDialog
      title={title}
      action={s ? 'Save server' : 'Add server'}
      size="wide"
      close={close}
      submit={async (form, requestId) => {
        const field = (key: string) => String(form.get(key) ?? '').trim()
        const answer = await request<ServerCode | { id: string }>('platform/fleet/servers', token, {
          id: s?.id ?? requestId,
          version: s?.version ?? 0,
          name: field('name'),
          environment,
          address: field('address').replace(/\/+$/, ''),
          schools,
          window: start === any ? null : { from: Number(start), hours: Number(field('hours')) },
          holdUntil: field('holdUntil') || null,
          holdReason: field('holdReason'),
        })
        if ('code' in answer) setMade({ name: field('name'), code: answer.code })
        done()
      }}
    >
      <label>
        Name
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          defaultValue={s?.name}
          autoComplete="off"
        />
      </label>
      <label>
        Used for
        <Select
          label="Used for"
          value={environment}
          onChange={setEnvironment}
          disabled={!!s?.release}
          options={[
            { value: 'Live', label: 'A live school' },
            { value: 'Test', label: 'Testing only' },
          ]}
        />
        <small>Test servers take every update first and need no approval.</small>
      </label>
      <label className="full">
        Address
        <input
          name="address"
          type="url"
          maxLength={200}
          placeholder="https://school.example.com"
          defaultValue={s?.address}
          autoComplete="off"
        />
      </label>
      <fieldset className="full fleet-choice">
        <legend>Schools on this server</legend>
        {overview.data.schools.map((x) => (
          <label key={x.school} className="check">
            <Checkbox
              checked={schools.includes(x.school)}
              onCheckedChange={(on) =>
                setSchools((l) =>
                  on === true ? [...l, x.school] : l.filter((id) => id !== x.school),
                )
              }
            />
            <span>
              {x.name}
              {elsewhere(x.school) && <small>now on {elsewhere(x.school)}</small>}
            </span>
          </label>
        ))}
      </fieldset>
      <label>
        Updates may start
        <Select
          label="Updates may start"
          value={start}
          onChange={setStart}
          options={[
            { value: any, label: 'At any time' },
            ...Array.from({ length: 24 }, (_, h) => ({
              value: String(h),
              label: 'From ' + clock(h),
            })),
          ]}
        />
      </label>
      {start !== any && (
        <label>
          For how many hours
          <input
            name="hours"
            type="number"
            required
            min={1}
            max={23}
            defaultValue={s?.window?.hours ?? 4}
          />
        </label>
      )}
      <DatePicker
        label="No updates until after"
        name="holdUntil"
        today={day()}
        defaultValue={s?.holdUntil ?? undefined}
      />
      <label>
        Why updates wait
        <input
          name="holdReason"
          maxLength={200}
          placeholder="Board exams"
          defaultValue={s?.holdReason}
          autoComplete="off"
        />
      </label>
      {s && other && (
        <div className="full fleet-more">
          <button type="button" className="text-action" onClick={() => other('code')}>
            Make a new code
          </button>
          <button
            type="button"
            className="text-action owner-danger"
            onClick={() => other('remove')}
          >
            Remove server
          </button>
        </div>
      )}
    </ActionDialog>
  )
}
