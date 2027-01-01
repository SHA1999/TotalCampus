'use client'
import dynamic from 'next/dynamic'
import { useState, type ReactNode } from 'react'
import { Camera } from 'lucide-react'
import type { Workspace } from '@campus/contracts'
import { Avatar } from '@campus/ui'
import { useWorkspace } from '../../layouts/workspace'
import { LoadingOverlay } from '../../layouts/Loading'
import { usePhoto } from './usePhoto'
import { checkPhotosAgain, usePhotoId } from './links'
import './photos.css'

const PhotoDialog = dynamic(() => import('./PhotoDialog').then((m) => m.PhotoDialog), {
  loading: () => <LoadingOverlay />,
})

// "who" names the record, such as "lead:<id>". Someone without a photo shows their initials.
export function PersonAvatar({ name, who }: { name: string; who?: string }) {
  const { token } = useWorkspace()
  return <Avatar name={name} src={usePhoto(usePhotoId(who, token), token)} />
}

// A name beside a photo, for table cells and lists.
export function Person({
  name,
  who,
  children,
}: {
  name: string
  who: string
  children: ReactNode
}) {
  return (
    <span className="with-photo">
      <PersonAvatar name={name} who={who} />
      <span>{children}</span>
    </span>
  )
}

type Change = { name: string; photo?: string; token: string; refresh: () => Promise<unknown> }

// The photo is a button that adds, changes or removes it.
export function PhotoButton({ name, who, photo, token, refresh }: Change & { who: string }) {
  const [open, setOpen] = useState(false)
  const src = usePhoto(photo, token)
  return (
    <>
      <button
        type="button"
        className="photo-button"
        aria-label={(photo ? 'Change photo of ' : 'Add a photo of ') + name}
        onClick={() => setOpen(true)}
      >
        <Avatar name={name} src={src} />
        <span className="photo-badge" aria-hidden>
          <Camera size={12} />
        </span>
      </button>
      {open && (
        <PhotoDialog
          {...{ name, who, token }}
          refresh={async () => {
            checkPhotosAgain()
            return refresh()
          }}
          current={src}
          saved={!!photo}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}
export function EditablePhoto({ name, who, edit }: { name: string; who: string; edit: boolean }) {
  const { token, refresh } = useWorkspace()
  const photo = usePhotoId(who, token)
  if (!edit) return <PersonAvatar name={name} who={who} />
  return <PhotoButton {...{ name, who, token, refresh, photo }} />
}

// The signed-in person. The shell shows these outside the workspace context.
// A face from the app before this one stands in until the photo has loaded.
export function OwnAvatar({
  data,
  token,
  face,
}: {
  data: Pick<Workspace, 'operator' | 'photo'>
  token: string
  face?: string
}) {
  return <Avatar name={data.operator} src={usePhoto(data.photo, token) ?? face} />
}
export function AccountCard({
  data,
  token,
  refresh,
}: {
  data: Workspace
  token: string
  refresh: () => Promise<unknown>
}) {
  return (
    <div className="account-card">
      <PhotoButton name={data.operator} who="me" photo={data.photo} {...{ token, refresh }} />
      <div>
        <strong>{data.operator}</strong>
        <small>
          {data.crm.login}@{data.school} · {data.name}
        </small>
      </div>
    </div>
  )
}
