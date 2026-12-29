import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, LoaderCircle, Plus, UserRound, UsersRound } from 'lucide-react'
import {
  type GuardianRecord,
  type StudentRecord,
  type StudentRecordCommand,
} from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { EditablePhoto } from '../photos/Photos'
import { pretty } from '../../lib/format'
import { Children } from '../families/KnownFamily'
import { useFollow } from '../../lib/useFollow'
import { StudentFees } from '../fees/StudentFees'
import { useWorkspace } from '../../layouts/workspace'
import { SignInDetails } from './SignInDetails'
import {
  EditRelationship,
  EditStudentDetails,
  LinkPortal,
  LinkGuardian,
  ManageGuardian,
  type RecordChange,
} from './StudentRecordForms'

type View =
  | { kind: 'overview' | 'student' | 'create' | 'link' | 'portal' }
  | { kind: 'guardian' | 'relationship' | 'guardianPortal'; id: string }

const parentText = (name: string | null) => (name === '' ? 'Not available' : name)

function GuardianCard({
  guardian,
  student,
  busy,
  edit,
  editRelationship,
  changeStatus,
  linkPortal,
  unlinkPortal,
  invite,
}: {
  guardian: GuardianRecord
  student: string
  busy: boolean
  edit: () => void
  editRelationship: () => void
  changeStatus: (status: GuardianRecord['status']) => void
  linkPortal: () => void
  unlinkPortal: () => void
  invite: () => void
}) {
  const status = guardian.status
  return (
    <article className="record-guardian" aria-label={'Guardian ' + guardian.name}>
      <div className="record-guardian-heading">
        <EditablePhoto name={guardian.name} who={'guardian:' + guardian.id} edit />
        <div>
          <strong>{guardian.name}</strong>
          <small>{guardian.relationship}</small>
        </div>
        <span
          className={'badge ' + (status === 'Verified' ? 's4' : status === 'Revoked' ? 's3' : 's2')}
        >
          <i />
          {status}
        </span>
      </div>
      <dl className="record-fields">
        <div>
          <dt>Mobile</dt>
          <dd>{guardian.phone || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{guardian.email || 'Not recorded'}</dd>
        </div>
        <div>
          <dt>Portal sign-in</dt>
          <dd>{guardian.login ?? 'Not linked'}</dd>
        </div>
      </dl>
      <small className="record-link-count">
        Linked to {guardian.studentCount} {guardian.studentCount === 1 ? 'student' : 'students'}
      </small>
      {guardian.signIn && (
        <SignInDetails student={student} signIn={guardian.signIn} busy={busy} send={invite} />
      )}
      <div className="record-card-actions">
        <Button variant="secondary" disabled={busy} onClick={edit}>
          Edit guardian
        </Button>
        {status !== 'Revoked' && (
          <Button variant="secondary" disabled={busy} onClick={editRelationship}>
            Edit relationship
          </Button>
        )}
        {status === 'Pending' && (
          <Button disabled={busy} onClick={() => changeStatus('Verified')}>
            Verify guardian
          </Button>
        )}
        {status === 'Verified' && (
          <Button variant="secondary" disabled={busy} onClick={() => changeStatus('Revoked')}>
            Revoke verification
          </Button>
        )}
        {status === 'Pending' && (
          <Button variant="secondary" disabled={busy} onClick={() => changeStatus('Revoked')}>
            Revoke guardian
          </Button>
        )}
        {status === 'Revoked' && (
          <Button disabled={busy} onClick={() => changeStatus('Pending')}>
            Restore guardian
          </Button>
        )}
        {guardian.login ? (
          <Button variant="secondary" disabled={busy} onClick={unlinkPortal}>
            Unlink sign-in
          </Button>
        ) : (
          status === 'Verified' && (
            <>
              <Button disabled={busy} onClick={invite}>
                Invite parent
              </Button>
              <Button variant="secondary" disabled={busy} onClick={linkPortal}>
                Link sign-in
              </Button>
            </>
          )
        )}
      </div>
    </article>
  )
}

export function StudentRecordDialog({
  studentId,
  token,
  close,
  refreshRoster,
}: {
  studentId: string
  token: string
  close: () => void
  refreshRoster: () => Promise<void>
}) {
  const { fees } = useWorkspace().data.permissions
  const [record, setRecord] = useState<StudentRecord>()
  const [view, setView] = useState<View>({ kind: 'overview' })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [rosterOutdated, setRosterOutdated] = useState(false)
  const attempts = useRef(new Map<string, string>())
  const feedback = useRef<HTMLDivElement>(null)
  const success = useRef<HTMLDivElement>(null)
  const url = 'erp/students/' + studentId

  useEffect(() => {
    let current = true
    setLoading(true)
    request<StudentRecord>(url, token)
      .then((result) => {
        if (!current) return
        setRecord(result)
        setView({ kind: 'overview' })
        setError('')
        setNotice('')
      })
      .catch((err: Error) => {
        if (current) setError(err.message)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
    }
  }, [url, token, reloadKey])

  const sending =
    !saving &&
    view.kind === 'overview' &&
    [record, ...(record?.guardians ?? [])].some((x) => x?.signIn?.state === 'Sending')
  useFollow(sending, async () => {
    const now = await request<StudentRecord>(url, token)
    setRecord((shown) => (shown && shown.version <= now.version ? now : shown))
  })

  useEffect(() => {
    if (error) feedback.current?.focus()
  }, [error])

  useEffect(() => {
    if (notice) success.current?.focus()
  }, [notice])

  function open(next: View) {
    setView(next)
    setError('')
    setNotice('')
  }

  async function save(change: RecordChange, message: string) {
    if (saving) return
    const signature = JSON.stringify(change)
    const requestId = attempts.current.get(signature) ?? crypto.randomUUID()
    attempts.current.set(signature, requestId)
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const result = await request<StudentRecord>(url, token, {
        requestId,
        ...change,
      } satisfies StudentRecordCommand)
      attempts.current.delete(signature)
      setRecord(result)
      setView({ kind: 'overview' })
      setNotice(message)
      if (change.action === 'student') {
        try {
          await refreshRoster()
          setRosterOutdated(false)
        } catch {
          setRosterOutdated(true)
        }
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function changeStatus(guardian: GuardianRecord, status: GuardianRecord['status']) {
    const message =
      status === 'Verified'
        ? 'Guardian verified'
        : status === 'Revoked'
          ? 'Verification revoked'
          : 'Guardian restored to Pending'
    void save(
      {
        action: 'relationship',
        guardianId: guardian.id,
        relationship: guardian.relationship,
        linkVersion: guardian.linkVersion,
        status,
      },
      message,
    )
  }

  function unlinkPortal(guardianId: string | null, current: string | null) {
    void save({ action: 'portal', guardianId, login: null, current }, 'Sign-in unlinked')
  }

  const actions = {
    busy: saving,
    cancel: () => open({ kind: 'overview' }),
    save,
    reportError: setError,
  }
  const guardian = 'id' in view ? record?.guardians.find((g) => g.id === view.id) : undefined

  return (
    <Dialog
      title="Student record"
      size={view.kind === 'overview' ? 'wide' : undefined}
      close={() => {
        if (!saving) close()
      }}
    >
      {error && (
        <div ref={feedback} role="alert" tabIndex={-1}>
          {error}{' '}
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => setReloadKey((key) => key + 1)}
          >
            Reload record
          </button>
        </div>
      )}
      {rosterOutdated && (
        <div role="alert">
          The student record was saved, but the roster could not be refreshed.{' '}
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              setSaving(true)
              try {
                await refreshRoster()
                setRosterOutdated(false)
              } catch {
                setRosterOutdated(true)
              } finally {
                setSaving(false)
              }
            }}
          >
            Refresh roster
          </button>
        </div>
      )}
      {notice && (
        <div className="record-success" role="status" ref={success} tabIndex={-1}>
          <Check size={16} />
          {notice}
        </div>
      )}
      {loading ? (
        <div className="record-loading" role="status">
          <LoaderCircle size={18} className="spin" /> Loading student record…
        </div>
      ) : (
        record && (
          <>
            {view.kind === 'overview' ? (
              <>
                <div className="record-overview">
                  <section className="record-profile" aria-label="Student details">
                    <div className="record-profile-heading">
                      <EditablePhoto name={record.name} who={'student:' + record.id} edit />
                      <div>
                        <small>Permanent student</small>
                        <strong>{record.name}</strong>
                      </div>
                    </div>
                    <dl className="record-fields">
                      <div>
                        <dt>Admission number</dt>
                        <dd>{record.admissionNo}</dd>
                      </div>
                      <div>
                        <dt>Date of birth</dt>
                        <dd>
                          {record.birthDate ? pretty(record.birthDate, true) : 'Not recorded'}
                        </dd>
                      </div>
                      {(
                        [
                          ['Mother’s name', parentText(record.parents.mother)],
                          ['Father’s name', parentText(record.parents.father)],
                          ['Gender', record.details.gender],
                          ['Blood group', record.details.bloodGroup],
                          ['Category', record.details.category],
                          ['Address', record.details.address],
                          ['Medical notes', record.details.medicalNotes],
                        ] as const
                      ).map(([label, text]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{text || 'Not recorded'}</dd>
                        </div>
                      ))}
                      <div>
                        <dt>Portal sign-in</dt>
                        <dd>{record.login ?? 'Not linked'}</dd>
                      </div>
                    </dl>
                    {record.signIn && (
                      <SignInDetails
                        signIn={record.signIn}
                        student={record.id}
                        busy={saving}
                        send={() =>
                          void save(
                            { action: 'invite', guardianId: null },
                            'Sign-in details for ' + record.name + ' are on their way to a parent.',
                          )
                        }
                      />
                    )}
                    <div>
                      <small className="record-link-count">Brothers and sisters</small>
                      {record.siblings.length ? (
                        <Children list={record.siblings} />
                      ) : (
                        <p className="record-section-copy">
                          None. Children who share a guardian are shown here.
                        </p>
                      )}
                    </div>
                    {fees && <StudentFees studentId={record.id} />}
                    {record.admissionCase && (
                      <a
                        className="text-action"
                        href={'/admissions/onboarding?case=' + record.admissionCase}
                      >
                        Admission form and documents →
                      </a>
                    )}
                    <Button
                      variant="secondary"
                      disabled={saving}
                      onClick={() => open({ kind: 'student' })}
                    >
                      <UserRound size={15} /> Edit student details
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={saving}
                      onClick={() =>
                        record.login ? unlinkPortal(null, record.login) : open({ kind: 'portal' })
                      }
                    >
                      {record.login ? 'Unlink student sign-in' : 'Link student sign-in'}
                    </Button>
                  </section>
                  <section className="record-guardians" aria-labelledby="guardians-title">
                    <div className="record-guardians-heading">
                      <h3 id="guardians-title">
                        <UsersRound size={18} /> Guardians
                      </h3>
                      <small>{record.guardians.length} linked</small>
                    </div>
                    <p className="record-section-copy">
                      Manage contact details and verify each guardian’s relationship to this
                      student.
                    </p>
                    <div className="record-add-actions">
                      <Button disabled={saving} onClick={() => open({ kind: 'create' })}>
                        <Plus size={15} /> Add guardian
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={saving}
                        onClick={() => open({ kind: 'link' })}
                      >
                        Link existing guardian <ChevronRight size={15} />
                      </Button>
                    </div>
                    {record.guardians.length ? (
                      <div className="record-guardian-list">
                        {record.guardians.map((g) => (
                          <GuardianCard
                            key={g.id}
                            guardian={g}
                            student={record.id}
                            busy={saving}
                            edit={() => open({ kind: 'guardian', id: g.id })}
                            editRelationship={() => open({ kind: 'relationship', id: g.id })}
                            changeStatus={(status) => changeStatus(g, status)}
                            linkPortal={() => open({ kind: 'guardianPortal', id: g.id })}
                            unlinkPortal={() => unlinkPortal(g.id, g.login)}
                            invite={() =>
                              void save(
                                { action: 'invite', guardianId: g.id },
                                'Sign-in details are on their way to ' + g.name + '.',
                              )
                            }
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="record-no-guardians">
                        No guardians are linked to this student.
                      </p>
                    )}
                  </section>
                </div>
                <footer>
                  <Button variant="secondary" disabled={saving} onClick={close}>
                    Done
                  </Button>
                </footer>
              </>
            ) : view.kind === 'student' ? (
              <EditStudentDetails student={record} {...actions} />
            ) : view.kind === 'create' ? (
              <ManageGuardian {...actions} />
            ) : view.kind === 'link' ? (
              <LinkGuardian {...actions} />
            ) : view.kind === 'portal' ? (
              <LinkPortal token={token} student={record} {...actions} />
            ) : view.kind === 'guardianPortal' && guardian ? (
              <LinkPortal token={token} student={record} guardian={guardian} {...actions} />
            ) : view.kind === 'guardian' && guardian ? (
              <ManageGuardian guardian={guardian} {...actions} />
            ) : view.kind === 'relationship' && guardian ? (
              <EditRelationship guardian={guardian} {...actions} />
            ) : (
              <p className="record-loading">
                Guardian record is unavailable.{' '}
                <button className="text-action" onClick={() => open({ kind: 'overview' })}>
                  Back to student
                </button>
              </p>
            )}
          </>
        )
      )}
    </Dialog>
  )
}
