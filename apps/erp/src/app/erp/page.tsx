'use client'
import type { StudentSummary } from '@campus/contracts'
import { AppHome } from '@campus/workspace/AppHome'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney } from '@campus/workspace/lib/format'

export default function Page() {
  const { data, version } = useWorkspace()
  const { permissions, sections } = data
  const { data: totals } = useQuery<StudentSummary>(
    permissions.roster || permissions.fees ? 'students/summary' : undefined,
    version,
  )
  const due = totals?.due ?? 0
  return (
    <AppHome app="ERP" title="School operations">
      <div className="app-grid">
        {totals && permissions.roster && (
          <section className="panel app-preview">
            <h2>Student placement</h2>
            <div>
              Sections across all years <strong>{sections.length}</strong>
            </div>
            <div>
              Placed students{' '}
              <strong>
                {totals.placed} of {totals.students}
              </strong>
            </div>
            <div>
              Awaiting placement <strong>{totals.students - totals.placed}</strong>
            </div>
            {!sections.length && permissions.manageAcademics && (
              <p>Open Students to create your first section.</p>
            )}
          </section>
        )}
        {totals && permissions.fees && (
          <section className="panel app-preview">
            <h2>Admission fees · Simulation</h2>
            <div>
              Unpaid invoices <strong>{totals.unpaid}</strong>
            </div>
            <div>
              Outstanding <strong>{exactMoney(due)}</strong>
            </div>
            <div>
              Settled <strong>{exactMoney((totals.billed ?? 0) - due)}</strong>
            </div>
          </section>
        )}
      </div>
    </AppHome>
  )
}
