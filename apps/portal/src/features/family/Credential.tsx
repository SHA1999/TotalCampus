import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@campus/ui'

// A username and password, large enough to write down.
export function Credential({ login, password }: { login: string; password: string }) {
  const [said, setSaid] = useState('')
  return (
    <div className="family-credential">
      <dl>
        <div>
          <dt>Username</dt>
          <dd>{login}</dd>
        </div>
        <div>
          <dt>Password</dt>
          <dd>{password}</dd>
        </div>
      </dl>
      <Button
        type="button"
        variant="secondary"
        onClick={() =>
          navigator.clipboard.writeText(`Username: ${login}\nPassword: ${password}`).then(
            () => setSaid('Copied'),
            () => setSaid('The browser blocked copying. Write it down instead.'),
          )
        }
      >
        <Copy size={15} /> Copy
      </Button>
      <small role="status">{said}</small>
    </div>
  )
}
