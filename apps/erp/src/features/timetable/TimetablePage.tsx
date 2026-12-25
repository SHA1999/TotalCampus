'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import type { Room, SchoolDay, Subject } from '@campus/contracts'
import { Plus } from 'lucide-react'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { academicLabel, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ClassTeachers } from './ClassTeachers'
import { SchoolDayView } from './SchoolDayView'
import { WeekView } from './WeekView'
import './timetable.css'

const ItemDialog = dynamic(() => import('./SetupDialogs').then((m) => m.ItemDialog), {
  loading: () => <LoadingOverlay />,
})
const views = ['Week', 'Subjects', 'Rooms', 'Class teachers', 'School day'] as const
type Editing = { kind: 'subject' | 'room'; item?: Subject | Room }

export function TimetablePage() {
  const { data: workspace } = useWorkspace()
  const canManage = workspace.permissions.manageAcademics
  const [view, setView] = useState<string>('Week')
  const [editing, setEditing] = useState<Editing>()
  const { setNotice, toast } = useNotice()
  const { data, error, reload } = useReport<SchoolDay>('erp/school-day')
  function done(message: string) {
    setEditing(undefined)
    setNotice(message)
    return reload()
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="timetable" />
    )
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Timetable</h1>
          <p>Lessons, teachers and rooms for {academicLabel(data.year)}.</p>
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar no-print">
          <Tabs values={views} value={view} select={setView} />
        </div>
        {view === 'Week' && <WeekView setup={data} canManage={canManage} notify={setNotice} />}
        {view === 'Subjects' && (
          <ItemList
            kind="subject"
            items={data.subjects}
            edit={canManage ? (item) => setEditing({ kind: 'subject', item }) : undefined}
          />
        )}
        {view === 'Rooms' && (
          <ItemList
            kind="room"
            items={data.rooms}
            edit={canManage ? (item) => setEditing({ kind: 'room', item }) : undefined}
          />
        )}
        {view === 'Class teachers' && (
          <ClassTeachers setup={data} canManage={canManage} done={done} />
        )}
        {view === 'School day' && <SchoolDayView setup={data} canManage={canManage} done={done} />}
      </section>
      {editing && (
        <ItemDialog
          {...editing}
          close={() => setEditing(undefined)}
          done={() => done(editing.kind === 'room' ? 'Room saved' : 'Subject saved')}
        />
      )}
      {toast}
    </div>
  )
}

function ItemList({
  kind,
  items,
  edit,
}: {
  kind: 'subject' | 'room'
  items: (Subject | Room)[]
  edit?: (item?: Subject | Room) => void
}) {
  const title = kind === 'room' ? 'Rooms' : 'Subjects'
  return (
    <>
      <div className="finance-heading">
        <h2>{title}</h2>
        {edit && (
          <Button variant="secondary" onClick={() => edit()}>
            <Plus size={16} /> New {kind}
          </Button>
        )}
      </div>
      {items.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                {kind === 'room' && <th>Seats</th>}
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.name}</strong>
                  </td>
                  {'capacity' in item && <td data-label="Seats">{item.capacity}</td>}
                  <td data-label="Status">{item.active ? 'Active' : 'Inactive'}</td>
                  <td>
                    {edit && (
                      <button
                        className="text-action"
                        aria-label={'Edit ' + item.name}
                        onClick={() => edit(item)}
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
        <p className="finance-empty">No {title.toLowerCase()} yet.</p>
      )}
    </>
  )
}
