'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { PlatformOverview } from '@campus/contracts'
import { Button } from '@campus/ui'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { compact } from '@campus/workspace/lib/format'
import { AddSchool } from '../schools/AddSchool'
import { schoolPath } from '../schools/paths'
import { Joined, SignIns } from '../shared/Columns'
import { count, Loading, Log, plural } from '../shared/Shared'
import { attention } from './attention'
import { Skyline } from './Skyline'
import '../shared/owner.css'

export function OverviewPage() {
  const { open, version } = useWorkspace()
  const router = useRouter()
  const { data, error, reload } = useQuery<PlatformOverview>('platform', version)
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading {...{ error, reload }} label="Overview" />
  const schools = data.schools.filter((x) => x.status !== 'Closed')
  const paying = schools.filter((x) => x.status === 'Active')
  const students = schools.reduce((sum, x) => sum + x.students, 0)
  const monthly = paying.reduce((sum, x) => sum + x.monthly, 0)
  const trials = schools.filter((x) => x.status === 'Trial')
  const active = schools.reduce((sum, x) => sum + x.activeWeek, 0)
  const todo = attention(schools, data.today)
  const go = (school: string) => router.push(schoolPath(school))
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Overview</h1>
          <p>Every school on CampusWeave, as it stands now.</p>
        </div>
        {data.role !== 'Viewer' && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={16} />
            Add school
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="owner-hero" aria-labelledby="owner-headline">
        <div className="owner-headline">
          <div>
            <h2 id="owner-headline">
              {plural(students, 'student')} in {plural(schools.length, 'school')}
            </h2>
            <p>
              {monthly
                ? `Active schools are worth ${compact(monthly)} a month at their size today, before GST.`
                : 'No active school has a paid plan yet.'}
              {trials.length > 0 && ` ${plural(trials.length, 'more school')} on trial.`}
            </p>
          </div>
          <dl>
            <div>
              <dt>People active this week</dt>
              <dd>{count(active)}</dd>
            </div>
            <div>
              <dt>A year at this size</dt>
              <dd>{compact(monthly * 12)}</dd>
            </div>
            <div>
              <dt>
                {data.unpaid.overdue
                  ? `Unpaid, ${count(data.unpaid.overdue)} overdue`
                  : 'Unpaid invoices'}
              </dt>
              <dd>{compact(data.unpaid.amount)}</dd>
            </div>
          </dl>
        </div>
        {schools.length ? (
          <Skyline schools={schools} open={go} openAll={() => open('Schools')} />
        ) : (
          <p>Add your first school. It starts with a free trial.</p>
        )}
      </section>
      <div className="owner-split">
        <section aria-labelledby="attention-title">
          <h2 id="attention-title">
            {todo.length ? `${plural(todo.length, 'thing')} to look at` : 'Nothing needs you today'}
          </h2>
          <p>Trials, plan limits and schools that have gone quiet.</p>
          <ul className="owner-todo">
            {todo.slice(0, 7).map((x) => (
              <li key={x.school + x.text}>
                <button onClick={() => go(x.school)}>
                  <span>
                    <b>{x.name}</b> {x.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {todo.length > 7 && (
            <button className="text-action" onClick={() => open('Schools')}>
              See all schools
            </button>
          )}
        </section>
        <section aria-labelledby="joined-title">
          <h2 id="joined-title">New students</h2>
          <p>Students added in each of the last 12 months.</p>
          <Joined points={data.growth.joined} />
        </section>
      </div>
      <div className="owner-split">
        <section aria-labelledby="signins-title">
          <h2 id="signins-title">People signing in each day</h2>
          <p>Staff, parents and students over the last 30 days.</p>
          <SignIns points={data.growth.signIns} />
        </section>
        <section aria-labelledby="activity-title">
          <h2 id="activity-title">What your team did</h2>
          <p>The latest changes to accounts, plans and invoices.</p>
          <Log entries={data.activity} school />
          <button className="text-action" onClick={() => open('Activity')}>
            See all activity
          </button>
        </section>
      </div>
      {adding && (
        <AddSchool
          close={() => setAdding(false)}
          done={() => void reload()}
          show={(school) => go(school)}
        />
      )}
    </div>
  )
}
