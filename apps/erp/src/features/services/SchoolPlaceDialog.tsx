'use client'
import { useState } from 'react'
import type { SchoolPlaceCommand, TransportSetup } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'
import { MapPicker, placeText, readPlace, tryPlace } from './MapPicker'

export function SchoolPlaceDialog({ close, done }: { close: () => void; done: () => void }) {
  const { token } = useWorkspace()
  const { data, error } = useReport<TransportSetup>('erp/transport')
  const [text, setText] = useState<string>()
  if (!data) return error ? null : <LoadingOverlay />
  const value = text ?? placeText(data.school)
  return (
    <ActionDialog
      title="School location"
      action="Save location"
      size="wide"
      close={close}
      submit={async () => {
        const place = readPlace(value)
        if (!place) throw Error('Click the school on the map first.')
        const body = { ...place, version: data.school?.version ?? 0 } satisfies SchoolPlaceCommand
        await request('erp/transport/school', token, body)
        done()
      }}
    >
      <p className="full finance-copy">
        Morning trips end here, and afternoon trips start here. Click the school on the map.
      </p>
      <div className="full">
        <MapPicker
          style={data.map}
          pins={[{ place: tryPlace(value), text: 'S', name: 'School' }]}
          active={0}
          pick={(place) => setText(placeText(place))}
        />
      </div>
      <label className="full">
        Map location
        <input
          name="place"
          required
          placeholder="17.4401, 78.3489"
          value={value}
          onChange={(event) => setText(event.target.value)}
        />
        <small>You can paste the two numbers that a map website copies.</small>
      </label>
    </ActionDialog>
  )
}
