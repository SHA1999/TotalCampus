import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { FleetServer, ServerCode as Made } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

// The only time the code in the command can be seen.
export function CommandDialog({
  name,
  command,
  close,
}: {
  name: string
  command: string
  close: () => void
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Dialog title={`Install ${name}`} close={close} size="wide">
      <div className="owner-handover">
        <p>
          Run this on the server. It installs everything that is missing and works once, for an
          hour. <strong>It is not shown again.</strong>
        </p>
        <pre className="fleet-command">
          <code>{command}</code>
        </pre>
        <p>The server appears here by itself when it is ready to work.</p>
      </div>
      <footer>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true))}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy command'}
        </Button>
        <Button onClick={close}>Done</Button>
      </footer>
    </Dialog>
  )
}
export function NewCode({
  server: s,
  close,
  made: tell,
}: {
  server: FleetServer
  close: () => void
  made: () => void
}) {
  const { token } = useWorkspace()
  const [made, setMade] = useState<Made>()
  if (made)
    return (
      <CommandDialog
        name={s.name}
        command={`curl -fsSL ${window.location.origin}/api/fleet/install.sh | sudo sh -s -- --site ${s.address || 'https://school.example.com'} --code ${made.code}`}
        close={close}
      />
    )
  return (
    <ActionDialog
      title={`New code for ${s.name}?`}
      action="Make a new code"
      destructive
      close={close}
      submit={async () => {
        setMade(await request<Made>(`platform/fleet/servers/${s.id}/code`, token, {}))
        tell()
      }}
    >
      <p className="full finance-copy">
        For a server that was rebuilt, or whose key may be in the wrong hands. The agent that is
        there now is shut out at once. The school stays open.
      </p>
    </ActionDialog>
  )
}
export function RemoveServer({
  server: s,
  close,
  done,
}: {
  server: FleetServer
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={`Remove ${s.name}?`}
      action="Remove server"
      destructive
      close={close}
      submit={async () => {
        await request(`platform/fleet/servers/${s.id}/remove`, token, {})
        done('Server removed')
      }}
    >
      <p className="full finance-copy">
        It leaves this page and its agent is shut out. The machine and everything on it stay as they
        are. Its history stays here.
      </p>
    </ActionDialog>
  )
}
