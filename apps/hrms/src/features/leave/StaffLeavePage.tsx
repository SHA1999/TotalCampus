'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { LeaveType, LeaveTypeCommand, StaffLeaveList } from '@campus/contracts'
import { Button, Select, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import {
  academicLabel,
  ActionDialog,
  useNotice,
  useReport,
} from '@campus/workspace/features/forms/shared'
import { LeaveDialog, LeaveRequests } from './LeaveRequests'

export function StaffLeavePage() {
  const { permissions } = useWorkspace().data
  const { data, error, reload } = useReport<StaffLeaveList>('hrms/leave')
  const [view, setView] = useState('Requests')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<LeaveType | 'new'>()
  const { setNotice, toast } = useNotice()
  const changed = async (message: string) => {
    setNotice(message)
    await reload()
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="leave" />
    )
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Staff leave</h1>
          <p>Requests and balances for April to March, {academicLabel(data.year)}.</p>
        </div>
        {permissions.hrStaff && !!data.staff.length && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={17} /> Request leave
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={['Requests', 'Balances', 'Types']} value={view} select={setView} />
          {view === 'Types' && permissions.hrManage && (
            <div className="tools">
              <Button variant="secondary" onClick={() => setEditing('new')}>
                <Plus size={16} /> New type
              </Button>
            </div>
          )}
        </div>
        {view === 'Requests' && (
          <LeaveRequests requests={data.requests} showNames changed={changed} />
        )}
        {view === 'Balances' && <Balances list={data} />}
        {view === 'Types' && (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Leave</th>
                  <th>Days a year</th>
                  <th>Pay</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.types.map((type) => (
                  <tr key={type.id}>
                    <td>
                      <strong>{type.name}</strong>
                    </td>
                    <td data-label="Days a year">{type.days ?? 'No limit'}</td>
                    <td data-label="Pay">{type.paid ? 'Paid' : 'Unpaid'}</td>
                    <td data-label="Status">{type.active ? 'Active' : 'Inactive'}</td>
                    <td>
                      {permissions.hrManage && (
                        <button
                          className="text-action"
                          aria-label={'Edit ' + type.name}
                          onClick={() => setEditing(type)}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {adding && (
        <LeaveDialog
          staff={data.staff}
          types={data.types}
          used={data.used}
          today={data.today}
          close={() => setAdding(false)}
          done={() => {
            setAdding(false)
            void changed('Leave requested')
          }}
        />
      )}
      {editing && (
        <TypeDialog
          type={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            void changed('Leave type saved')
          }}
        />
      )}
      {toast}
    </div>
  )
}

function Balances({ list }: { list: StaffLeaveList }) {
  const limited = list.types.filter((t) => t.active && t.days !== null)
  if (!list.staff.length) return <p className="finance-empty">No staff records yet.</p>
  return (
    <div className="table-wrap finance-table">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            {limited.map((t) => (
              <th key={t.id}>{t.name} left</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.staff.map((s) => (
            <tr key={s.id}>
              <td>
                <strong>{s.name}</strong>
                <small>{s.code}</small>
              </td>
              {limited.map((t) => {
                const used = list.used.find((u) => u.employeeId === s.id && u.typeId === t.id)
                return (
                  <td key={t.id} data-label={t.name + ' left'}>
                    {Math.max(0, (t.days ?? 0) - (used?.days ?? 0))} of {t.days}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TypeDialog({
  type,
  close,
  done,
}: {
  type?: LeaveType
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={type ? 'Edit type of leave' : 'New type of leave'}
      action="Save type"
      close={close}
      submit={async (form, id) => {
        const days = String(form.get('days'))
        const body = {
          id: type?.id ?? id,
          name: String(form.get('name')),
          paid: type ? type.paid : form.get('paid') === 'Paid',
          days: days ? Number(days) : null,
          active: form.get('active') !== 'Inactive',
          version: type?.version ?? 0,
        } satisfies LeaveTypeCommand
        await request('hrms/leave-types', token, body)
        done()
      }}
    >
      <label className="full">
        Name
        <input name="name" required minLength={2} maxLength={60} defaultValue={type?.name} />
      </label>
      <label>
        Days a year
        <input name="days" type="number" min={0} max={366} defaultValue={type?.days ?? ''} />
        <small>Leave empty for no limit.</small>
      </label>
      {type ? (
        <label>
          Status
          <Select
            name="active"
            label="Status"
            options={['Active', 'Inactive']}
            defaultValue={type.active ? 'Active' : 'Inactive'}
          />
        </label>
      ) : (
        <label>
          Pay
          <Select name="paid" label="Pay" options={['Paid', 'Unpaid']} />
        </label>
      )}
    </ActionDialog>
  )
}
