'use client'
import { useState } from 'react'
import {
  classNumbers,
  classTitle,
  type AdmissionSettings,
  type ApplicationDesk,
} from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'

export function SettingsDialog({
  settings,
  close,
  done,
}: {
  settings: ApplicationDesk['settings']
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const [open, setOpen] = useState(settings.open)
  const [chosen, setChosen] = useState<number[]>(settings.grades)
  return (
    <ActionDialog
      title="Admission settings"
      action="Save settings"
      close={close}
      submit={async (form) => {
        const body = {
          open,
          year: Number(form.get('year')),
          grades: chosen,
          fee: toPaise(form.get('fee')),
          instructions: String(form.get('instructions') ?? ''),
          version: settings.version,
        } satisfies AdmissionSettings
        await request('admission-settings', token, body)
        done()
      }}
    >
      <label className="check full">
        <Checkbox checked={open} onCheckedChange={(value) => setOpen(value === true)} />
        Accept applications on the public form
      </label>
      <label>
        Admission year
        <input
          name="year"
          required
          inputMode="numeric"
          pattern="20\d\d"
          data-pattern-message="Enter a year such as 2027."
          defaultValue={settings.year}
        />
      </label>
      <label>
        Application fee in rupees
        <input name="fee" {...rupeeInput} defaultValue={toRupees(settings.fee)} />
        <small>0 means no fee.</small>
      </label>
      <fieldset className="full grade-picker">
        <legend>Classes open for applications</legend>
        {classNumbers.map((n) => (
          <label className="check" key={n}>
            <Checkbox
              checked={chosen.includes(n)}
              onCheckedChange={(value) =>
                setChosen((list) => (value === true ? [...list, n] : list.filter((g) => g !== n)))
              }
            />
            {classTitle(n)}
          </label>
        ))}
      </fieldset>
      <label className="full">
        Note shown on the form
        <textarea
          name="instructions"
          rows={3}
          maxLength={1000}
          defaultValue={settings.instructions}
          placeholder="Documents to bring, interview dates or fee details"
        />
      </label>
    </ActionDialog>
  )
}
