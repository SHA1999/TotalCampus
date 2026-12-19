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

// Conversations about one child with their teachers or the school office.
export function MessagesView({ child, changed }: { child: FamilyChild; changed: () => void }) {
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
  const threads = data.threads.filter((t) => t.studentId === child.id)
  const thread = threads.find((t) => t.id === chosen)
  const parent = !!child.relationship
  return (
    <>
      <section className="panel" aria-label="Messages">
        <div className="finance-heading">
          <div>
            <h2>Messages</h2>
            <p>
              {parent
                ? 'Write to a teacher or the school office about ' + child.name + '.'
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
          child={child}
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
  child,
  close,
  done,
}: {
  child: FamilyChild
  close: () => void
  done: (id: string) => void
}) {
  const { token } = useWorkspace()
  const { data: contacts } = useReport<MessageContact[]>(`portal/students/${child.id}/contacts`)
  const [to, setTo] = useState(office)
  const [messageId] = useState(() => crypto.randomUUID())
  return (
    <ActionDialog
      title={'New message about ' + child.name}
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
