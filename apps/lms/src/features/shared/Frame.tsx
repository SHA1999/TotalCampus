'use client'
import { Suspense, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { classTitle, type FamilyChild, type Learners } from '@campus/contracts'
import { Select, Tabs } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useReport } from '@campus/workspace/features/forms/shared'
import { useChild } from '@campus/workspace/lib/useChild'
import './lms.css'
import './look.css'

export const paths = {
  home: '/lms',
  classes: '/lms/classes',
  work: '/lms/classwork',
  courses: '/lms/courses',
  library: '/lms/library',
} as const
export type Params = Record<string, string>
export type Link = (to: keyof typeof paths, params?: Params) => string
export const link: Link = (to, params = {}) => {
  const query = new URLSearchParams(params).toString()
  return paths[to] + (query && '?' + query)
}

export const classLink = (x: { sectionId: string; subjectId: string }, tab?: string) =>
  link('classes', { class: x.sectionId + '.' + x.subjectId, ...(tab ? { tab } : {}) })

export type Learner = { child: FamilyChild; today: string; link: Link }
type FrameProps = {
  at: keyof typeof paths
  title: string
  about: string
  staff: () => ReactNode
  learner: (learner: Learner) => ReactNode
}

// Teachers and families share each page. A teacher who is also a parent can switch between the two.
export function Frame(props: FrameProps) {
  return (
    <Suspense fallback={<LoadingPanel label={props.title} />}>
      <Views {...props} />
    </Suspense>
  )
}

function Views({ at, title, about, staff, learner }: FrameProps) {
  const { permissions: p } = useWorkspace().data
  const router = useRouter()
  const view = useSearchParams().get('view')
  const both = p.teach && p.family
  const family = p.family && (!p.teach || view === 'family')
  const tabs = both && (
    <Tabs
      values={['Teaching', 'Family']}
      value={family ? 'Family' : 'Teaching'}
      select={(view) => router.push(link(at, view === 'Family' ? { view: 'family' } : {}))}
    />
  )
  if (family) return <FamilyFrame {...{ at, title, learner, tabs, both }} />
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>{title}</h1>
          <p>{about}</p>
        </div>
        {tabs}
      </header>
      {p.teach && staff()}
    </div>
  )
}

function FamilyFrame({
  at,
  title,
  learner,
  tabs,
  both,
}: Pick<FrameProps, 'at' | 'title' | 'learner'> & { tabs: ReactNode; both: boolean }) {
  const router = useRouter()
  const { data, error, reload } = useReport<Learners>('learning/students')
  const { child, remember } = useChild(data?.children)
  if (!data) return <Pending error={error} reload={reload} label={title} />
  const view: Params = both ? { view: 'family' } : {}
  const several = data.children.length > 1
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>{title}</h1>
          <p className="lms-child">
            {child
              ? [
                  child.name,
                  `${classTitle(child.grade)}${child.section ? ' ' + child.section : ''}`,
                  child.branch,
                  !child.active && 'Left the school',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'Lessons, lectures and classwork.'}
          </p>
        </div>
        <div className="finance-actions">
          {tabs}
          {several && child && (
            <Select
              label="Student"
              value={child.id}
              onChange={(student) => {
                remember(student)
                router.push(link(at, { ...view, student }))
              }}
              options={data.children.map((x) => ({ value: x.id, label: x.name }))}
            />
          )}
        </div>
      </header>
      {child ? (
        learner({
          child,
          today: data.today,
          link: (to, params) =>
            link(to, { ...view, ...(several ? { student: child.id } : {}), ...params }),
        })
      ) : (
        <section className="panel">
          <p className="finance-empty">
            No student is linked to your sign-in yet. Ask the school office to verify and link it.
          </p>
        </section>
      )}
    </div>
  )
}

export function Pending({
  error,
  reload,
  label,
}: {
  error: string
  reload: () => Promise<void>
  label: string
}) {
  return error ? (
    <div role="alert">
      {error} <button onClick={() => void reload()}>Try again</button>
    </div>
  ) : (
    <LoadingPanel label={label} />
  )
}
