import { useEffect, useState } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import { slipBatch, toQuery, type SlipList, type SlipStudent, type Slips } from '@campus/contracts'
import { Button, Checkbox, Dialog, Select, Tabs, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingPanel } from '../../layouts/Loading'
import { useQuery } from '../../lib/useQuery'
import { sectionLabel } from './AcademicSections'
import { SlipSheet } from './SlipSheet'
import './slips.css'

const views = ['No email address', 'Everyone'] as const
const slips = (count: number) => (count === 1 ? '1 slip' : count + ' slips')
const tones = {
  'Not printed': 's2',
  'Slip printed': 's1',
  'Details opened': 's4',
  'Signed in': 's4',
}
const fresh = (s: SlipStudent) => s.state === 'Not printed'

// Prints the sign-in details of a section, for families the school does not reach by email.
export function SlipsDialog({
  first,
  back,
  close,
}: {
  first?: string
  back: () => void
  close: () => void
}) {
  const { data, token } = useWorkspace()
  // Students who moved up still count in last year's section, as archived.
  const sections = data.sections
    .filter((s) => s.enrolled > s.archived)
    .sort((a, b) => a.year - b.year || a.grade - b.grade || a.name.localeCompare(b.name))
  const [section, setSection] = useState(
    sections.some((s) => s.id === first) ? first! : sections[0]?.id,
  )
  const [view, setView] = useState<string>(views[0])
  const [ticked, setTicked] = useState(new Set<string>())
  const [made, setMade] = useState<Slips>()
  const [printing, setPrinting] = useState(false)
  const [progress, setProgress] = useState('')
  const [failed, setFailed] = useState('')
  const {
    data: list,
    error,
    reload,
    loading,
  } = useQuery<SlipList>(section && 'erp/sign-in-slips' + toQuery({ section }))
  const shown = (list?.students ?? []).filter((s) => view === views[1] || !s.email)
  const chosen = shown.filter((s) => ticked.has(s.id))
  const again = chosen.filter((s) => !fresh(s)).length
  const unverified = chosen.filter((s) => !s.guardian).length
  // Everyone who has no details yet is ticked to begin with.
  useEffect(() => setTicked(new Set(list?.students.filter(fresh).map((s) => s.id))), [list])
  useEffect(() => setMade(undefined), [section])
  const tick = (students: SlipStudent[], on: boolean) =>
    setTicked((old) => {
      const next = new Set(old)
      for (const s of students)
        if (on) next.add(s.id)
        else next.delete(s.id)
      return next
    })

  async function print() {
    setFailed('')
    const ids = chosen.map((s) => s.id)
    let all: Slips | undefined
    try {
      for (let at = 0; at < ids.length; at += slipBatch) {
        setProgress(`Making ${Math.min(at + slipBatch, ids.length)} of ${ids.length}…`)
        const body = { students: ids.slice(at, at + slipBatch), run: list!.run }
        const part = await request<Slips>('erp/sign-in-slips', token, body)
        all = { ...part, slips: [...(all?.slips ?? []), ...part.slips] }
      }
    } catch (err) {
      setFailed(
        (err as Error).message +
          (all ? ` ${slips(all.slips.length)} can be printed. Then print the rest.` : ''),
      )
    }
    setProgress('')
    if (!all) return
    setMade(all)
    setPrinting(true)
    void reload()
  }
  const all = shown.length > 0 && chosen.length === shown.length
  const working = !!progress
  return (
    <Dialog title="Print sign-in slips" size="wide" close={working ? () => undefined : close}>
      <div className="slip-list">
        <button
          type="button"
          className="text-action section-back"
          disabled={working}
          onClick={back}
        >
          <ArrowLeft size={14} /> All sign-ins
        </button>
        <p className="record-section-copy">
          Each slip shows the family’s usernames and new passwords. Fold and seal it, then hand it
          over. The passwords are on paper only, so nobody can look them up later.
        </p>
        {!sections.length ? (
          <p className="record-section-copy">No section has students yet.</p>
        ) : (
          <>
            <Select
              label="Section"
              value={section}
              onChange={setSection}
              disabled={working}
              options={sections.map((s) => ({ value: s.id, label: sectionLabel(s) }))}
            />
            <Tabs values={views} value={view} select={setView} />
            {!list || (loading && !made) ? (
              !error && <LoadingPanel label="students" />
            ) : !shown.length ? (
              <p className="record-section-copy">
                {list.students.length
                  ? 'The school has an email address for every family in this section. Choose Everyone to print slips for them too.'
                  : 'No student in this section can get a slip.'}
              </p>
            ) : (
              <section aria-label="Students">
                <label className="check section-row section-all">
                  <Checkbox
                    checked={all ? true : chosen.length ? 'indeterminate' : false}
                    disabled={working}
                    onCheckedChange={(on) => tick(shown, on === true)}
                  />
                  Select everyone
                </label>
                <ul className="section-list">
                  {shown.map((s) => (
                    <li key={s.id} className="section-row">
                      <label className="check">
                        <Checkbox
                          aria-label={'Select ' + s.name}
                          checked={ticked.has(s.id)}
                          disabled={working}
                          onCheckedChange={(on) => tick([s], on === true)}
                        />
                        <span>
                          <strong>{s.name}</strong>
                          <small>
                            Roll no. {s.roll}
                            {!s.guardian && ' · No verified guardian, so no parent sign-in'}
                          </small>
                        </span>
                      </label>
                      <span className={'badge ' + tones[s.state]}>
                        <i />
                        {s.state}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {again > 0 && (
              <p className="record-section-copy">
                {again === 1 ? '1 student' : again + ' students'} already had details. A new slip
                ends the old password.
              </p>
            )}
            {unverified > 0 && (
              <p className="record-section-copy">
                Verify a guardian on the student record first to add a parent sign-in to the slip.
              </p>
            )}
            {made && !working && (
              <p className="record-success" role="status">
                {slips(made.slips.length)} made. If the printer failed, choose Print again before
                you close this window.
              </p>
            )}
          </>
        )}
      </div>
      {(failed || error) && <div role="alert">{failed || error}</div>}
      <footer>
        {made && (
          <Button
            variant="secondary"
            disabled={working || printing}
            onClick={() => setPrinting(true)}
          >
            Print again
          </Button>
        )}
        <Button disabled={working || printing || !chosen.length} onClick={() => void print()}>
          {working ? (
            <Working>{progress}</Working>
          ) : (
            <>
              <Printer size={15} /> Print {slips(chosen.length)}
            </>
          )}
        </Button>
      </footer>
      {made && printing && <SlipSheet slips={made} done={() => setPrinting(false)} />}
    </Dialog>
  )
}
