'use client'
import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import type { MessageGuardian, Messages, MessageStudent, ThreadCommand } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ThreadList, ThreadView } from '@campus/workspace/features/messages/Conversation'

export function FamilyMessagesPage() {
  const { data, error, reload } = useReport<Messages>('messages')
  const [chosen, setChosen] = useState<string>()
  const [writing, setWriting] = useState(false)
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="family messages" />
    )
  const thread = data.threads.find((t) => t.id === chosen)
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Family messages</h1>
          <p>
            {data.unread
              ? `${data.unread} conversation${data.unread > 1 ? 's have' : ' has'} new messages.`
              : 'Conversations with parents about their children.'}
          </p>
        </div>
        <Button onClick={() => setWriting(true)}>
          <Plus size={17} /> New message
        </Button>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className={'panel messages-layout' + (thread ? ' reading' : '')}>
        <ThreadList
          threads={data.threads}
          chosen={chosen}
          choose={setChosen}
          empty="No conversations yet. Parents can write from the portal."
        />
        {thread ? (
          <div>
            <button className="text-action mobile" onClick={() => setChosen(undefined)}>
              Back to conversations
            </button>
            <ThreadView key={thread.id} thread={thread} changed={() => void reload()} />
          </div>
        ) : (
          <p className="finance-empty">Choose a conversation to read it.</p>
        )}
      </section>
      {writing && (
        <NewThreadDialog
          close={() => setWriting(false)}
          done={(id) => {
            setWriting(false)
            setNotice('Message sent')
            setChosen(id)
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}

function NewThreadDialog({ close, done }: { close: () => void; done: (id: string) => void }) {
  const { token } = useWorkspace()
  const { data: students, error } = useReport<MessageStudent[]>('erp/messages/students')
  const [student, setStudent] = useState('')
  const [guardians, setGuardians] = useState<MessageGuardian[]>()
  const [guardian, setGuardian] = useState('')
  const [messageId] = useState(() => crypto.randomUUID())
  useEffect(() => {
    setGuardians(undefined)
    setGuardian('')
    if (!student) return
    let live = true
    void request<MessageGuardian[]>(`erp/messages/students/${student}/guardians`, token).then(
      (list) => {
        if (!live) return
        setGuardians(list)
        setGuardian(list[0]?.id ?? '')
      },
    )
    return () => {
      live = false
    }
  }, [student, token])
  return (
    <ActionDialog
      title="New message to a family"
      action="Send message"
      close={close}
      disabled={!guardian}
      submit={async (form, id) => {
        const body = {
          id,
          studentId: student,
          guardianId: guardian,
          staff: null,
          subject: String(form.get('subject') ?? ''),
          messageId,
          body: String(form.get('body') ?? ''),
        } satisfies ThreadCommand
        await request('messages', token, body)
        done(id)
      }}
    >
      {error && <div role="alert">{error}</div>}
      <label className="full">
        Student
        <Select
          label="Student"
          placeholder={students ? 'Choose a student' : 'Loading students…'}
          value={student}
          onChange={setStudent}
          options={(students ?? []).map((s) => ({
            value: s.id,
            label: `${s.name} · Class ${s.grade}${s.section ? ' ' + s.section : ''}`,
          }))}
        />
      </label>
      <label className="full">
        Parent or guardian
        <Select
          label="Parent or guardian"
          placeholder={
            !student
              ? 'Choose a student first'
              : !guardians
                ? 'Loading…'
                : guardians.length
                  ? 'Choose a guardian'
                  : 'No verified guardian'
          }
          value={guardian}
          onChange={setGuardian}
          options={(guardians ?? []).map((g) => ({
            value: g.id,
            label: `${g.name} (${g.relationship})${g.portal ? '' : ' · not on the portal'}`,
          }))}
        />
      </label>
      <label className="full">
        Subject
        <input name="subject" required minLength={3} maxLength={120} />
      </label>
      <label className="full">
        Message
        <textarea name="body" required maxLength={2000} rows={5} />
      </label>
    </ActionDialog>
  )
}
