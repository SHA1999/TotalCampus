import { useState, type FormEvent } from 'react'
import { schoolCode, type SchoolEntry } from '@campus/contracts'
import { Problem } from '../screens/ui'
import { findSchool, testBuild } from './server'
import { Welcome } from './Welcome'

export function SchoolCode({
  home,
  setHome,
  choose,
}: {
  home: string
  setHome: (address: string) => void
  choose: (school: SchoolEntry) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const code = schoolCode.safeParse(new FormData(event.currentTarget).get('code'))
    if (!code.success) return setProblem(code.error.issues[0].message)
    setBusy(true)
    setProblem('')
    try {
      await choose(await findSchool(code.data, home))
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Welcome title="Find your school" sub="Enter the code from your school">
      <section className="m-card">
        <form className="m-form" onSubmit={submit} noValidate>
          <label>
            School code
            <input
              name="code"
              className="m-code"
              required
              maxLength={10}
              placeholder="MAPLE"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
            />
          </label>
          <Problem>{problem}</Problem>
          <button className="m-button" disabled={busy}>
            {busy ? 'Looking…' : 'Continue'}
          </button>
        </form>
      </section>
      <p className="m-note m-aside">
        The school office gives you the code. You enter it once on each phone.
      </p>
      {testBuild && <TestServer home={home} setHome={setHome} />}
    </Welcome>
  )
}

// Only in test builds, so one test file works with any server.
function TestServer({ home, setHome }: { home: string; setHome: (address: string) => void }) {
  const [problem, setProblem] = useState('')
  return (
    <details className="m-card m-server">
      <summary>Test build: change the server</summary>
      <form
        className="m-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          const typed = String(new FormData(event.currentTarget).get('server')).trim()
          const text = /^https?:/.test(typed) ? typed : 'https://' + typed
          const address = URL.canParse(text) ? new URL(text) : undefined
          // Phones refuse other plain http addresses.
          const local = address?.protocol === 'http:' && address.hostname === '127.0.0.1'
          if (!address || (address.protocol !== 'https:' && !local))
            return setProblem('Enter an https address, or http://127.0.0.1:3000 over USB.')
          setProblem('')
          setHome(address.origin)
        }}
      >
        <label>
          Server address
          <input name="server" inputMode="url" defaultValue={home} autoComplete="off" />
        </label>
        <Problem>{problem}</Problem>
        <button className="m-button soft">Use this server</button>
        <p className="m-note" role="status">
          Now using {home}
        </p>
      </form>
    </details>
  )
}
