import { useEffect, useState } from 'react'
import { ArrowLeft, Search, Trash2, UserPlus } from 'lucide-react'
import {
  classTitle,
  sectionName,
  type Enrollment,
  type SectionEdit,
  type SectionSeats,
  type SectionStudents,
  type StudentPage,
} from '@campus/contracts'
import {
  Button,
  Checkbox,
  Dialog,
  Form,
  Pagination,
  Select,
  Tabs,
  useConfirmation,
} from '@campus/ui'
import { request } from '@campus/api-client'
import { toQuery } from '@campus/contracts'
import { useBranches } from '../branches/Branches'
import { useWorkspace } from '../../layouts/workspace'
import { useQuery, useSettled } from '../../lib/useQuery'
import { PersonAvatar } from '../photos/Photos'
import { PromoteStudents } from './PromoteStudents'
import { CreateSection } from './StudentDialogs'
import { academicYear, availableSeats, sectionLabel } from './AcademicSections'

const views = ['Students', 'Details'] as const
const size = 50
const people = (count: number) => (count === 1 ? '1 student' : `${count} students`)
const seats = (count: number) => (count === 1 ? '1 free seat' : `${count} free seats`)

type Manager = {
  section: SectionSeats
  // Reloads the workspace, so seat counts and every open list follow the change.
  changed: (message: string) => Promise<void>
}

// Students ticked on any page, kept with their placement version so a stale screen is noticed.
function useChosen() {
  const [chosen, setChosen] = useState(new Map<string, number>())
  const set = (students: Enrollment[], on: boolean) =>
    setChosen((old) => {
      const next = new Map(old)
      for (const s of students)
        if (on) next.set(s.id, s.placement?.version ?? 0)
        else next.delete(s.id)
      return next
    })
  return { chosen, set, clear: () => setChosen(new Map()) }
}

function StudentPicker({
  path,
  version,
  chosen,
  set,
  busy,
  empty,
  edit,
}: {
  path: Parameters<typeof toQuery>[0]
  version: number
  chosen: Map<string, number>
  set: (students: Enrollment[], on: boolean) => void
  busy: boolean
  empty: string
  edit?: (student: Enrollment) => void
}) {
  const [q, setQ] = useState('')
  const [requested, setPage] = useState(0)
  const search = useSettled(q)
  const { data, error, loading } = useQuery<StudentPage>(
    'students' + toQuery({ ...path, q: search, page: requested, size }),
    version,
  )
  const rows = data?.rows ?? []
  const total = data?.total ?? 0
  const last = Math.max(0, Math.ceil(total / size) - 1)
  const page = Math.min(requested, last)
  useEffect(() => {
    if (data && requested > last) setPage(last)
  }, [data, requested, last])
  const ticked = rows.filter((s) => chosen.has(s.id)).length

  return (
    <section aria-label="Students" aria-busy={loading || q.trim() !== search}>
      <label className="search section-search">
        <Search size={16} />
        <input
          aria-label="Find students"
          placeholder="Find by name or admission number…"
          value={q}
          onChange={(event) => {
            setQ(event.target.value)
            setPage(0)
          }}
        />
      </label>
      {error && <div role="alert">{error}</div>}
      {!data ? (
        !error && <p className="section-note">Loading students…</p>
      ) : !total ? (
        <p className="section-note">{search ? 'No students match this search.' : empty}</p>
      ) : (
        <>
          <label className="check section-row section-all">
            <Checkbox
              checked={ticked === rows.length ? true : ticked ? 'indeterminate' : false}
              disabled={busy}
              onCheckedChange={(on) => set(rows, on === true)}
            />
            {total > size ? 'Select everyone on this page' : 'Select everyone'}
          </label>
          <ul className="section-list">
            {rows.map((s) => (
              <li key={s.id} className="section-row">
                <label className="check">
                  <Checkbox
                    aria-label={'Select ' + s.student}
                    checked={chosen.has(s.id)}
                    disabled={busy}
                    onCheckedChange={(on) => set([s], on === true)}
                  />
                  <PersonAvatar name={s.student} who={'enrolment:' + s.id} />
                  <span>
                    <strong>{s.student}</strong>
                    <small>
                      {s.admissionNo}
                      {s.placement && ` · Roll no. ${s.placement.roll}`}
                    </small>
                  </span>
                </label>
                {edit && (
                  <button
                    type="button"
                    className="text-action"
                    disabled={busy}
                    aria-label={'Edit roll number of ' + s.student}
                    onClick={() => edit(s)}
                  >
                    Edit
                  </button>
                )}
              </li>
            ))}
          </ul>
          {total > size && (
            <Pagination {...{ start: page * size, count: size, page, last, total, setPage }} />
          )}
        </>
      )}
    </section>
  )
}

function useSave() {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save(work: () => Promise<void>) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return { saving, error, setError, save }
}

