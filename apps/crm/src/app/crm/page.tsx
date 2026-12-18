'use client'
import { AppHome } from '@campus/workspace/AppHome'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
export default function Page() {
  const { data } = useWorkspace()
  return (
    <AppHome app="CRM" title="Leads & relationships">
      {!data.permissions.crmRead && (
        <section className="panel app-preview">
          <h2>My tasks</h2>
          {!data.assignments.length && <p>No assigned tasks.</p>}
          {data.assignments.map((t, i) => (
            <div key={i}>
              {t.title}
              <span>{t.done ? 'Completed' : t.due}</span>
            </div>
          ))}
        </section>
      )}
    </AppHome>
  )
}
