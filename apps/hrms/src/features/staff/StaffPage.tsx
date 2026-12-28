'use client'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { IdCard, Plus, Search, Upload } from 'lucide-react'
import type { StaffDirectory, StaffMember } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { pretty } from '@campus/workspace/lib/format'
import {
  allBranches,
  BranchFilter,
  useBranches,
} from '@campus/workspace/features/branches/Branches'
import { personPath } from './paths'
import { StaffProfile } from './StaffProfile'

const StaffDialog = dynamic(() => import('./StaffDialog').then((m) => m.StaffDialog), {
  loading: () => <LoadingOverlay />,
})
const CardsDialog = dynamic(() => import('./CardsDialog').then((m) => m.CardsDialog), {
  loading: () => <LoadingOverlay />,
})
const ImportDialog = dynamic(
  () => import('@campus/workspace/features/forms/ImportDialog').then((m) => m.ImportDialog),
  { loading: () => <LoadingOverlay /> },
)

export function StaffPage() {
  return (
    <Suspense fallback={<LoadingPanel label="staff" />}>
      <Choice />
    </Suspense>
  )
}
function Choice() {
  const person = useSearchParams().get('person')
  return person ? <StaffProfile key={person} id={person} /> : <StaffList />
}

function StaffList() {
  const { permissions } = useWorkspace().data
  const { data, error, reload } = useReport<StaffDirectory>('hrms/staff')
  const [view, setView] = useState('Working')
  const [search, setSearch] = useState('')
  const [branch, setBranch] = useState(allBranches)
  const { several, branches } = useBranches()
  const [editing, setEditing] = useState<StaffMember | 'new'>()
  const [cards, setCards] = useState(false)
  const [importing, setImporting] = useState(false)
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="staff" />
    )
  const hasLeft = (s: StaffMember) => !!s.left && s.left < data.today
  const words = search.trim().toLowerCase()
  const listed = data.staff.filter((s) => hasLeft(s) === (view === 'Left'))
  const shown = listed.filter(
    (s) =>
      (branch === allBranches || s.branchId === branch) &&
      [s.name, s.code, s.designation, s.department].some((x) => x.toLowerCase().includes(words)),
  )
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Staff</h1>
          <p>{data.staff.filter((s) => !hasLeft(s)).length} people working at the school.</p>
        </div>
        {permissions.hrManage && (
          <div className="finance-actions">
            <Button
              variant="secondary"
              disabled={view === 'Left' || !shown.length}
              onClick={() => setCards(true)}
            >
              <IdCard size={16} /> ID cards
            </Button>
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <Upload size={16} /> Import staff
            </Button>
            <Button onClick={() => setEditing('new')}>
              <Plus size={17} /> New staff member
            </Button>
          </div>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Staff records">
        <div className="toolbar">
          <Tabs values={['Working', 'Left']} value={view} select={setView} />
          <div className="tools">
            <BranchFilter value={branch} onChange={setBranch} />
            <label className="search">
              <Search size={16} />
              <input
                aria-label="Search staff"
                placeholder="Name, role or department"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
        </div>
        {shown.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Department</th>
                  <th>Joined</th>
                  <th>Sign-in</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="with-photo">
                        <EditablePhoto
                          name={s.name}
                          who={'employee:' + s.id}
                          edit={permissions.hrManage}
                        />
                        <span>
                          <Link className="staff-name" href={personPath(s.id)}>
                            {s.name}
                          </Link>
                          <small>{s.code}</small>
                        </span>
                      </span>
                    </td>
                    <td data-label="Role">
                      {s.designation}
                      {several && (
                        <small>
                          {branches.find((b) => b.id === s.branchId)?.name ?? 'Whole school'}
                        </small>
                      )}
                    </td>
                    <td data-label="Department">{s.department}</td>
                    <td data-label="Joined">
                      {pretty(s.joined, true)}
                      {s.left && <small>Last day {pretty(s.left, true)}</small>}
                    </td>
                    <td data-label="Sign-in">
                      {s.login ?? 'Not linked'}
                      {s.accessEnded && <small>Turned off</small>}
                    </td>
                    <td>
                      {permissions.hrManage && (
                        <button
                          className="text-action"
                          aria-label={'Edit ' + s.name}
                          onClick={() => setEditing(s)}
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
        ) : (
          <p className="finance-empty">
            {listed.length
              ? 'Nobody matches this search.'
              : view === 'Left'
                ? 'Nobody has left.'
                : 'No staff records yet.'}
          </p>
        )}
      </section>
      {editing && (
        <StaffDialog
          person={editing === 'new' ? undefined : editing}
          directory={data}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Staff record saved')
            void reload()
          }}
        />
      )}
      {cards && <CardsDialog only={shown.map((s) => s.id)} close={() => setCards(false)} />}
      {importing && (
        <ImportDialog
          kind="staff"
          close={() => setImporting(false)}
          done={(saved) => {
            setImporting(false)
            setNotice(`${saved} staff members added`)
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
