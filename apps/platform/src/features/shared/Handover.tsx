import { useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { Button, Dialog } from '@campus/ui'

// How a first administrator signs in, for somebody to pass on.
export function Handover({
  title,
  address,
  login,
  password,
  children,
  action,
  close,
}: {
  title: string
  address: string
  login: string
  password: string
  children: ReactNode
  action: string
  close: () => void
}) {
  const [copied, setCopied] = useState(false)
  const text = `${title}\nAddress: ${address}\nUsername: ${login}\nPassword: ${password}`
  return (
    <Dialog title={title} close={close}>
      <div className="owner-handover">
        <p>Give these details to the first administrator in person or by phone. {children}</p>
        <dl>
          <dt>Address</dt>
          <dd>{address}</dd>
          <dt>Username</dt>
          <dd>{login}</dd>
          <dt>Password</dt>
          <dd>
            <code>{password}</code>
          </dd>
        </dl>
      </div>
      <footer>
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy details'}
        </Button>
        <Button onClick={close}>{action}</Button>
      </footer>
    </Dialog>
  )
}
