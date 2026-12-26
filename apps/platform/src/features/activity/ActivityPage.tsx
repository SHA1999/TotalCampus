'use client'
import { useState } from 'react'
import type { PlatformLogEntry } from '@campus/contracts'
import { Button, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { useWork } from '@campus/workspace/lib/useWork'
import { Loading, Log } from '../shared/Shared'
import '../shared/owner.css'

type Page = { entries: PlatformLogEntry[]; more: boolean }
export function ActivityPage() {
  const { token, version } = useWorkspace()
  const { data, error, reload } = useQuery<Page>('platform/activity', version)
  const [older, setOlder] = useState<Page>()
  const [problem, setProblem] = useState('')
  const { working, run } = useWork()
  if (!data) return <Loading {...{ error, reload }} label="Activity" />
  const last = older?.entries.at(-1) ?? data.entries.at(-1)
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Activity</h1>
          <p>Everything your team changed. Nobody can edit or delete a line.</p>
        </div>
      </header>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      <section aria-label="Activity">
        <Log entries={[...data.entries, ...(older?.entries ?? [])]} school />
      </section>
      {(older ?? data).more && last && (
        <div>
          <Button
            variant="secondary"
            disabled={!!working}
            onClick={() =>
              void run('older', async () => {
                try {
                  const next = await request<Page>('platform/activity?before=' + last.id, token)
                  setOlder((o) => ({ ...next, entries: [...(o?.entries ?? []), ...next.entries] }))
                } catch (err) {
                  setProblem((err as Error).message)
                }
              })
            }
          >
            {working ? <Working>Loading…</Working> : 'Show earlier activity'}
          </Button>
        </div>
      )}
    </div>
  )
}
