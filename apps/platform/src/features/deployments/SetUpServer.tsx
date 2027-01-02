import { useState } from 'react'
import {
  schoolApps,
  type Fleet,
  type FleetServer,
  type PlatformOverview,
  type SchoolAccount,
  type ServerApp,
  type ServerConnection,
  type ServerSetupStarted,
} from '@campus/contracts'
import { Checkbox, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { CommandDialog } from './ServerCode'
import { backupFrom, KeepDays, StoreFields, storeFrom } from './Store'
import { appText } from './text'

const none = 'none'
const ways = [
  { value: 'portal', label: 'The portal does it' },
  { value: 'command', label: 'I run a command on the server' },
]

// One form for a new school server at any provider. The portal connects once and installs everything.
export function SetUpServer({
  fleet,
  start = '',
  close,
  done,
}: {
  fleet: Fleet
  // The school to begin with.
  start?: string
  close: () => void
  done: (message?: string) => void
}) {
  const { token } = useWorkspace()
  const overview = useQuery<PlatformOverview>('platform')
  const releases = fleet.releases.filter((r) => !r.withdrawn)
  const [school, setSchool] = useState(start)
  const [version, setVersion] = useState(releases[0]?.version ?? '')
  const [apps, setApps] = useState<ServerApp[]>([...schoolApps])
  const [way, setWay] = useState('portal')
  const [hidden, setHidden] = useState(false)
  const [files, setFiles] = useState('disk')
  const [backups, setBackups] = useState('')
  const [made, setMade] = useState<{ name: string; command: string }>()
  if (made) return <CommandDialog {...made} close={close} />
  const title = 'Set up a server'
  if (!releases.length)
    return (
      <Dialog title={title} close={close}>
        <p className="finance-empty">
          Add a release first, under Releases. A new server installs it right away.
        </p>
      </Dialog>
    )
  if (!overview.data)
    return (
      <Dialog title={title} close={close}>
        {overview.error ? (
          <div role="alert">{overview.error}</div>
        ) : (
          <LoadingPanel label="Schools" />
        )}
      </Dialog>
    )
  const placed = new Set(fleet.servers.flatMap((s) => s.schools.map((x) => x.school)))
  const free = overview.data.schools.filter((s) => s.status !== 'Closed' && !placed.has(s.school))
  const chosen: SchoolAccount | undefined = free.find((s) => s.school === school)
  return (
    <ActionDialog
      title={title}
      action="Set up server"
      size="wide"
      disabled={(!chosen && school !== none) || !backups}
      close={close}
      submit={async (form, id) => {
        const field = (key: string) => String(form.get(key) ?? '').trim()
        const { command } = await request<ServerSetupStarted>('platform/fleet/setups', token, {
          id,
          name: field('name'),
          environment: chosen ? 'Live' : 'Test',
          address: field('address').replace(/\/+$/, ''),
          school: chosen?.school ?? null,
          admin: field('admin'),
          apps,
          release: version,
          privateCertificate: hidden,
          connection: way === 'portal' ? connectionOf(form) : null,
          files: files === 'store' ? storeFrom(form, 'files') : files,
          backups: backups === 'store' ? backupFrom(form) : null,
        })
        if (command) setMade({ name: field('name'), command })
        done(command ? undefined : 'Setting up the server')
      }}
    >
      <label>
        School
        <Select
          label="School"
          value={school}
          onChange={setSchool}
          placeholder="Choose a school"
          options={[
            ...free.map((s) => ({ value: s.school, label: s.name })),
            { value: none, label: 'No school, for testing only' },
          ]}
        />
        <small>Add a new school under Schools first. Each school gets its own server.</small>
      </label>
      {chosen && (
        <label>
          First administrator
          <input
            key={school}
            name="admin"
            required
            minLength={2}
            maxLength={120}
            defaultValue={chosen.contact}
            autoComplete="off"
          />
          <small>You get their first password here when the server is ready.</small>
        </label>
      )}
      <label>
        Server name
        <input
          key={school}
          name="name"
          required
          minLength={2}
          maxLength={60}
          defaultValue={chosen ? `${chosen.name.slice(0, 52)} server` : ''}
          autoComplete="off"
        />
      </label>
      <label>
        Web address
        <input
          name="address"
          type="url"
          required
          maxLength={200}
          pattern="https://[a-z0-9.\-]+/?"
          data-pattern-message="Enter an address such as https://school.example.com."
          placeholder="https://school.example.com"
          autoComplete="off"
        />
        <small>Point this name to the server first, where the domain is managed.</small>
      </label>
      <AppChoice apps={apps} change={setApps} />
      <label>
        Release
        <Select
          label="Release"
          value={version}
          onChange={setVersion}
          options={releases.map((r) => r.version)}
        />
      </label>
      <label>
        Who installs it
        <Select label="Who installs it" value={way} onChange={setWay} options={ways} />
        <small>
          {way === 'portal'
            ? 'It connects once over SSH and keeps no password or key.'
            : 'For a server that this portal cannot reach.'}
        </small>
      </label>
      {way === 'portal' && <Connection />}
      <label className="full">
        Uploaded files
        <Select
          label="Uploaded files"
          value={files}
          onChange={setFiles}
          options={[
            { value: 'disk', label: 'On the server’s own disk' },
            { value: 'store', label: 'In an S3 store that I choose' },
            ...(fleet.buckets
              ? [{ value: 'r2', label: 'In a new bucket of our Cloudflare R2 account' }]
              : []),
          ]}
        />
        <small>
          {files === 'disk'
            ? 'They stay where the server is. The database backups do not include them.'
            : files === 'r2'
              ? 'Encrypted before they leave the server. Cloudflare does not promise that they stay in India.'
              : 'Encrypted before they leave the server.'}
        </small>
      </label>
      {files === 'store' && <StoreFields name="files" what="files" />}
      <label className="full">
        Database backups
        <Select
          label="Database backups"
          value={backups}
          onChange={setBackups}
          placeholder="Choose where they go"
          options={[
            { value: 'store', label: 'In an S3 store that I choose' },
            { value: none, label: 'None away from the server' },
          ]}
        />
        <small>
          {backups === none
            ? 'If the server is lost, the school’s records are lost with it. You can add backups later.'
            : 'A full copy each day and every change within about five minutes, encrypted on the server first.'}
        </small>
      </label>
      {backups === 'store' && (
        <>
          <StoreFields name="backups" what="backups" />
          <KeepDays />
        </>
      )}
      <label className="full check fleet-hidden">
        <Checkbox checked={hidden} onCheckedChange={(on) => setHidden(on === true)} />
        <span>
          The internet cannot reach this server
          <small>
            It then makes its own certificate, which each computer of the school has to trust.
          </small>
        </span>
      </label>
      <p className="full finance-copy">
        Use an empty server from any provider, with Ubuntu 24.04, at least 4 GB of memory and ports
        80 and 443 open. Take 2 processors and 8 GB for about 1,000 students.
      </p>
    </ActionDialog>
  )
}

export function AppChoice({
  apps,
  change,
}: {
  apps: ServerApp[]
  change: (apps: ServerApp[]) => void
}) {
  return (
    <fieldset className="full fleet-choice">
      <legend>Apps</legend>
      {[...schoolApps, ...(apps.includes('Platform') ? (['Platform'] as const) : [])].map((app) => (
        <label key={app} className="check">
          <Checkbox
            checked={apps.includes(app)}
            disabled={app === 'ERP'}
            onCheckedChange={(on) =>
              change(on === true ? [...apps, app] : apps.filter((x) => x !== app))
            }
          />
          <span>
            {appText[app].name}
            <small>{appText[app].about}</small>
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function Connection({ host }: { host?: string }) {
  const [kind, setKind] = useState('password')
  const [user, setUser] = useState('root')
  return (
    <>
      <label>
        Server address
        <input
          name="host"
          required
          maxLength={253}
          pattern="[A-Za-z0-9]([A-Za-z0-9.:\-]*[A-Za-z0-9])?"
          data-pattern-message="Enter the IP address or the name of the server."
          placeholder="203.0.113.10"
          defaultValue={host}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label>
        SSH port
        <input name="port" type="number" required min={1} max={65535} defaultValue={22} />
      </label>
      <label>
        User on the server
        <input
          name="user"
          required
          pattern="[a-z_][a-z0-9_\-]{0,31}"
          data-pattern-message="Enter the user name on the server, such as root or ubuntu."
          value={user}
          onChange={(e) => setUser(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label>
        Sign in with
        <Select
          label="Sign in with"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'password', label: 'Password' },
            { value: 'key', label: 'Private key' },
          ]}
        />
      </label>
      {kind === 'key' && (
        <>
          <label className="full">
            Private key
            <textarea
              name="privateKey"
              required
              rows={4}
              maxLength={20000}
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label>
            Passphrase of the key, if it has one
            <input name="passphrase" type="password" maxLength={200} autoComplete="off" />
          </label>
        </>
      )}
      {(kind === 'password' || user !== 'root') && (
        <label>
          {kind === 'password' ? 'Password' : `Password of ${user || 'the user'}, if sudo asks`}
          <input
            name="password"
            type="password"
            required={kind === 'password'}
            maxLength={200}
            autoComplete="off"
          />
        </label>
      )}
    </>
  )
}
function connectionOf(form: FormData): ServerConnection {
  // A password may begin or end with a space.
  const field = (key: string) => String(form.get(key) ?? '')
  return {
    host: field('host').trim(),
    port: Number(field('port')),
    user: field('user').trim(),
    password: field('password'),
    privateKey: field('privateKey'),
    passphrase: field('passphrase'),
  }
}

// Another try for a server that has not joined yet, with the same or other details.
export function TryAgain({
  server: s,
  close,
  done,
}: {
  server: FleetServer
  close: () => void
  done: (message?: string) => void
}) {
  const { token } = useWorkspace()
  const [way, setWay] = useState(s.setup?.host ? 'portal' : 'command')
  const [command, setCommand] = useState('')
  if (command) return <CommandDialog name={s.name} command={command} close={close} />
  return (
    <ActionDialog
      title={'Set up ' + s.name}
      action={way === 'portal' ? 'Try again' : 'Make a new command'}
      size="wide"
      close={close}
      submit={async (form) => {
        const made = await request<ServerSetupStarted>('platform/fleet/setups/' + s.id, token, {
          connection: way === 'portal' ? connectionOf(form) : null,
        })
        if (made.command) setCommand(made.command)
        done(made.command ? undefined : 'Setting up the server')
      }}
    >
      <label className="full">
        Who installs it
        <Select label="Who installs it" value={way} onChange={setWay} options={ways} />
        <small>What was already installed stays, so this takes less time.</small>
      </label>
      {way === 'portal' && <Connection host={s.setup?.host} />}
    </ActionDialog>
  )
}
