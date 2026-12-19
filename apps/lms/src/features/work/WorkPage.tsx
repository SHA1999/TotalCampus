'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus } from 'lucide-react'
import type { Learning, Teaching } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { Frame, link, Pending, type Learner } from '../shared/Frame'
import { LearnerWorkView } from './LearnerWorkView'
import { waiting } from './status'
import { LearnerWorkTable, WorkTable } from './WorkTable'
import { WorkView } from './WorkView'

const WorkDialog = dynamic(() => import('./WorkDialog').then((m) => m.WorkDialog), {
  loading: () => <LoadingOverlay />,
})

export function WorkPage() {
  return (
    <Frame
      at="work"
      title="Classwork"
      about="Assignments and quizzes, answers and marks."
      staff={() => <StaffWork />}
      learner={(learner) => <LearnerClasswork key={learner.child.id} {...learner} />}
    />
  )
}

function StaffWork() {
  const id = useSearchParams().get('work')
  return id ? <WorkView key={id} id={id} /> : <AllWork />
}

const filters = ['All', 'To mark', 'Drafts']
function AllWork() {
  const router = useRouter()
  const { permissions: p } = useWorkspace().data
  const { data, error, reload } = useReport<Teaching>('learning/teaching')
  const [filter, setFilter] = useState('All')
  const [creating, setCreating] = useState(false)
  if (!data) return <Pending error={error} reload={reload} label="classwork" />
  const every = p.manageAcademics || p.profiles.includes('Moderator')
  const classes = data.classes.filter((x) => every || x.mine)
  const work = data.work.filter(
    (x) => filter === 'All' || (filter === 'To mark' ? x.toMark > 0 : !x.published),
  )
  return (
    <section className="panel" aria-label="Classwork">
      {error && <div role="alert">{error}</div>}
      <div className="toolbar">
        <Tabs values={filters} value={filter} select={setFilter} />
        {classes.length > 0 && (
          <div className="tools">
            <Button onClick={() => setCreating(true)}>
              <Plus size={17} /> New classwork
            </Button>
          </div>
        )}
      </div>
      <WorkTable work={work} today={data.today} />
      {creating && (
        <WorkDialog
          classes={classes}
          today={data.today}
          close={() => setCreating(false)}
          done={(id) => router.push(link('work', { work: id }))}
        />
      )}
    </section>
  )
}

function LearnerClasswork(learner: Learner) {
  const id = useSearchParams().get('work')
  return id ? <LearnerWorkView key={id} id={id} {...learner} /> : <LearnerList {...learner} />
}

const steps = ['To do', 'Done', 'All']
function LearnerList({ child, today, link }: Learner) {
  const { data, error, reload } = useReport<Learning>('learning/students/' + child.id)
  const [step, setStep] = useState('To do')
  if (!data) return <Pending error={error} reload={reload} label="classwork" />
  const work = data.work.filter((x) => step === 'All' || waiting(x, today) === (step === 'To do'))
  return (
    <section className="panel" aria-label="Classwork">
      {error && <div role="alert">{error}</div>}
      <div className="toolbar">
        <Tabs values={steps} value={step} select={setStep} />
      </div>
      <LearnerWorkTable
        work={step === 'To do' ? work : [...work].reverse()}
        today={today}
        link={link}
        empty={step === 'To do' ? 'All classwork is handed in.' : 'No classwork yet.'}
      />
    </section>
  )
}
