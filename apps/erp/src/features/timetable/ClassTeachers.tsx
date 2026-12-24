'use client'
import { useState } from 'react'
import { classTitle, type SchoolDay, type SectionSeats } from '@campus/contracts'
import { Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'

const none = 'none'

export function ClassTeachers({
  setup,
  canManage,
  done,
}: {
  setup: SchoolDay
  canManage: boolean
  done: (message: string) => void
}) {
  const { data, token } = useWorkspace()
  const [editing, setEditing] = useState<SectionSeats>()
  const sections = data.sections.filter((s) => s.year === setup.year)
  const current = (id: string) => setup.classTeachers.find((x) => x.sectionId === id)
  const names = new Map(setup.teachers.map((t) => [t.login, t.name]))
  if (!sections.length) return <p className="finance-empty">No sections for this year yet.</p>
  return (
    <>
      <div className="finance-heading">
        <div>
          <h2>Class teachers</h2>
          <p>
            A class teacher with the Education User role can mark attendance and approve leave for
            this section.
          </p>
        </div>
      </div>
      <div className="table-wrap finance-table">
        <table>
          <thead>
            <tr>
              <th>Section</th>
              <th>Class teacher</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {sections.map((s) => {
              const login = current(s.id)?.teacher
              return (
                <tr key={s.id}>
                  <td>
                    <strong>
                      {classTitle(s.grade)} · {s.label}
                    </strong>
                  </td>
                  <td data-label="Class teacher">
                    {login ? (names.get(login) ?? login) : 'Not assigned'}
                  </td>
                  <td>
                    {canManage && (
                      <button
                        className="text-action"
                        aria-label={`Change teacher for ${classTitle(s.grade)} · ${s.label}`}
                        onClick={() => setEditing(s)}
                      >
                        Change
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <ActionDialog
          title={`Class teacher for ${classTitle(editing.grade)} · ${editing.label}`}
          action="Save class teacher"
          close={() => setEditing(undefined)}
          submit={async (form) => {
            const teacher = String(form.get('teacher'))
            await request(`erp/sections/${editing.id}/teacher`, token, {
              teacher: teacher === none ? null : teacher,
              version: current(editing.id)?.version ?? 0,
            })
            setEditing(undefined)
            done('Class teacher saved')
          }}
        >
          <label className="full">
            Class teacher
            <Select
              name="teacher"
              label="Class teacher"
              defaultValue={current(editing.id)?.teacher ?? none}
              options={[
                { value: none, label: 'Not assigned' },
                ...setup.teachers
                  .filter((t) => t.eligible || t.login === current(editing.id)?.teacher)
                  .map((t) => ({ value: t.login, label: t.name })),
              ]}
            />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
