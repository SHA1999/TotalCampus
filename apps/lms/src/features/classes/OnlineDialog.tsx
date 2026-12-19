import { useState } from 'react'
import type { ClassDetail, OnlineRoomCommand } from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { linkInput } from './ContentDialogs'

// The meeting link that every lecture of this class uses, and the discussion setting.
export function OnlineDialog({
  detail,
  close,
  done,
}: {
  detail: ClassDetail
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [discussion, setDiscussion] = useState(detail.room.discussion)
  return (
    <ActionDialog
      title="Online class"
      action="Save settings"
      close={close}
      submit={async (form) => {
        await request('learning/rooms', token, {
          sectionId: detail.sectionId,
          subjectId: detail.subjectId,
          meeting: String(form.get('meeting')),
          discussion,
          version: detail.room.version,
        } satisfies OnlineRoomCommand)
        done()
      }}
    >
      <label className="full">
        Meeting link (optional)
        <input name="meeting" defaultValue={detail.room.meeting} {...linkInput} />
      </label>
      <p className="full finance-copy">
        Paste a link from Google Meet, Zoom or Teams. Students see a Join button from 15 minutes
        before each lecture until it ends. Parents do not see the link.
      </p>
      <label className="full check">
        <Checkbox checked={discussion} onCheckedChange={(x) => setDiscussion(x === true)} />
        Students can post in the discussion
      </label>
    </ActionDialog>
  )
}
