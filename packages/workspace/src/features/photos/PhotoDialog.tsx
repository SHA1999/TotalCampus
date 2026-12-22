'use client'
import { useEffect, useRef, useState } from 'react'
import { photoLimit, photoSize } from '@campus/contracts'
import { Avatar, Button, Dialog } from '@campus/ui'
import { request, sendPhoto } from '@campus/api-client'

// The square on screen. The saved photo covers exactly what it shows.
const view = 240
type Place = { zoom: number; x: number; y: number }

// Keeps the picture covering the whole square, whatever the zoom or drag.
function fit(image: HTMLImageElement, { zoom, x, y }: Place) {
  const scale = (view / Math.min(image.naturalWidth, image.naturalHeight)) * zoom
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  const hold = (at: number, size: number) => Math.min(0, Math.max(view - size, at))
  return { width, height, x: hold(x, width), y: hold(y, height) }
}

// Drawing on a canvas also leaves out the hidden data in the file, such as where it was taken.
async function crop(image: HTMLImageElement, place: Place) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = photoSize
  const pen = canvas.getContext('2d')!
  const { width, height, x, y } = fit(image, place)
  const ratio = photoSize / view
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, photoSize, photoSize)
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, x * ratio, y * ratio, width * ratio, height * ratio)
  for (const quality of [0.86, 0.7, 0.5]) {
    const file = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/jpeg', quality),
    )
    if (file && file.size <= photoLimit) return file
  }
  throw Error('This photo could not be prepared. Choose another one.')
}

export function PhotoDialog({
  name,
  who,
  current,
  saved,
  token,
  refresh,
  close,
}: {
  name: string
  who: string
  current?: string
  saved: boolean
  token: string
  refresh: () => Promise<unknown>
  close: () => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [image, setImage] = useState<HTMLImageElement>()
  const [place, setPlace] = useState<Place>({ zoom: 1, x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.src)
    },
    [image],
  )

  async function choose(file?: File) {
    if (!file) return
    setError('')
    const next = new Image()
    next.src = URL.createObjectURL(file)
    try {
      await next.decode()
    } catch {
      URL.revokeObjectURL(next.src)
      setError('This file could not be opened as a photo. Choose a JPG or PNG.')
      return
    }
    // Start in the middle, a little higher for tall photos because faces are near the top.
    const { width, height } = fit(next, { zoom: 1, x: 0, y: 0 })
    setPlace({ zoom: 1, x: (view - width) / 2, y: (view - height) / 3 })
    setImage(next)
  }
  const move = (dx: number, dy: number) =>
    setPlace((old) => {
      const { x, y } = fit(image!, old)
      return { ...old, x: x + dx, y: y + dy }
    })
  // Zooms around the middle of the square.
  const zoom = (next: number) =>
    setPlace((old) => {
      const at = fit(image!, old)
      const by = next / old.zoom
      return {
        zoom: next,
        x: view / 2 - (view / 2 - at.x) * by,
        y: view / 2 - (view / 2 - at.y) * by,
      }
    })
  async function change(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await work()
      await refresh()
      close()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }
  const at = image && fit(image, place)
  const mine = who === 'me'
  return (
    <Dialog title={mine ? 'Your photo' : 'Photo of ' + name} close={() => !busy && close()}>
      <div className="photo-editor">
        {image && at ? (
          <>
            <div
              className="photo-crop"
              role="group"
              tabIndex={0}
              aria-label="Photo position. Drag the photo or use the arrow keys."
              style={{ width: view, height: view }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                drag.current = { x: e.clientX, y: e.clientY }
              }}
              onPointerMove={(e) => {
                if (!drag.current || busy) return
                move(e.clientX - drag.current.x, e.clientY - drag.current.y)
                drag.current = { x: e.clientX, y: e.clientY }
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
              onKeyDown={(e) => {
                const step = {
                  ArrowLeft: [-8, 0],
                  ArrowRight: [8, 0],
                  ArrowUp: [0, -8],
                  ArrowDown: [0, 8],
                }[e.key]
                if (!step || busy) return
                e.preventDefault()
                move(step[0], step[1])
              }}
            >
              <img
                src={image.src}
                alt=""
                draggable={false}
                style={{
                  width: at.width,
                  height: at.height,
                  transform: `translate(${at.x}px, ${at.y}px)`,
                }}
              />
            </div>
            <label className="photo-zoom">
              Zoom
              <input
                type="range"
                min={1}
                max={4}
                step={0.05}
                value={place.zoom}
                disabled={busy}
                onChange={(e) => zoom(Number(e.target.value))}
              />
            </label>
            <p>Drag the photo to centre the face.</p>
          </>
        ) : (
          <>
            <Avatar name={name} src={current} />
            <p>
              {mine
                ? 'Your photo shows beside your name across CampusWeave. '
                : 'This photo shows wherever the school sees this person. '}
              Use a clear JPG or PNG of the face.
            </p>
          </>
        )}
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          aria-label="Photo file"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            // Lets the same file be chosen again.
            e.target.value = ''
          }}
        />
      </div>
      {error && <div role="alert">{error}</div>}
      <footer>
        {saved && !image && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void change(() => request(`photos/${who}/remove`, token, {}))}
          >
            Remove photo
          </Button>
        )}
        <Button
          type="button"
          variant={image ? 'secondary' : 'default'}
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {image ? 'Choose another' : 'Choose photo'}
        </Button>
        {image && (
          <Button
            type="button"
            disabled={busy}
            onClick={() => void change(async () => sendPhoto(who, token, await crop(image, place)))}
          >
            {busy ? 'Saving…' : 'Save photo'}
          </Button>
        )}
      </footer>
    </Dialog>
  )
}
