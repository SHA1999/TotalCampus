'use client'
import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowUpFromLine, Plus } from 'lucide-react'
import { newerThan, type Fleet, type FleetServer } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { Loading, plural } from '../shared/Shared'
import { History } from './History'
import { Releases } from './Releases'
import { Rollout } from './Rollout'
import { Servers } from './Servers'
import { Setup } from './Setup'
import { SetUpServer } from './SetUpServer'
import { StartUpdate } from './StartUpdate'
import '../shared/owner.css'
import './deployments.css'

const views = ['Servers', 'Releases', 'History'] as const
const open = (status: string) => ['Waiting', 'Running', 'Paused'].includes(status)

export function DeploymentsPage() {
  return (
    <Suspense fallback={<LoadingPanel label="Deployments" />}>
      <Deployments />
    </Suspense>
  )
}
function Deployments() {
  const router = useRouter()
  // A new school's page leads here to set up its server.
  const wanted = useSearchParams().get('school') ?? undefined
  const { data: workspace, version } = useWorkspace()
  const { data, error, reload } = useQuery<Fleet>('platform/fleet', version)
  const [view, setView] = useState<(typeof views)[number]>('Servers')
  const [dialog, setDialog] = useState<'server' | 'update' | undefined>(
    wanted ? 'server' : undefined,
  )
  const { setNotice, toast } = useNotice()
  // Something happens by itself while an update runs, a new server is about to join or a first copy is made.
  const moving =
    !!data &&
    (data.rollouts.some((r) => r.status === 'Running') ||
      data.servers.some(
        (s) => s.state === 'Waiting' || (s.state === 'Online' && s.backup?.state === 'Starting'),
      ))
  useFollow(moving, reload, 30000)
  if (!data) return <Loading {...{ error, reload }} label="Deployments" />
  const role = workspace.permissions.platform
  const settingUp = data.servers.filter((s) => s.setup)
  const first = new Set(settingUp.map((s) => s.setup!.rollout))
  const current = data.rollouts.filter((r) => open(r.status) && !first.has(r.id))
  const ended = data.rollouts.filter((r) => !open(r.status))
  const latest = data.releases.find((r) => !r.withdrawn)
  const closeSetup = () => {
    setDialog(undefined)
    if (wanted) router.replace('/platform/deployments')
  }
  const done = (message?: string) => {
    if (message) {
      closeSetup()
      setNotice(message)
    }
    void reload()
  }
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Deployments</h1>
          <p>{finding(data.servers, latest?.version)}</p>
        </div>
        <div className="finance-actions">
          {role === 'Owner' && (
            <Button variant="secondary" onClick={() => setDialog('server')}>
              <Plus size={16} />
              Set up a server
            </Button>
          )}
          {role !== 'Viewer' && (
            <Button
              disabled={!latest || !data.servers.some((s) => s.state !== 'Waiting')}
              onClick={() => setDialog('update')}
            >
              <ArrowUpFromLine size={16} />
              Update servers
            </Button>
          )}
        </div>
      </header>
      {error && <div role="alert">{error}</div>}
      {settingUp.map((s) => (
        <Setup
          key={s.id}
          server={s}
          rollout={data.rollouts.find((r) => r.id === s.setup!.rollout)}
          role={role}
          changed={done}
        />
      ))}
      {current.map((r) => (
        <Rollout key={r.id} rollout={r} servers={data.servers} role={role} changed={done} />
      ))}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs
            values={[...views]}
            value={view}
            select={(v) => setView(v as typeof view)}
            counts={{
              Servers: data.servers.length,
              Releases: data.releases.length,
              History: ended.length,
            }}
          />
        </div>
        {view === 'Servers' && <Servers fleet={data} role={role} changed={done} />}
        {view === 'Releases' && <Releases fleet={data} role={role} changed={done} />}
        {view === 'History' && <History rollouts={ended} />}
      </section>
      {dialog === 'server' && role === 'Owner' && (
        <SetUpServer fleet={data} start={wanted} close={closeSetup} done={done} />
      )}
      {dialog === 'update' && (
        <StartUpdate fleet={data} close={() => setDialog(undefined)} done={done} />
      )}
      {toast}
    </div>
  )
}

// What someone should know first: a server in trouble, then servers that are behind.
function finding(servers: FleetServer[], latest?: string) {
  if (!servers.length)
    return 'Set up the first server to see which release it runs and update it here.'
  const names = (list: FleetServer[]) =>
    list.length === 1 ? list[0].name : plural(list.length, 'server')
  const silent = servers.filter((s) => s.state === 'Silent')
  const unwell = servers.filter((s) => s.state === 'Unwell')
  if (unwell.length) return `${names(unwell)} ${unwell.length === 1 ? 'is' : 'are'} not well.`
  if (silent.length)
    return `${names(silent)} ${silent.length === 1 ? 'has' : 'have'} stopped reporting.`
  if (!latest) return 'No release yet. Add one to install it on your servers.'
  const stuck = servers.filter((s) => s.setup?.status === 'Failed' && !s.release)
  if (stuck.length) return `${names(stuck)} could not be set up.`
  const fresh = servers.filter((s) => s.setup && !s.release)
  if (fresh.length) return `${names(fresh)} ${fresh.length === 1 ? 'is' : 'are'} being set up.`
  const behind = servers.filter((s) => !s.release || newerThan(latest, s.release))
  return behind.length
    ? `${behind.length} of ${plural(servers.length, 'server')} ${behind.length === 1 ? 'does' : 'do'} not run ${latest} yet.`
    : `Every server runs ${latest}, the newest release.`
}
