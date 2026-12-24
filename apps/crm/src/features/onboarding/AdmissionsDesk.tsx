'use client'
import { useState } from 'react'
import { Tabs } from '@campus/ui'
import { OnboardingPage } from './OnboardingPage'
import { ApplicationsPage } from '../applications/ApplicationsPage'

// One desk for admissions. Online applications (interviews and offers) and admission cases
// share the family's id: accepting an offer opens the case, and the case creates the student.
const tabs = {
  'Admission cases': '/admissions/onboarding',
  'Online applications': '/admissions/applications',
}
type Tab = keyof typeof tabs

export function AdmissionsDesk({ initial }: { initial: Tab }) {
  const [tab, setTab] = useState<Tab>(initial)
  return (
    <>
      <div className="admissions-tabs">
        <Tabs
          values={Object.keys(tabs)}
          value={tab}
          select={(value) => {
            setTab(value as Tab)
            window.history.replaceState(null, '', tabs[value as Tab])
          }}
        />
      </div>
      {tab === 'Admission cases' ? <OnboardingPage /> : <ApplicationsPage />}
    </>
  )
}
