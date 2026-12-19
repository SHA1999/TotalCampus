'use client'
import { AppHome } from '@campus/workspace/AppHome'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { money } from '@campus/workspace/lib/format'

export default function Page() {
  const { permissions, students, sections } = useWorkspace().data
  const placed = students.filter((student) => student.placement).length
  const outstanding = students.filter((student) => student.paid === false)
  const total = (paid: boolean) =>
    money(
      students.reduce(
        (sum, student) => (student.paid === paid ? sum + (student.amount ?? 0) : sum),
        0,
      ),
    )
  return (
    <AppHome app="ERP" title="School operations">
      <div className="app-grid">
        {permissions.roster && (
          <section className="panel app-preview">
            <h2>Student placement</h2>
            <div>
              Sections across all years <strong>{sections.length}</strong>
            </div>
            <div>
              Placed students{' '}
              <strong>
                {placed} of {students.length}
              </strong>
            </div>
            <div>
              Awaiting placement <strong>{students.length - placed}</strong>
            </div>
            {!sections.length && permissions.manageAcademics && (
              <p>Open Students to create your first section.</p>
            )}
          </section>
        )}
        {permissions.fees && (
          <section className="panel app-preview">
            <h2>Admission fees · Simulation</h2>
            <div>
              Unpaid invoices <strong>{outstanding.length}</strong>
            </div>
            <div>
              Outstanding <strong>{total(false)}</strong>
            </div>
            <div>
              Collected <strong>{total(true)}</strong>
            </div>
          </section>
        )}
      </div>
    </AppHome>
  )
}
