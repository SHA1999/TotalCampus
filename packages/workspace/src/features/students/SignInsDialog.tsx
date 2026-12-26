import { useState } from 'react'
import { Printer, Search, Send } from 'lucide-react'
import { signInFilters, toQuery, type SignInPage, type SignInStatus } from '@campus/contracts'
import { Button, Dialog, Pagination, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingPanel } from '../../layouts/Loading'
import { useFollow } from '../../lib/useFollow'
import { useQuery, useSettled } from '../../lib/useQuery'
import { SignInBadge, told } from './SignInDetails'

const size = 10

// Every student and parent sign-in, and whether its details reached the family.
export function SignInsDialog({ slips, close }: { slips: () => void; close: () => void }) {
  const { token } = useWorkspace()
  const [show, setShow] = useState<string>(signInFilters[0])
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [sending, setSending] = useState('')
  const [failed, setFailed] = useState('')
  const [notice, setNotice] = useState('')
  const search = useSettled(q)
  const {
    data: found,
    error,
    reload,
  } = useQuery<SignInPage>('erp/sign-ins' + toQuery({ q: search, show, page }))
  useFollow(!!found?.rows.some((s) => s.state === 'Sending'), reload)
  async function send(s: SignInStatus) {
    setSending(s.login)
    setFailed('')
    setNotice('')
    try {
      await request('erp/sign-ins', token, { login: s.login })
      setNotice('New sign-in details are on their way to ' + s.name + '.')
      await reload()
    } catch (err) {
      setFailed((err as Error).message)
    } finally {
      setSending('')
    }
  }
  return (
    <Dialog title="Student and parent sign-ins" size="wide" close={close}>
      <div className="sign-ins">
        <Tabs
          values={signInFilters}
          value={show}
          select={(value) => {
            setShow(value)
            setPage(0)
          }}
        />
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search sign-ins"
            placeholder="Search by name or username…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(0)
            }}
          />
        </label>
        {notice && (
          <p className="record-success" role="status">
            {notice}
          </p>
        )}
        {!found ? (
          !error && <LoadingPanel label="sign-ins" />
        ) : found.total ? (
          <>
            <ul>
              {found.rows.map((s) => (
                <li key={s.login}>
                  <div>
                    <strong>{s.name}</strong>
                    <small>
                      {s.role === 'Parent' && s.students.length
                        ? 'Parent of ' + s.students.join(', ')
                        : s.role}{' '}
                      · {s.login}
                    </small>
                  </div>
                  <div>
                    <SignInBadge state={s.state} />
                    <small>{told(s)}</small>
                  </div>
                  <Button
                    variant="secondary"
                    disabled={!!sending}
                    aria-label={'Send new sign-in details to ' + s.name}
                    onClick={() => void send(s)}
                  >
                    <Send size={14} /> {sending === s.login ? 'Sending…' : 'Send new details'}
                  </Button>
                </li>
              ))}
            </ul>
            <Pagination
              start={page * size}
              count={found.rows.length}
              total={found.total}
              page={page}
              last={Math.max(0, Math.ceil(found.total / size) - 1)}
              setPage={setPage}
            />
          </>
        ) : (
          <p className="record-section-copy">
            {q || show !== 'All'
              ? 'No sign-in matches.'
              : 'No student or parent has a sign-in yet. Admissions make them, or invite a parent from the student record.'}
          </p>
        )}
      </div>
      {(failed || error) && <div role="alert">{failed || error}</div>}
      <footer>
        <Button variant="secondary" onClick={slips}>
          <Printer size={15} /> Print slips for a class
        </Button>
        <Button variant="secondary" onClick={close}>
          Done
        </Button>
      </footer>
    </Dialog>
  )
}
