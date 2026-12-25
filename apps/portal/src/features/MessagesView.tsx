'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { FamilyChild, MessageContact, Messages, ThreadCommand } from '@campus/contracts'
import { Button, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { ActionDialog, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ThreadList, ThreadView } from '@campus/workspace/features/messages/Conversation'

const office = 'office'

// Conversations with teachers or the school office, about one child or all of them.
export function MessagesView({ kids, changed }: { kids: FamilyChild[]; changed: () => void }) {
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
      <LoadingPanel label="messages" />
    )
  const threads = data.threads.filter((t) => kids.some((x) => x.id === t.studentId))
  const thread = threads.find((t) => t.id === chosen)
  const parent = kids.some((x) => x.relationship)
  return (
    <>
      <section className="panel" aria-label="Messages">
        <div className="finance-heading">
          <div>
            <h2>Messages</h2>
            <p>
              {parent
                ? 'Write to a teacher or the school office about ' +
                  (kids.length > 1 ? 'your children' : kids[0].name) +
                  '.'
                : 'Messages are between the school and parents.'}
            </p>
          </div>
          {parent && (
            <Button onClick={() => setWriting(true)}>
              <Plus size={17} /> New message
            </Button>
          )}
        </div>
        <div className={'messages-layout' + (thread ? ' reading' : '')}>
          <ThreadList
            threads={threads}
            chosen={chosen}
            choose={setChosen}
            empty="No messages yet."
          />
          {thread ? (
            <div>
              <button className="text-action mobile" onClick={() => setChosen(undefined)}>
                Back to messages
              </button>
              <ThreadView
                key={thread.id}
                thread={thread}
                changed={() => {
                  void reload()
                  changed()
                }}
              />
            </div>
          ) : (
            <p className="finance-empty">Choose a conversation to read it.</p>
          )}
        </div>
      </section>
      {writing && (
        <NewMessageDialog
          kids={kids}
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
    </>
  )
}

function NewMessageDialog({
  kids,
  close,
  done,
}: {
  kids: FamilyChild[]
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const [about, setAbout] = useState(kids[0].id)
  const child = kids.find((x) => x.id === about) ?? kids[0]
  const { data: contacts } = useReport<MessageContact[]>(`portal/students/${child.id}/contacts`)
  const [to, setTo] = useState(office)
  const [messageId] = useState(() => crypto.randomUUID())
  return (
    <ActionDialog
      title={kids.length > 1 ? 'New message' : 'New message about ' + child.name}
      action="Send message"
      close={close}
      submit={async (form, id) => {
        const body = {
          id,
          studentId: child.id,
          guardianId: null,
          staff: to === office ? null : to,
          subject: String(form.get('subject') ?? ''),
          messageId,
          body: String(form.get('body') ?? ''),
        } satisfies ThreadCommand
        await request('messages', token, body)
        done(id)
      }}
    >
      {kids.length > 1 && (
        <label className="full">
          About
          <Select
            label="About"
            value={child.id}
            onChange={(id) => {
              setAbout(id)
              // Another child has other teachers.
              setTo(office)
            }}
            options={kids.map((x) => ({ value: x.id, label: x.name }))}
          />
        </label>
      )}
      <label className="full">
        To
        <Select
          label="To"
          value={to}
          onChange={setTo}
          options={[
            { value: office, label: 'School office' },
            ...(contacts ?? []).map((c) => ({
              value: c.login,
              label: `${c.name} · ${c.subjects}`,
            })),
          ]}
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
