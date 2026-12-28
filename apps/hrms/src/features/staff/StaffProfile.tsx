'use client'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useState } from 'react'
import { ArrowLeft, IdCard, Pencil } from 'lucide-react'
import type { StaffDirectory, StaffProfile as Profile } from '@campus/contracts'
import { Button } from '@campus/ui'
import { Person, EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { paths } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { BackgroundPanel } from './BackgroundPanel'
import { DocumentsPanel } from './DocumentsPanel'
import { MovesPanel } from './MovesPanel'
import { PayPanel } from './PayPanel'
import { personPath } from './paths'
import { PersonalFacts, WorkFacts } from './ProfileFacts'

const StaffDialog = dynamic(() => import('./StaffDialog').then((m) => m.StaffDialog), {
  loading: () => <LoadingOverlay />,
})
const CardsDialog = dynamic(() => import('./CardsDialog').then((m) => m.CardsDialog), {
  loading: () => <LoadingOverlay />,
})
const DetailsDialog = dynamic(() => import('./DetailsDialog').then((m) => m.DetailsDialog), {
  loading: () => <LoadingOverlay />,
})

export function StaffProfile({ id }: { id: string }) {
  const { permissions } = useWorkspace().data
  const { data, error, reload } = useReport<Profile>('hrms/staff/' + encodeURIComponent(id))
  const [editing, setEditing] = useState<'work' | 'personal' | 'card'>()
  const { setNotice, toast } = useNotice()
  const back = (
    <Link className="staff-back" href={paths.Staff}>
      <ArrowLeft size={15} /> All staff
    </Link>
  )
  if (!data)
    return error ? (
      <div className="finance-page">
        {back}
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      </div>
    ) : (
      <LoadingPanel label="the profile" />
    )
  const { employee, manager, team } = data
  const gone = !!employee.left && employee.left < data.today
  const close = () => setEditing(undefined)
  const saved = () => {
    close()
    setNotice('Profile saved')
    void reload()
  }
  return (
    <div className="finance-page">
      {back}
      <header className="heading">
        <div>
          <div className="staff-title">
            <EditablePhoto
              name={employee.name}
              who={'employee:' + employee.id}
              edit={permissions.hrManage}
            />
            <div>
              <h1>{employee.name}</h1>
              <p>
                {employee.designation} · {employee.department}
                {gone && ' · Left'}
              </p>
            </div>
          </div>
        </div>
        {permissions.hrManage && !gone && (
          <Button variant="secondary" onClick={() => setEditing('card')}>
            <IdCard size={16} /> ID card
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <div className="staff-profile">
        <section className="panel" aria-labelledby="staff-work">
          <div className="finance-heading">
            <h2 id="staff-work">Work</h2>
            {permissions.hrManage && (
              <Button variant="secondary" onClick={() => setEditing('work')}>
                <Pencil size={14} /> Edit work details
              </Button>
            )}
          </div>
          <WorkFacts person={employee} manager={manager} />
        </section>
        {data.seesDetails && (
          <section className="panel" aria-labelledby="staff-personal">
            <div className="finance-heading">
              <h2 id="staff-personal">Personal details</h2>
              <Button variant="secondary" onClick={() => setEditing('personal')}>
                <Pencil size={14} /> Edit personal details
              </Button>
            </div>
            <PersonalFacts details={data.details} />
          </section>
        )}
        {data.seesDetails && <PayPanel id={id} name={employee.name} pay={data.pay} saved={saved} />}
        <BackgroundPanel
          id={id}
          name={employee.name}
          records={data.records}
          today={data.today}
          edit={permissions.hrManage}
          saved={saved}
        />
        {data.records.documents && (
          <DocumentsPanel
            id={id}
            name={employee.name}
            documents={data.records.documents}
            today={data.today}
            saved={saved}
          />
        )}
        <MovesPanel data={data} edit={permissions.hrManage} saved={saved} />
        <section className="panel" aria-labelledby="staff-access">
          <div className="finance-heading">
            <h2 id="staff-access">Sign-in</h2>
          </div>
          <p className="staff-account">
            {!employee.login
              ? 'No sign-in is linked to this person.'
              : employee.accessEnded
                ? `${employee.login} was turned off after the last day.`
                : employee.left && !gone
                  ? `${employee.login} turns off by itself after the last day.`
                  : employee.login}
          </p>
        </section>
        {!!team.length && (
          <section className="panel" aria-labelledby="staff-team">
            <div className="finance-heading">
              <h2 id="staff-team">Reports to {employee.name}</h2>
            </div>
            <ul className="staff-team">
              {team.map((member) => (
                <li key={member.id}>
                  <Person name={member.name} who={'employee:' + member.id}>
                    <Link className="staff-name" href={personPath(member.id)}>
                      {member.name}
                    </Link>
                    <small>{member.designation}</small>
                  </Person>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {editing === 'work' && <EditWork {...{ data, close, saved }} />}
      {editing === 'card' && <CardsDialog only={[id]} close={close} />}
      {editing === 'personal' && <DetailsDialog {...{ id, data, close }} done={saved} />}
      {toast}
    </div>
  )
}

// The form offers the sign-ins, managers and words of the whole staff list.
function EditWork({ data, close, saved }: { data: Profile; close: () => void; saved: () => void }) {
  const { data: directory, error } = useReport<StaffDirectory>('hrms/staff')
  if (error && !directory) return <div role="alert">{error}</div>
  if (!directory) return <LoadingOverlay />
  return (
    <StaffDialog
      person={data.employee}
      manager={data.manager}
      directory={directory}
      close={close}
      done={saved}
    />
  )
}
