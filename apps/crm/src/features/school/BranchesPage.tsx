'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { Branch, BranchCommand } from '@campus/contracts'
import { Button, Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog, useNotice } from '@campus/workspace/features/forms/shared'

export function BranchesPage() {
  const { data, token, refresh } = useWorkspace()
  const { branches } = data
  const [editing, setEditing] = useState<Branch | 'new'>()
  // One ID per new branch, so a retry after a lost answer does not add it twice.
  const [newId, setNewId] = useState(() => crypto.randomUUID())
  const { setNotice, toast } = useNotice()
  const old = editing === 'new' ? undefined : editing
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Branches</h1>
          <p>
            Add a branch for each campus of {data.name}. Leads, admissions, class sections and
            students then each belong to one branch.
          </p>
        </div>
        <Button
          onClick={() => {
            setNewId(crypto.randomUUID())
            setEditing('new')
          }}
        >
          <Plus size={16} /> Add branch
        </Button>
      </header>
      <section className="panel" aria-label="Branches">
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Branch</th>
                <th>Address</th>
                <th>Phone</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.id}>
                  <td className="wrap">
                    <span>
                      <strong>{b.name}</strong>
                      {b.main && <small>First branch</small>}
                    </span>
                  </td>
                  <td className="wrap" data-label="Address">
                    {b.address || '–'}
                  </td>
                  <td data-label="Phone">{b.phone || '–'}</td>
                  <td data-label="Status">
                    <span className={'badge ' + (b.active ? 's4' : 's5')}>
                      <i />
                      {b.active ? 'Open' : 'Closed'}
                    </span>
                  </td>
                  <td>
                    <button
                      className="text-action"
                      aria-label={'Edit ' + b.name}
                      onClick={() => setEditing(b)}
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {branches.length === 1 && (
          <p className="finance-empty">
            With one branch, nobody has to choose a branch anywhere. When you add a second one,
            everything you have now stays in {branches[0].name}. You can rename it first.
          </p>
        )}
      </section>
      {editing && (
        <ActionDialog
          title={old ? 'Edit branch' : 'Add branch'}
          action={old ? 'Save branch' : 'Add branch'}
          close={() => setEditing(undefined)}
          submit={async (form) => {
            const text = (name: string) => String(form.get(name) ?? '').trim()
            await request('school/branches', token, {
              id: old?.id ?? newId,
              name: text('name'),
              address: text('address'),
              phone: text('phone'),
              active: !old || old.main || form.has('active'),
              version: old?.version ?? 0,
            } satisfies BranchCommand)
            setEditing(undefined)
            setNotice(old ? 'Branch saved' : 'Branch added')
            await refresh()
          }}
        >
          <label>
            Name
            <input
              name="name"
              required
              minLength={2}
              maxLength={40}
              placeholder="For example, Kondapur"
              defaultValue={old?.name}
              autoComplete="off"
            />
          </label>
          <label>
            Phone (optional)
            <input
              name="phone"
              type="tel"
              maxLength={40}
              pattern="[0-9+\(\),\/ \-]*"
              data-pattern-message="Use digits, spaces, commas and + - ( ) / in the phone number."
              defaultValue={old?.phone}
            />
          </label>
          <label className="full">
            Address (optional)
            <input
              name="address"
              maxLength={200}
              placeholder="Families see it when they choose a branch online"
              defaultValue={old?.address}
            />
          </label>
          {old && !old.main && (
            <label className="check full">
              <Checkbox name="active" defaultChecked={old.active} />
              Open. A closed branch keeps its records and takes no new admissions.
            </label>
          )}
        </ActionDialog>
      )}
      {toast}
    </div>
  )
}
