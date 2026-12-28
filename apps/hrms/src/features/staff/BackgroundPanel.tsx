'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { StaffRecords } from '@campus/contracts'
import { Button } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import { Facts } from './ProfileFacts'

const BackgroundDialog = dynamic(
  () => import('./BackgroundDialog').then((m) => m.BackgroundDialog),
  { loading: () => <LoadingOverlay /> },
)

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const duration = (months: number) =>
  [
    months >= 12 && count(Math.floor(months / 12), 'year'),
    (months % 12 || !months) && count(months % 12, 'month'),
  ]
    .filter(Boolean)
    .join(' ')

export function BackgroundFacts({ records }: { records: StaffRecords }) {
  const { background: b, teachingMonths } = records
  return (
    <Facts
      rows={[
        [
          'Qualifications',
          !!b?.qualifications.length && (
            <ul>
              {b.qualifications.map((q, i) => (
                <li key={i}>
                  {q.name}
                  <small>
                    {[q.level, q.institution, q.year, q.result].filter(Boolean).join(' · ')}
                  </small>
                </li>
              ))}
            </ul>
          ),
        ],
        ['Can teach', b?.subjects.join(', ')],
        ['Teaching experience', teachingMonths !== null && duration(teachingMonths)],
        [
          'Earlier jobs',
          !!b?.jobs.length && (
            <ul>
              {b.jobs.map((job, i) => (
                <li key={i}>
                  {job.role}, {job.employer}
                  <small>
                    {pretty(job.from, true)} to {pretty(job.to, true)}
                    {job.teaching && ' · Teaching'}
                  </small>
                </li>
              ))}
            </ul>
          ),
        ],
      ]}
    />
  )
}

export function BackgroundPanel({
  id,
  name,
  records,
  today,
  edit,
  saved,
}: {
  id: string
  name: string
  records: StaffRecords
  today: string
  edit: boolean
  saved: () => void
}) {
  const [editing, setEditing] = useState(false)
  return (
    <section className="panel" aria-labelledby="staff-background">
      <div className="finance-heading">
        <h2 id="staff-background">Qualifications and experience</h2>
        {edit && (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            <Pencil size={14} /> Edit qualifications
          </Button>
        )}
      </div>
      <BackgroundFacts records={records} />
      {editing && (
        <BackgroundDialog
          id={id}
          name={name}
          today={today}
          old={records.background}
          close={() => setEditing(false)}
          done={() => {
            setEditing(false)
            saved()
          }}
        />
      )}
    </section>
  )
}
