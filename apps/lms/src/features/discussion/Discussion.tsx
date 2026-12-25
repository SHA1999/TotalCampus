import { useState } from 'react'
import { Megaphone } from 'lucide-react'
import type { Discussion as Posts, Post } from '@campus/contracts'
import { Button, Checkbox, Form, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { Pending } from '../shared/Frame'
import { count } from '../shared/time'

const when = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})
export const postTime = (created: string) => when.format(new Date(created))

export type NewPost = { id: string; parentId: string | null; body: string; announcement: boolean }
type Props = {
  path: string
  staff?: boolean
  // A parent reads announcements only.
  parent?: boolean
  save: (post: NewPost) => Promise<unknown>
  removePath: (id: string) => string
}

export function Discussion({ path, staff = false, parent = false, save, removePath }: Props) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<Posts>(path)
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const { setNotice, toast } = useNotice()
  const [replying, setReplying] = useState('')
  const [problem, setProblem] = useState('')
  if (!data) return <Pending error={error} reload={reload} label="discussion" />
  const title = parent ? 'Announcements' : 'Discussion'
  const replies = (id: string) => data.posts.filter((x) => x.parentId === id)
  // A removed question stays only while its answers need it.
  const threads = data.posts
    .filter((x) => !x.parentId && (!x.removed || replies(x.id).some((r) => !r.removed)))
    .reverse()
  async function send(post: NewPost) {
    await save(post)
    setReplying('')
    await reload()
  }
  async function remove(post: Post) {
    const sure = await ask({
      title: 'Remove this post?',
      description: 'Nobody in the class will see it any more.',
      action: 'Remove post',
      destructive: true,
    })
    if (!sure) return
    await run(post.id, async () => {
      setProblem('')
      try {
        await request(removePath(post.id), token, {})
        setNotice('Post removed')
        await reload()
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  const message = (x: Post) => (
    <>
      <div className="lms-post-top">
        <strong>{x.author}</strong>
        {x.staff && <span className="badge s0">Teacher</span>}
        {x.announcement && (
          <span className="badge s2">
            <Megaphone size={12} aria-hidden /> Announcement
          </span>
        )}
        <small>{postTime(x.created)}</small>
      </div>
      <p className="lms-plain">{x.removed ? <em>This post was removed.</em> : x.body}</p>
      {!x.removed && (data.post || staff) && (
        <div className="lms-post-end">
          {data.post && !x.parentId && (
            <button
              className="text-action"
              aria-label={'Reply to ' + x.author}
              aria-expanded={replying === x.id}
              onClick={() => setReplying(replying === x.id ? '' : x.id)}
            >
              Reply
            </button>
          )}
          {(staff || x.mine) && (
            <button
              className="text-action"
              aria-label={`Remove the post by ${x.author}`}
              disabled={!!working}
              onClick={() => void remove(x)}
            >
              {working === x.id ? <Working>Removing…</Working> : 'Remove'}
            </button>
          )}
        </div>
      )}
    </>
  )
  return (
    <section className="panel" aria-label={title}>
      <div className="finance-heading">
        <div>
          <h2>{title}</h2>
          {!parent && <p>Everyone in this class and its teachers can read this.</p>}
        </div>
      </div>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      {data.post ? (
        <Composer staff={staff} parentId={null} send={send} />
      ) : (
        !parent && <p className="finance-empty">Your teacher has turned off new posts.</p>
      )}
      {!threads.length && (
        <p className="finance-empty">
          {parent ? 'No announcements yet.' : 'No posts yet. Ask the first question.'}
        </p>
      )}
      <ul className="lms-posts">
        {threads.map((x) => {
          const answers = replies(x.id).filter((r) => !r.removed)
          return (
            <li key={x.id}>
              <article aria-label={`Post by ${x.author}`}>{message(x)}</article>
              {answers.length > 0 && (
                <ul aria-label={count(answers.length, 'reply', 'replies')}>
                  {answers.map((r) => (
                    <li key={r.id}>{message(r)}</li>
                  ))}
                </ul>
              )}
              {replying === x.id && <Composer staff={staff} parentId={x.id} send={send} />}
            </li>
          )
        })}
      </ul>
      {confirmation}
      {toast}
    </section>
  )
}

function Composer({
  staff,
  parentId,
  send,
}: {
  staff: boolean
  parentId: string | null
  send: (post: NewPost) => Promise<void>
}) {
  // The same ID is used again after an error, so a retry cannot post twice.
  const [id, setId] = useState(() => crypto.randomUUID())
  const [body, setBody] = useState('')
  const [announcement, setAnnouncement] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const label = parentId ? 'Your reply' : staff ? 'New post' : 'Ask a question'
  return (
    <Form
      className="lms-composer"
      onSubmit={async (event) => {
        event.preventDefault()
        if (saving) return
        setSaving(true)
        setProblem('')
        try {
          await send({ id, parentId, body, announcement })
          setId(crypto.randomUUID())
          setBody('')
          setAnnouncement(false)
        } catch (err) {
          setProblem((err as Error).message)
        } finally {
          setSaving(false)
        }
      }}
    >
      <div className="grid">
        <label className="full">
          {label}
          <textarea
            required
            rows={parentId ? 2 : 3}
            maxLength={3000}
            value={body}
            autoFocus={!!parentId}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
      </div>
      {problem && <div role="alert">{problem}</div>}
      <div className="lms-form-end">
        {staff && !parentId && (
          <label className="check">
            <Checkbox checked={announcement} onCheckedChange={(x) => setAnnouncement(x === true)} />
            Announcement, also shown to parents
          </label>
        )}
        <Button disabled={saving}>{saving ? 'Posting…' : parentId ? 'Reply' : 'Post'}</Button>
      </div>
    </Form>
  )
}
