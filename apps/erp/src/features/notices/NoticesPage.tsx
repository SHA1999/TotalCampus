'use client'
import { useState } from 'react'
import { Pin, Plus } from 'lucide-react'
import {
  classOptions,
  classTitle,
  audiences,
  noticeKinds,
  type Audience,
  type Notice,
  type NoticeCommand,
  type NoticeKind,
  type Notices,
} from '@campus/contracts'
import { Button, Checkbox, DatePicker, Select, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { OneOrAllBranches, useBranches } from '@campus/workspace/features/branches/Branches'
import '@campus/workspace/features/notices/notices.css'

const past = (notice: Notice, today: string) =>
  !notice.active || (!!notice.ends && notice.ends < today)

export function NoticesPage() {
  const { data, error, reload } = useReport<Notices>('erp/notices')
  const [view, setView] = useState('Current')
  const [editing, setEditing] = useState<Notice | 'new'>()
  const { setNotice, toast } = useNotice()
  const { name: branchName } = useBranches()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="notices" />
    )
  const shown = data.notices.filter((n) => past(n, data.today) === (view === 'Past'))
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Notices</h1>
          <p>
            Staff see notices on My apps and each app’s home page. Families see theirs in the
            portal. Pin one to make it the banner on My apps.
          </p>
        </div>
        <Button onClick={() => setEditing('new')}>
          <Plus size={17} /> New notice
        </Button>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={['Current', 'Past']} value={view} select={setView} />
        </div>
        {shown.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Notice</th>
                  <th>For</th>
                  <th>Dates</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((notice) => (
                  <tr key={notice.id}>
                    <td className="wrap">
                      <span className="notice-kind">
                        {notice.kind}
                        {notice.pinned && (
                          <span className="badge s0">
                            <Pin size={11} /> Pinned
                          </span>
                        )}
                      </span>
                      <strong>{notice.title}</strong>
                      <small>{notice.body.slice(0, 140)}</small>
                    </td>
                    <td data-label="For">
                      {notice.audience}
                      {notice.grade && `, ${classTitle(notice.grade)}`}
                      {notice.branchId && <small>{branchName(notice.branchId)}</small>}
                    </td>
                    <td data-label="Dates">
                      <span>
                        {pretty(notice.starts, true)}
                        {notice.ends && ' to ' + pretty(notice.ends, true)}
                        {notice.eventOn && <small>Event on {pretty(notice.eventOn, true)}</small>}
                        {(!notice.active || notice.starts > data.today) && (
                          <small>{notice.active ? 'Not shown yet' : 'Withdrawn'}</small>
                        )}
                      </span>
                    </td>
                    <td>
                      <button
                        className="text-action"
                        aria-label={'Edit ' + notice.title}
                        onClick={() => setEditing(notice)}
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {view === 'Past' ? 'No past notices.' : 'No notices right now.'}
          </p>
        )}
      </section>
      {editing && (
        <NoticeDialog
          notice={editing === 'new' ? undefined : editing}
          today={data.today}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Notice saved')
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}

function NoticeDialog({
  notice,
  today,
  close,
  done,
}: {
  notice?: Notice
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [audience, setAudience] = useState<string>(notice?.audience ?? 'Everyone')
  const [kind, setKind] = useState<string>(notice?.kind ?? 'Announcement')
  const [pinned, setPinned] = useState(notice?.pinned ?? false)
  return (
    <ActionDialog
      title={notice ? 'Edit notice' : 'New notice'}
      action="Save notice"
      close={close}
      submit={async (form, id) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const grade = Number(text('grade'))
        const body = {
          id: notice?.id ?? id,
          title: text('title'),
          body: text('body'),
          audience: audience as Audience,
          grade: audience === 'Families' && grade ? grade : null,
          starts: text('starts'),
          ends: text('ends') || null,
          active: text('status') !== 'Withdrawn',
          kind: kind as NoticeKind,
          pinned,
          branchId: text('branch') || null,
          eventOn: kind === 'Event' ? text('eventOn') || null : null,
          version: notice?.version ?? 0,
        } satisfies NoticeCommand
        await request('erp/notices', token, body)
        done()
      }}
    >
      <label className="full">
        Title
        <input name="title" required minLength={3} maxLength={120} defaultValue={notice?.title} />
      </label>
      <label className="full">
        Message
        <textarea
          name="body"
          required
          minLength={3}
          maxLength={2000}
          rows={5}
          defaultValue={notice?.body}
        />
      </label>
      <label>
        Type
        <Select label="Type" value={kind} options={noticeKinds} onChange={setKind} />
      </label>
      {kind === 'Event' && (
        <DatePicker
          label="Event day (optional)"
          name="eventOn"
          today={today}
          defaultValue={notice?.eventOn ?? undefined}
        />
      )}
      <label>
        For
        <Select label="For" value={audience} options={audiences} onChange={setAudience} />
      </label>
      {audience === 'Families' && (
        <label>
          Class
          <Select
            name="grade"
            label="Class"
            defaultValue={String(notice?.grade ?? 0)}
            options={[{ value: '0', label: 'All classes' }, ...classOptions]}
          />
        </label>
      )}
      <OneOrAllBranches current={notice?.branchId} />
      <DatePicker
        label="Show from"
        name="starts"
        required
        today={today}
        defaultValue={notice?.starts ?? today}
      />
      <DatePicker
        label="Last day (optional)"
        name="ends"
        today={today}
        defaultValue={notice?.ends ?? undefined}
      />
      <label className="full notice-check">
        <Checkbox checked={pinned} onCheckedChange={(value) => setPinned(value === true)} />
        Pin to the top of My apps as a banner
      </label>
      {notice && (
        <label>
          Status
          <Select
            name="status"
            label="Status"
            options={['Published', 'Withdrawn']}
            defaultValue={notice.active ? 'Published' : 'Withdrawn'}
          />
        </label>
      )}
    </ActionDialog>
  )
}