function SectionPupils({
  section,
  others,
  changed,
  edit,
  add,
  promote,
}: Manager & {
  promote: (students: { id: string; version: number }[]) => void
  others: SectionSeats[]
  edit: (student: Enrollment) => void
  add: () => void
}) {
  const { token, version } = useWorkspace()
  const { chosen, set, clear } = useChosen()
  const { saving, error, save } = useSave()
  const { ask, confirmation } = useConfirmation()
  const [target, setTarget] = useState('')
  const free = Math.max(0, availableSeats(section))
  const send = (body: SectionStudents, message: string) =>
    save(async () => {
      await request(`erp/sections/${section.id}/students`, token, body)
      clear()
      setTarget('')
      await changed(message)
    })
  const students = [...chosen].map(([id, version]) => ({ id, version }))
  const destination = others.find((s) => s.id === target)

  return (
    <>
      <div className="section-body">
        <div className="section-summary">
          <p>
            {people(section.enrolled - section.archived)}, {seats(free)} of {section.capacity}.
            {section.archived > 0 &&
              ` ${people(section.archived)} from a closed enrolment also ${section.archived === 1 ? 'holds a seat' : 'hold seats'}.`}
          </p>
          <Button type="button" disabled={saving || !free} onClick={add}>
            <UserPlus size={16} /> Add students
          </Button>
        </div>
        {!free && (
          <p className="section-note">
            This section is full. Raise its capacity under Details to add more students.
          </p>
        )}
        <StudentPicker
          path={{ section: section.id }}
          version={version}
          chosen={chosen}
          set={set}
          busy={saving}
          empty="No students in this section yet."
          edit={edit}
        />
      </div>
      {error && <div role="alert">{error}</div>}
      {students.length > 0 && (
        <footer className="section-actions">
          <strong>{people(students.length)} selected</strong>
          {others.length > 0 && (
            <>
              <Select
                label="Move to section"
                placeholder="Move to section"
                value={target}
                onChange={setTarget}
                disabled={saving}
                options={others.map((s) => ({
                  value: s.id,
                  label: `Section ${s.label} · ${seats(Math.max(0, availableSeats(s)))}`,
                }))}
              />
              <Button
                type="button"
                disabled={saving || !destination}
                onClick={() =>
                  send(
                    { action: 'move', sectionId: target, students },
                    `${people(students.length)} moved to section ${destination!.label}`,
                  )
                }
              >
                Move
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={() => promote(students)}
          >
            Next year
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={async () => {
              if (
                await ask({
                  title: `Remove ${people(students.length)} from this section?`,
                  description:
                    'They stay enrolled in the class and go back to Pending placement. Their attendance and marks are kept.',
                  action: 'Remove from section',
                  destructive: true,
                })
              )
                await send(
                  { action: 'remove', students },
                  `${people(students.length)} removed from the section`,
                )
            }}
          >
            Remove
          </Button>
        </footer>
      )}
      {confirmation}
    </>
  )
}

function AddStudents({ section, changed, back }: Manager & { back: () => void }) {
  const { token, version } = useWorkspace()
  const { chosen, set } = useChosen()
  const { saving, error, save } = useSave()
  const free = Math.max(0, availableSeats(section))
  const over = chosen.size > free
  return (
    <>
      <div className="section-body">
        <button type="button" className="text-action section-back" disabled={saving} onClick={back}>
          <ArrowLeft size={15} /> Back to the section
        </button>
        <p className="section-note">
          {classTitle(section.grade)} students who have no section yet. Roll numbers follow the last
          one in the section, in name order. {seats(free)} left.
        </p>
        <StudentPicker
          path={{ section: 'pending', grade: section.grade, year: section.year }}
          version={version}
          chosen={chosen}
          set={set}
          busy={saving}
          empty={`Every ${classTitle(section.grade)} student already has a section.`}
        />
      </div>
      {(error || over) && (
        <div role="alert">
          {error || `Only ${seats(free)} left, and you chose ${people(chosen.size)}.`}
        </div>
      )}
      <footer>
        <Button type="button" variant="secondary" disabled={saving} onClick={back}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={saving || !chosen.size || over}
          onClick={() =>
            save(async () => {
              await request(`erp/sections/${section.id}/students`, token, {
                action: 'add',
                students: [...chosen.keys()],
              } satisfies SectionStudents)
              await changed(`${people(chosen.size)} added`)
              back()
            })
          }
        >
          {saving ? 'Adding…' : chosen.size ? `Add ${people(chosen.size)}` : 'Add students'}
        </Button>
      </footer>
    </>
  )
}

function SectionDetails({
  section,
  changed,
  close,
  removed,
}: Manager & { close: () => void; removed: () => Promise<void> }) {
  const { token } = useWorkspace()
  const { several, name: branchName } = useBranches()
  const [name, setName] = useState(section.name)
  const { saving, error, setError, save } = useSave()
  const { ask, confirmation } = useConfirmation()
  return (
    <>
      <Form
        onSubmit={(event) => {
          event.preventDefault()
          const capacity = Number(new FormData(event.currentTarget).get('capacity'))
          const next = sectionName.safeParse(name).data
          if (!next) {
            setError(
              'Use up to 12 letters and numbers. Words can have a space or hyphen between them.',
            )
            return
          }
          if (capacity < section.enrolled) {
            setError(
              `This section has ${people(section.enrolled)}, so it needs at least ${section.enrolled} seats.`,
            )
            return
          }
          void save(async () => {
            await request('erp/sections/' + section.id, token, {
              name: next,
              capacity,
              version: section.version,
            } satisfies SectionEdit)
            await changed('Section saved')
          })
        }}
      >
        <fieldset disabled={saving}>
          <div className="grid student-dialog-grid">
            <label>
              Section name
              <input
                name="name"
                required
                maxLength={12}
                value={name}
                onChange={(event) => setName(event.target.value.toUpperCase())}
                autoCapitalize="characters"
              />
              <small>Letters and numbers only.</small>
            </label>
            <label>
              Capacity
              <input
                name="capacity"
                type="number"
                required
                min={1}
                max={999}
                step={1}
                defaultValue={section.capacity}
              />
              <small>{people(section.enrolled)} in it now.</small>
            </label>
            <p className="full student-dialog-copy">
              {classTitle(section.grade)}, {academicYear(section.year)}.{' '}
              {several && `Branch: ${branchName(section.branchId)}. `}
              {several ? 'The class, year and branch' : 'The class and year'} cannot change. If they
              are wrong, delete the empty section and create a new one.
            </p>
            <div className="full">
              <Button
                type="button"
                variant="secondary"
                disabled={saving || section.enrolled > 0}
                onClick={async () => {
                  if (
                    await ask({
                      title: `Delete ${sectionLabel(section)}?`,
                      description: 'This cannot be undone.',
                      action: 'Delete section',
                      destructive: true,
                    })
                  )
                    await save(async () => {
                      await request(`erp/sections/${section.id}/delete`, token, {
                        version: section.version,
                      })
                      await removed()
                    })
                }}
              >
                <Trash2 size={15} /> Delete section
              </Button>
              {section.enrolled > 0 && (
                <p className="section-hint">
                  {section.archived
                    ? 'This section has students from a closed enrolment, so it is kept as a record.'
                    : 'Move or remove its students first.'}
                </p>
              )}
            </div>
          </div>
        </fieldset>
        {error && <div role="alert">{error}</div>}
        <footer>
          <Button type="button" variant="secondary" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button disabled={saving}>{saving ? 'Saving…' : 'Save section'}</Button>
        </footer>
      </Form>
      {confirmation}
    </>
  )
}

export function SectionManager({
  section,
  sections,
  changed,
  close,
  edit,
  removed,
}: Manager & {
  sections: SectionSeats[]
  close: () => void
  edit: (student: Enrollment) => void
  removed: () => Promise<void>
}) {
  const { token } = useWorkspace()
  const [view, setView] = useState<string>(views[0])
  const [adding, setAdding] = useState(false)
  const [promoting, setPromoting] = useState<{ id: string; version: number }[]>()
  const [creating, setCreating] = useState<{ year: number; grade: number }>()
  // Sections of the same branch come first in the list to move students to.
  const others = sections
    .filter((s) => s.id !== section.id && s.grade === section.grade && s.year === section.year)
    .sort(
      (a, b) => Number(b.branchId === section.branchId) - Number(a.branchId === section.branchId),
    )
  // Creating next year's section takes over the screen and then returns to the promotion.
  if (creating)
    return (
      <CreateSection
        token={token}
        grade={classTitle(creating.grade)}
        year={creating.year}
        branch={section.branchId}
        close={() => setCreating(undefined)}
        done={async (message) => {
          await changed(message)
          setCreating(undefined)
        }}
      />
    )
  return (
    <Dialog title={sectionLabel(section)} close={close}>
      {promoting ? (
        <PromoteStudents
          {...{ section, sections, changed }}
          students={promoting}
          back={() => setPromoting(undefined)}
          create={(year, grade) => setCreating({ year, grade })}
        />
      ) : adding ? (
        <AddStudents section={section} changed={changed} back={() => setAdding(false)} />
      ) : (
        <>
          <div className="section-tabs">
            <Tabs values={views} value={view} select={setView} />
          </div>
          {view === 'Students' ? (
            <SectionPupils
              {...{ section, others, changed, edit }}
              add={() => setAdding(true)}
              promote={setPromoting}
            />
          ) : (
            // A saved change starts the form again from the new values.
            <SectionDetails key={section.version} {...{ section, changed, close, removed }} />
          )}
        </>
      )}
    </Dialog>
  )
}
