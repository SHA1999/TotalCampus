'use client'
import { useState } from 'react'
import type { PlatformSettings } from '@campus/contracts'
import { Button, Form, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { useWork } from '@campus/workspace/lib/useWork'
import { Loading } from '../shared/Shared'
import '../shared/owner.css'

export function SettingsPage() {
  const { data: workspace, token, open } = useWorkspace()
  const { data, error, reload } = useQuery<PlatformSettings>('platform/settings')
  const [problem, setProblem] = useState('')
  const { working, run } = useWork()
  const { setNotice, toast } = useNotice()
  if (!data) return <Loading {...{ error, reload }} label="Portal settings" />
  const owner = workspace.permissions.platform === 'Owner'
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Portal settings</h1>
          <p>
            {owner
              ? 'Your company on invoices, and what a new school starts with.'
              : 'Only an owner can change these.'}
          </p>
        </div>
        <Button variant="secondary" onClick={() => open('Security')}>
          Your sign-in and security
        </Button>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Portal settings">
        <Form
          key={data.version}
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const field = (key: string) => String(form.get(key) ?? '').trim()
            void run('save', async () => {
              setProblem('')
              try {
                await request('platform/settings', token, {
                  version: data.version,
                  company: field('company'),
                  address: field('address'),
                  gstin: field('gstin'),
                  gst: Number(field('gst')),
                  trialDays: Number(field('trialDays')),
                  dueDays: Number(field('dueDays')),
                })
                setNotice('Settings saved')
                await reload()
              } catch (err) {
                setProblem((err as Error).message)
              }
            })
          }}
        >
          <fieldset disabled={!owner || !!working}>
            <div className="grid finance-grid">
              <label className="full">
                Company name
                <input name="company" required maxLength={120} defaultValue={data.company} />
              </label>
              <label className="full">
                Address
                <input name="address" maxLength={300} defaultValue={data.address} />
              </label>
              <label>
                GSTIN
                <input
                  name="gstin"
                  maxLength={15}
                  defaultValue={data.gstin}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label>
                GST on invoices (%)
                <input name="gst" type="number" required min={0} max={28} defaultValue={data.gst} />
              </label>
              <label>
                Free trial (days)
                <input
                  name="trialDays"
                  type="number"
                  required
                  min={1}
                  max={180}
                  defaultValue={data.trialDays}
                />
              </label>
              <label>
                Time to pay (days)
                <input
                  name="dueDays"
                  type="number"
                  required
                  min={0}
                  max={90}
                  defaultValue={data.dueDays}
                />
              </label>
            </div>
          </fieldset>
          {problem && <div role="alert">{problem}</div>}
          {owner && (
            <footer>
              <Button disabled={!!working}>
                {working ? <Working>Saving…</Working> : 'Save settings'}
              </Button>
            </footer>
          )}
        </Form>
      </section>
      {toast}
    </div>
  )
}
