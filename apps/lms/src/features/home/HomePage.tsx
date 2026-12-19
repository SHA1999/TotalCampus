'use client'
import { ArrowRight } from 'lucide-react'
import { NoticeBoard } from '@campus/workspace/features/notices/NoticeBoard'
import { allowed } from '@campus/workspace/layouts/navigation'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { Frame } from '../shared/Frame'
import { LearnerHome } from './LearnerHome'
import { TeachingHome } from './TeachingHome'

export function HomePage() {
  const { data, open } = useWorkspace()
  return (
    <>
      <Frame
        at="home"
        title="LMS"
        about={'Today’s lectures and classwork · ' + data.name}
        staff={() => <TeachingHome />}
        learner={(learner) => <LearnerHome key={learner.child.id} {...learner} />}
      />
      <NoticeBoard />
      {allowed('Learning', data.permissions) && (
        <section className="app-grid">
          <button className="panel app-line app-link" onClick={() => open('Learning')}>
            Open Learning
            <ArrowRight size={16} />
          </button>
        </section>
      )}
    </>
  )
}
