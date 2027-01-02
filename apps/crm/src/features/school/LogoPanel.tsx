import { useRef, useState } from 'react'
import { logoBox, logoLimit } from '@campus/contracts'
import { Button } from '@campus/ui'
import { request, sendLogo } from '@campus/api-client'
import { SchoolLogo } from '@campus/workspace/features/forms/Letterhead'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

// Drawn again as a small PNG, which keeps a see-through background and drops hidden data in the file.
async function prepare(file: File) {
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode().catch(() => {
      throw Error('This file could not be opened as a picture. Choose a PNG or JPG.')
    })
    let scale = Math.min(
      1,
      logoBox.width / image.naturalWidth,
      logoBox.height / image.naturalHeight,
    )
    for (let attempt = 0; attempt < 4; attempt++, scale *= 0.7) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const pen = canvas.getContext('2d')!
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(image, 0, 0, canvas.width, canvas.height)
      const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
      if (png && png.size <= logoLimit) return png
    }
    throw Error('This picture could not be prepared. Choose a simpler one.')
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

export function LogoPanel({ saved }: { saved: (message: string) => void }) {
  const { data, token } = useWorkspace()
  const { logo } = data.letterhead
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function change(work: () => Promise<unknown>, message: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
      saved(message)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel" aria-labelledby="logo-title">
      <div className="finance-heading">
        <div>
          <h2 id="logo-title">School logo</h2>
          <p>
            Shown on the sign-in page and printed above the school’s name. A PNG or JPG file works
            best.
          </p>
        </div>
        <div className="finance-actions">
          <SchoolLogo />
          {logo && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void change(() => request('school/logo/remove', token, {}), 'Logo removed')
              }
            >
              Remove logo
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => picker.current?.click()}>
            {busy ? 'Saving…' : logo ? 'Change logo' : 'Add logo'}
          </Button>
          <input
            ref={picker}
            type="file"
            hidden
            aria-label="Logo file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void change(async () => sendLogo(token, await prepare(file)), 'Logo saved')
            }}
          />
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
    </section>
  )
}
