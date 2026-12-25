import dynamic from 'next/dynamic'
import { useState } from 'react'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { Bookmark, BookmarkCheck } from 'lucide-react'
import type { LibraryItem } from '@campus/contracts'
import { Button, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { Pending, type Link } from '../shared/Frame'
import { ItemContent } from './ItemContent'
import { audience, formatLabel } from './labels'

const ItemDialog = dynamic(() => import('./ItemDialog').then((m) => m.ItemDialog), {
  loading: () => <LoadingOverlay />,
})

export function ItemView({ id, link }: { id: string; link: Link }) {
  const { token } = useWorkspace()
  const router = useRouter()
  const { data, error, reload } = useReport<LibraryItem>('library/' + encodeURIComponent(id))
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState<boolean>()
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const back = (
    <NextLink className="text-action" href={link('library')}>
      ← Library
    </NextLink>
  )
  if (!data)
    return (
      <>
        {back}
        <Pending error={error} reload={reload} label="item" />
      </>
    )
  const kept = saved ?? data.saved
  async function later() {
    setProblem('')
    setSaved(!kept)
    try {
      await request(`library/${id}/saved`, token, { saved: !kept })
    } catch (err) {
      setSaved(kept)
      setProblem((err as Error).message)
    }
  }
  async function remove() {
    const sure = await ask({
      title: `Delete ${data!.title}?`,
      description: 'It leaves the library for everyone, and its file is deleted.',
      action: 'Delete item',
      destructive: true,
    })
    if (!sure) return
    await run('remove', async () => {
      try {
        await request(`library/${id}/remove`, token, { version: data!.version })
        router.push(link('library'))
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  return (
    <>
      <div className="lms-banner">
        {back}
        <div className="lms-banner-top">
          <h2>{data.title}</h2>
          <div className="finance-actions">
            <Button variant="secondary" aria-pressed={kept} onClick={() => void later()}>
              {kept ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
              {kept ? 'Saved' : 'Save for later'}
            </Button>
            {data.edits && (
              <>
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  Edit
                </Button>
                <Button variant="secondary" disabled={!!working} onClick={() => void remove()}>
                  {working ? <Working>Deleting…</Working> : 'Delete'}
                </Button>
              </>
            )}
          </div>
        </div>
        <p>
          {[
            data.creator && 'By ' + data.creator,
            formatLabel(data),
            data.subject,
            audience(data),
            !data.published && 'Draft, hidden from students',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {(error || problem) && <div role="alert">{error || problem}</div>}
      <ItemContent key={data.file?.id ?? data.id} item={data} />
      <section className="panel lms-article" aria-label="About this item">
        {data.summary && <p className="lms-plain">{data.summary}</p>}
        <small>Added by {data.addedBy}</small>
      </section>
      {editing && (
        <ItemDialog
          item={data}
          close={() => setEditing(false)}
          done={() => {
            setEditing(false)
            setNotice('Item saved')
            void reload()
          }}
        />
      )}
      {confirmation}
      {toast}
    </>
  )
}
