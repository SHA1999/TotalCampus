import dynamic from 'next/dynamic'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { Teaching } from '@campus/contracts'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { link } from '../shared/Frame'
import { count, type Now } from '../shared/time'
import { greeting } from './greeting'

const WorkDialog = dynamic(() => import('../work/WorkDialog').then((m) => m.WorkDialog), {
  loading: () => <LoadingOverlay />,
})

export function TeacherHero({ data, now }: { data: Teaching; now: Now }) {
  const router = useRouter()
  const { operator, permissions: p } = useWorkspace().data
  const [creating, setCreating] = useState(false)
  const every = p.manageAcademics || p.profiles.includes('Moderator')
  const classes = data.classes.filter((x) => every || x.mine)
  const answers = data.work.reduce((sum, x) => sum + x.toMark, 0)
  const drafts = data.work.filter((x) => !x.published).length
  const facts = [
    ['Answers to mark', answers],
    ['Questions to answer', data.questions.length],
    ['Drafts', drafts],
  ] as const
  return (
    <section className="lms-hero lms-hero-home" aria-label="Your day">
      <div className="lms-hero-main">
        <h2>{greeting(now, operator)}</h2>
        <p>
          {data.lectures.length
            ? `You have ${count(data.lectures.length, 'lecture')} today.`
            : 'You have no lectures today.'}
        </p>
        {classes.length > 0 && (
          <button className="lms-hero-button" onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden /> Create a quiz
          </button>
        )}
      </div>
      <dl>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className="lms-hero-number">{value}</dd>
          </div>
        ))}
      </dl>
      {creating && (
        <WorkDialog
          classes={classes}
          quiz={{}}
          today={data.today}
          close={() => setCreating(false)}
          done={(id) => router.push(link('work', { work: id }))}
        />
      )}
    </section>
  )
}
