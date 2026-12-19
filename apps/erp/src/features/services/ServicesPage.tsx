'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { groupName, words } from './words'
import type { ServiceGroup, ServiceKind, ServicePlace, Services } from '@campus/contracts'
import { Button, Select, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'

const loading = () => <LoadingOverlay />
const GroupDialog = dynamic(() => import('./GroupDialog').then((m) => m.GroupDialog), { loading })
const PlaceDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.PlaceDialog), { loading })
const EndDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.EndDialog), { loading })
const BillDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.BillDialog), { loading })

// Bus routes and hostel rooms work the same way: a student takes a place and pays its fee.
export function ServicesPage({ kind }: { kind: ServiceKind }) {
  const { permissions } = useWorkspace().data
  const word = words[kind]
  const { data, error, reload } = useReport<Services>('erp/services/' + kind)
  const [view, setView] = useState('Students')
  const [only, setOnly] = useState('')
  const [editing, setEditing] = useState<ServiceGroup | 'new'>()
  const [adding, setAdding] = useState(false)
  const [ending, setEnding] = useState<ServicePlace>()
  const [billing, setBilling] = useState(false)
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label={word.title.toLowerCase()} />
    )
  const { manageAcademics: canManage, payment: canBill } = permissions
  const groups = new Map(data.groups.map((group) => [group.id, group]))
  const open = data.groups.filter((group) => group.active && group.used < group.capacity)
  const places = data.places.filter(
    (place) => !!place.ends === (view === 'Past') && (!only || place.groupId === only),
  )
  const close = () => {
    setEditing(undefined)
    setAdding(false)
    setEnding(undefined)
    setBilling(false)
  }
  const done = (message: string) => {
    close()
    setNotice(message)
    void reload()
  }
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>{word.title}</h1>
          <p>{word.intro}</p>
        </div>
        <div className="finance-actions">
          {canBill && data.groups.some((group) => group.used && group.fee) && (
            <Button variant="secondary" onClick={() => setBilling(true)}>
              Issue bills
            </Button>
          )}
          {canManage &&
            (data.groups.length ? (
              <Button onClick={() => setAdding(true)}>
                <Plus size={17} /> Add student
              </Button>
            ) : (
              <Button onClick={() => setEditing('new')}>
                <Plus size={17} /> New {word.group}
              </Button>
            ))}
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={['Students', word.groups, 'Past']} value={view} select={setView} />
          <div className="tools">
            {view === word.groups
              ? canManage &&
                data.groups.length > 0 && (
                  <Button variant="secondary" onClick={() => setEditing('new')}>
                    <Plus size={16} /> New {word.group}
                  </Button>
                )
              : data.groups.length > 1 && (
                  <Select
                    label={'Filter ' + word.group}
                    value={only || 'all'}
                    options={[
                      { value: 'all', label: 'All ' + word.groups.toLowerCase() },
                      ...data.groups.map((g) => ({ value: g.id, label: groupName(kind, g) })),
                    ]}
                    onChange={(value) => setOnly(value === 'all' ? '' : value)}
                  />
                )}
          </div>
        </div>
        {view === word.groups ? (
          data.groups.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>{kind === 'Transport' ? 'Route' : 'Room'}</th>
                    {kind === 'Transport' && <th>Stops</th>}
                    <th>{word.contact}</th>
                    <th>Taken</th>
                    <th className="amount">Fee for each bill</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.groups.map((group) => (
                    <tr key={group.id}>
                      <td>
                        <strong>{groupName(kind, group)}</strong>
                        <small>
                          {!group.active ? 'Inactive' : kind === 'Transport' ? group.place : ''}
                        </small>
                      </td>
                      {kind === 'Transport' && (
                        <td className="wrap" data-label="Stops">
                          {group.stops.map((s) => `${s.name} ${s.pickup}`).join(', ')}
                        </td>
                      )}
                      <td data-label={word.contact}>
                        <span>
                          {group.contact || 'Not set'}
                          {group.phone && <small>{group.phone}</small>}
                        </span>
                      </td>
                      <td data-label="Taken">
                        {group.used} of {group.capacity}
                      </td>
                      <td className="amount" data-label="Fee for each bill">
                        {group.fee ? exactMoney(group.fee) : 'Free'}
                      </td>
                      <td>
                        {canManage && (
                          <button
                            className="text-action"
                            aria-label={'Edit ' + groupName(kind, group)}
                            onClick={() => setEditing(group)}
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
            <p className="finance-empty">No {word.groups.toLowerCase()} yet.</p>
          )
        ) : places.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>{kind === 'Transport' ? 'Route' : 'Room'}</th>
                  <th>{view === 'Past' ? 'Dates' : 'Since'}</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {places.map((place) => (
                  <tr key={place.id}>
                    <td>
                      <strong>{place.student}</strong>
                      <small>{place.admissionNo}</small>
                    </td>
                    <td data-label="Class">
                      {place.grade ? `Class ${place.grade} ${place.section ?? ''}` : 'Not enrolled'}
                    </td>
                    <td data-label={kind === 'Transport' ? 'Route' : 'Room'}>
                      <span>
                        {groupName(kind, groups.get(place.groupId)!)}
                        {place.stop && <small>{place.stop}</small>}
                      </span>
                    </td>
                    <td data-label={view === 'Past' ? 'Dates' : 'Since'}>
                      {pretty(place.starts, true)}
                      {place.ends && ' to ' + pretty(place.ends, true)}
                    </td>
                    <td>
                      {canManage && !place.ends && (
                        <button
                          className="text-action"
                          aria-label={'End place for ' + place.student}
                          onClick={() => setEnding(place)}
                        >
                          End place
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
            {view === 'Past'
              ? 'No past places.'
              : data.groups.length
                ? 'No students here yet.'
                : `Add a ${word.group} first, then add its students.`}
          </p>
        )}
      </section>
      {editing && (
        <GroupDialog
          kind={kind}
          group={editing === 'new' ? undefined : editing}
          close={close}
          done={() => done(kind === 'Transport' ? 'Route saved' : 'Room saved')}
        />
      )}
      {adding && (
        <PlaceDialog
          kind={kind}
          groups={open}
          students={data.students}
          today={data.today}
          close={close}
          done={() => done('Student added')}
        />
      )}
      {ending && (
        <EndDialog
          place={ending}
          today={data.today}
          close={close}
          done={() => done('Place ended')}
        />
      )}
      {billing && (
        <BillDialog
          kind={kind}
          data={data}
          close={close}
          done={(count) => done(`${count} ${count === 1 ? 'bill' : 'bills'} issued`)}
        />
      )}
      {toast}
    </div>
  )
}
