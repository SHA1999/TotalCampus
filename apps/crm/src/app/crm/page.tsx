'use client'
import { AppHome } from '@campus/workspace/AppHome'
import { Home } from '../../features/home/Home'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
export default function Page() {
  const { data } = useWorkspace()
  if (data.permissions.crmRead) return <Home />
  return (
    <AppHome app="CRM" title="Leads & relationships">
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
    </AppHome>
  )
}
