'use client'
import { Person } from '@campus/workspace/features/photos/Photos'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Printer, Search, X } from 'lucide-react'
import {
  toQuery,
  type Certificate,
  type CertificateDesk,
  type CertificateStudent,
} from '@campus/contracts'
import { Button, DatePicker, Pagination, Select, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useSettled } from '@campus/workspace/lib/useQuery'
import { money, pretty, schoolYear } from '@campus/workspace/lib/format'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { IdCard, classOf } from './IdCard'
import { familyLine } from './familyLine'
import './certificates.css'

const PrintSheet = dynamic(() => import('./PrintSheet').then((m) => m.PrintSheet), {
  loading: () => <LoadingOverlay />,
})

type Dialog =
  | { kind: 'Bonafide' | 'Transfer' | 'leave'; student: CertificateStudent }
  | { kind: 'cancel'; certificate: Certificate }
type Printing = { certificates: Certificate[] } | { cards: CertificateStudent[] }

export function CertificatesPage() {
  const [view, setView] = useState('Students')
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const [page, setPage] = useState(0)
  const { token } = useWorkspace()
  const search = useSettled(q)
  const cardView = view === 'ID cards'
  const query = (at: number, size: number) =>
    'erp/certificates' +
    toQuery({ view, q: cardView ? '' : search, group: cardView ? group : '', page: at, size })
  // The preview shows six cards. Printing loads the rest of the class.
  const size = cardView ? 6 : 25
  const { data, error, reload, loading } = useReport<CertificateDesk>(query(page, size))
  const [dialog, setDialog] = useState<Dialog>()
  const [printing, setPrinting] = useState<Printing>()
  const [failure, setFailure] = useState('')
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="certificates" />
    )
  const { students, certificates } = data
  const groups = data.groups.map((g) => ({
    value: `${g.grade}:${g.sectionId ?? ''}`,
    label: classOf(g),
  }))
  const chosenGroup = group || groups[0]?.value || ''
  const show = (next: string) => {
    setView(next)
    setPage(0)
  }
  async function printCards() {
    setFailure('')
    try {
      const cards: CertificateStudent[] = []
      for (let at = 0; at * 200 < data!.total; at++)
        cards.push(...(await request<CertificateDesk>(query(at, 200), token)).students)
      setPrinting({ cards })
    } catch (err) {
      setFailure((err as Error).message)
    }
  }
  const done = (message: string) => {
    setDialog(undefined)
    setNotice(message)
    void reload()
  }
  return (
    <div className="finance-page certificates">
      <header className="heading">
        <div>
          <h1>Certificates</h1>
          <p>
            Bonafide and transfer certificates, students who left and printable ID cards for{' '}
            {data.school}.
          </p>
        </div>
      </header>
      {(failure || error) && <div role="alert">{failure || error}</div>}
      <section className="panel" aria-label={view} aria-busy={loading || q.trim() !== search}>
        <div className="toolbar">
          <Tabs values={['Students', 'Issued', 'ID cards']} value={view} select={show} />
          {!cardView ? (
            <label className="search">
              <Search size={17} />
              <input
                aria-label="Search"
                placeholder={
                  view === 'Issued'
                    ? 'Search certificate or student…'
                    : 'Search student or admission number…'
                }
                maxLength={80}
                value={q}
                onChange={(event) => {
                  setQ(event.target.value)
                  setPage(0)
                }}
              />
              {q && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setQ('')
                    setPage(0)
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </label>
          ) : (
            <div className="finance-actions">
              <Select label="Class" value={chosenGroup} options={groups} onChange={setGroup} />
              <Button
                variant="secondary"
                disabled={!data.total || loading}
                onClick={() => void printCards()}
              >
                <Printer size={16} /> Print {data.total} ID {data.total === 1 ? 'card' : 'cards'}
              </Button>
            </div>
          )}
        </div>
        {view === 'Students' &&
          (students.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class</th>
                    <th>Status</th>
                    <th className="amount">Fees due</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td className="wrap">
                        <Person name={s.name} who={'student:' + s.id}>
                          <strong>{s.name}</strong>
                          <small>{s.admissionNo}</small>
                        </Person>
                      </td>
                      <td data-label="Class">{classOf(s)}</td>
                      <td data-label="Status">
                        {s.leftOn ? (
                          <span className="badge s3">
                            <i />
                            Left {pretty(s.leftOn, true)}
                          </span>
                        ) : (
                          <span className="badge s4">
                            <i />
                            Studying
                          </span>
                        )}
                      </td>
                      <td className="amount" data-label="Fees due">
                        {s.dues ? money(s.dues) : '—'}
                      </td>
                      <td className="row-actions">
                        {s.leftOn ? (
                          <button
                            className="text-action"
                            aria-label={'Transfer certificate for ' + s.name}
                            onClick={() => setDialog({ kind: 'Transfer', student: s })}
                          >
                            Transfer certificate
                          </button>
                        ) : (
                          <>
                            <button
                              className="text-action"
                              aria-label={'Bonafide certificate for ' + s.name}
                              onClick={() => setDialog({ kind: 'Bonafide', student: s })}
                            >
                              Bonafide
                            </button>
                            <button
                              className="text-action"
                              aria-label={'Record that ' + s.name + ' left'}
                              onClick={() => setDialog({ kind: 'leave', student: s })}
                            >
                              Record leaving
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">
              {loading
                ? 'Loading…'
                : search
                  ? 'No students match this search.'
                  : 'No students yet.'}
            </p>
          ))}
        {view === 'Issued' &&
          (certificates.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Certificate</th>
                    <th>Student</th>
                    <th>Issued</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((c) => (
                    <tr key={c.id} className={c.cancelled ? 'cancelled' : undefined}>
                      <td className="wrap">
                        <strong>{c.serial}</strong>
                        <small>
                          {c.kind === 'Transfer' ? 'Transfer certificate' : 'Bonafide certificate'}
                          {c.purpose && ` · ${c.purpose}`}
                          {c.cancelled && ` · Cancelled: ${c.cancelReason}`}
                        </small>
                      </td>
                      <td data-label="Student">
                        <span>
                          {c.details.student}
                          <small>{c.details.admissionNo}</small>
                        </span>
                      </td>
                      <td data-label="Issued">{pretty(c.issued, true)}</td>
                      <td className="row-actions">
                        {!c.cancelled && (
                          <>
                            <button
                              className="text-action"
                              aria-label={'Print ' + c.serial}
                              onClick={() => setPrinting({ certificates: [c] })}
                            >
                              Print
                            </button>
                            <button
                              className="text-action"
                              aria-label={'Cancel ' + c.serial}
                              onClick={() => setDialog({ kind: 'cancel', certificate: c })}
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">
              {loading
                ? 'Loading…'
                : search
                  ? 'No certificates match this search.'
                  : 'No certificates issued yet.'}
            </p>
          ))}
        {!cardView && data.total > 25 && (
          <Pagination
            start={page * 25}
            count={25}
            page={page}
            last={Math.ceil(data.total / 25) - 1}
            total={data.total}
            setPage={setPage}
          />
        )}
        {cardView &&
          (students.length ? (
            <div className="id-preview" aria-label="ID card preview">
              {students.map((s) => (
                <IdCard key={s.id} student={s} school={data.school} year={schoolYear(data.today)} />
              ))}
              {data.total > 6 && <p className="finance-empty">And {data.total - 6} more.</p>}
            </div>
          ) : (
            <p className="finance-empty">
              {loading ? 'Loading…' : 'Place students in a class section to print their ID cards.'}
            </p>
          ))}
      </section>
      {dialog?.kind === 'leave' && (
        <LeaveDialog
          student={dialog.student}
          today={data.today}
          close={() => setDialog(undefined)}
          done={() => done(`${dialog.student.name} marked as left`)}
        />
      )}
      {(dialog?.kind === 'Bonafide' || dialog?.kind === 'Transfer') && (
        <IssueDialog
          kind={dialog.kind}
          student={dialog.student}
          close={() => setDialog(undefined)}
          done={() =>
            done(`${dialog.kind === 'Transfer' ? 'Transfer' : 'Bonafide'} certificate issued`)
          }
        />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelDialog
          certificate={dialog.certificate}
          close={() => setDialog(undefined)}
          done={() => done('Certificate cancelled')}
        />
      )}
      {printing && (
        <PrintSheet
          {...printing}
          school={data.school}
          year={schoolYear(data.today)}
          done={() => setPrinting(undefined)}
        />
      )}
      {toast}
    </div>
  )
}

function LeaveDialog({
  student,
  today,
  close,
  done,
}: {
  student: CertificateStudent
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={`Record that ${student.name} left`}
      action="Record leaving"
      destructive
      close={close}
      submit={async (form) => {
        await request('erp/withdrawals', token, {
          studentId: student.id,
          leftOn: String(form.get('leftOn') ?? ''),
          reason: String(form.get('reason') ?? ''),
          conduct: String(form.get('conduct') ?? ''),
        })
        done()
      }}
    >
      <p className="full finance-copy">
        The student leaves this year’s class list and gives up any bus seat or hostel bed on the
        last day. Attendance, marks and fee history stay.
      </p>
      <DatePicker label="Last day" name="leftOn" required today={today} defaultValue={today} />
      <label>
        Conduct
        <input name="conduct" required minLength={2} maxLength={60} defaultValue="Good" />
      </label>
      <label className="full">
        Reason for leaving
        <input
          name="reason"
          required
          minLength={2}
          maxLength={200}
          placeholder="Family moved to another city"
        />
      </label>
      {student.dues > 0 && (
        <p className="full certificates-warning" role="note">
          {money(student.dues)} in fees is still due. A transfer certificate needs these cleared.
        </p>
      )}
    </ActionDialog>
  )
}

function IssueDialog({
  kind,
  student,
  close,
  done,
}: {
  kind: 'Bonafide' | 'Transfer'
  student: CertificateStudent
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const { names } = student
  const line = familyLine(names, student.gender ?? '')
  const missing = (['father', 'mother'] as const).filter((side) => names[side] === null)
  return (
    <ActionDialog
      title={kind === 'Transfer' ? 'Issue transfer certificate' : 'Issue bonafide certificate'}
      action="Issue certificate"
      close={close}
      disabled={kind === 'Transfer' && student.dues > 0}
      submit={async (form, id) => {
        await request('erp/certificates', token, {
          id,
          studentId: student.id,
          kind,
          purpose: String(form.get('purpose') ?? ''),
        })
        done()
      }}
    >
      <p className="full finance-copy">
        {student.name}, {student.admissionNo}, {classOf(student)}. The certificate keeps these
        details as they are today and gets the next number.
      </p>
      {line && <p className="full finance-copy">It will say “{line}”.</p>}
      {missing.length > 0 && (
        <p className="full certificates-warning" role="note">
          The {missing.map((side) => side + '’s').join(' and ')}{' '}
          {missing.length > 1 ? 'names are' : 'name is'} not on record. To print{' '}
          {missing.length > 1 ? 'them' : 'it'}, open this student under Students, choose Edit
          student details, and issue the certificate after that.
        </p>
      )}
      <label className="full">
        {kind === 'Transfer' ? 'School the student is joining (optional)' : 'Purpose (optional)'}
        <input
          name="purpose"
          maxLength={120}
          placeholder={
            kind === 'Transfer' ? 'Name of the new school' : 'Bank account, passport, scholarship'
          }
        />
      </label>
      {kind === 'Transfer' && student.dues > 0 && (
        <p className="full certificates-warning" role="alert">
          Clear the outstanding fees of {money(student.dues)} first.
        </p>
      )}
    </ActionDialog>
  )
}

function CancelDialog({
  certificate,
  close,
  done,
}: {
  certificate: Certificate
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={`Cancel ${certificate.serial}`}
      action="Cancel certificate"
      destructive
      close={close}
      submit={async (form) => {
        await request(`erp/certificates/${certificate.id}/cancel`, token, {
          reason: String(form.get('reason') ?? ''),
          version: certificate.version,
        })
        done()
      }}
    >
      <p className="full finance-copy">
        The number stays used and the certificate is marked cancelled in the register.
      </p>
      <label className="full">
        Reason
        <input name="reason" required minLength={2} maxLength={200} />
      </label>
    </ActionDialog>
  )
}
