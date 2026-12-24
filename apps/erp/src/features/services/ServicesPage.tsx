'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { MapPin, Plus, Search } from 'lucide-react'
import './services.css'
import { groupName, words } from './words'
import {
  classTitle,
  toQuery,
  type ServiceGroup,
  type ServiceKind,
  type ServicePlace,
  type Services,
} from '@campus/contracts'
import { Button, Pagination, Select, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useSettled } from '@campus/workspace/lib/useQuery'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'

const loading = () => <LoadingOverlay />
const GroupDialog = dynamic(() => import('./GroupDialog').then((m) => m.GroupDialog), { loading })
const PlaceDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.PlaceDialog), { loading })
const EndDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.EndDialog), { loading })
const SchoolPlaceDialog = dynamic(
  () => import('./SchoolPlaceDialog').then((m) => m.SchoolPlaceDialog),
  { loading },
)
const BillDialog = dynamic(() => import('./PlaceDialogs').then((m) => m.BillDialog), { loading })

// Bus routes and hostel rooms work the same way: a student takes a place and pays its fee.
export function ServicesPage({ kind }: { kind: ServiceKind }) {
  const { permissions } = useWorkspace().data
  const word = words[kind]
  const [view, setView] = useState('Students')
  const [only, setOnly] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const search = useSettled(q)
  const {
    data,
    error,
    reload,
    loading: waiting,
  } = useReport<Services>(
    `erp/services/${kind}` +
      toQuery({ view: view === 'Past' ? view : 'Students', group: only, q: search, page }),
  )
  const [editing, setEditing] = useState<ServiceGroup | 'new'>()
  const [adding, setAdding] = useState(false)
  const [ending, setEnding] = useState<ServicePlace>()
  const [billing, setBilling] = useState(false)
  const [placing, setPlacing] = useState(false)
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
  // Rows of the last view stay until the next one arrives, except between current and past places.
  const places = data.places.filter((place) => !!place.ends === (view === 'Past'))
  const close = () => {
    setEditing(undefined)
    setAdding(false)
    setEnding(undefined)
    setBilling(false)
    setPlacing(false)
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
          {canManage && kind === 'Transport' && (
            <Button variant="secondary" onClick={() => setPlacing(true)}>
              <MapPin size={16} /> School location
            </Button>
          )}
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
      <section className="panel" aria-label={view} aria-busy={waiting || q.trim() !== search}>
        <div className="toolbar">
          <Tabs
            values={['Students', word.groups, 'Past']}
            value={view}
            select={(next) => {
              setView(next)
              setPage(0)
            }}
          />
          <div className="tools">
            {view === word.groups
              ? canManage &&
                data.groups.length > 0 && (
                  <Button variant="secondary" onClick={() => setEditing('new')}>
                    <Plus size={16} /> New {word.group}
                  </Button>
                )
              : data.groups.length > 0 && (
                  <>
                    <label className="search">
                      <Search size={17} />
                      <input
                        aria-label="Search"
                        placeholder="Search student or admission number…"
                        maxLength={80}
                        value={q}
                        onChange={(event) => {
                          setQ(event.target.value)
                          setPage(0)
                        }}
                      />
                    </label>
                    {data.groups.length > 1 && (
                      <Select
                        label={'Filter ' + word.group}
                        value={only || 'all'}
                        options={[
                          { value: 'all', label: 'All ' + word.groups.toLowerCase() },
                          ...data.groups.map((g) => ({ value: g.id, label: groupName(kind, g) })),
                        ]}
                        onChange={(value) => {
                          setOnly(value === 'all' ? '' : value)
                          setPage(0)
                        }}
                      />
                    )}
                  </>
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
                      {place.grade
                        ? `${classTitle(place.grade)} ${place.section ?? ''}`
                        : 'Not enrolled'}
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
            {data.total > 50 && (
              <Pagination
                start={page * 50}
                count={50}
                page={page}
                last={Math.ceil(data.total / 50) - 1}
                total={data.total}
                setPage={setPage}
              />
            )}
          </div>
        ) : (
          <p className="finance-empty">
            {waiting
              ? 'Loading…'
              : search || only
                ? 'No students match.'
                : view === 'Past'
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
      {placing && <SchoolPlaceDialog close={close} done={() => done('School location saved')} />}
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
