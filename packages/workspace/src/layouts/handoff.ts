import type { Workspace } from '@campus/contracts'

// Every app is a document of its own. The one being left hands its header and sidebar to the next,
// which shows them at once, so only the middle of the page seems to change.
// Nothing here gives access: the API still checks every request of the next app.
export type Frame = Pick<Workspace, 'permissions' | 'name' | 'operator' | 'photo' | 'waiting'>
type Handoff = {
  path: string
  at: number
  shell: string
  html: string
  frame: Frame
  sso: boolean
  // A small copy of the signed-in person's photo, because a blob address ends with its document.
  face?: string
}
const memory = 'tc-handoff'
// Older than this, something else happened in between, such as a sign-in.
const fresh = 15_000
export const frameId = 'campus-frame'
export const lineMemory = 'tc-app-line'

function copy(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const { naturalWidth: w, naturalHeight: h } = image
  const side = Math.min(w, h)
  const pen = canvas.getContext('2d')
  if (!side || !pen) return
  pen.drawImage(image, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 96, 96)
  return canvas.toDataURL('image/webp', 0.8)
}

export function leave(path: string, shell: HTMLElement | null, data: Workspace, sso: boolean) {
  const bar = shell?.querySelector('header.bar')
  if (!shell || !bar) return
  try {
    const photo = bar.querySelector<HTMLImageElement>('.own-photo img')
    const face = photo ? copy(photo) : undefined
    const parts = document.createElement('div')
    parts.append(bar.cloneNode(true))
    const side = shell.querySelector('aside')
    if (side) parts.append(side.cloneNode(true))
    for (const image of parts.querySelectorAll<HTMLImageElement>('.avatar img'))
      if (face) image.src = face
      else image.remove()
    const { permissions, name, operator, waiting } = data
    const handoff: Handoff = {
      path,
      at: Date.now(),
      shell: shell.className,
      html: parts.innerHTML,
      frame: { permissions, name, operator, waiting, photo: sso ? data.photo : undefined },
      sso,
      face,
    }
    sessionStorage.setItem(memory, JSON.stringify(handoff))
  } catch {
    // Without browser storage the next app starts with an empty frame.
  }
}

export function arrive() {
  try {
    const last = JSON.parse(sessionStorage.getItem(memory) ?? 'null') as Handoff | null
    sessionStorage.removeItem(memory)
    if (last?.path === window.location.pathname && Date.now() - last.at < fresh) return last
  } catch {
    // The same as arriving from elsewhere.
  }
}

// Runs in the page itself, before the first paint and before React has loaded.
export const showFrame = `try {
  const frame = document.getElementById('${frameId}')
  if (frame) {
    const last = JSON.parse(sessionStorage.getItem('${memory}'))
    if (last && last.path === location.pathname && Date.now() - last.at < ${fresh}) {
      frame.innerHTML = last.html
      frame.inert = true
      frame.parentElement.className = last.shell
      const line = JSON.parse(sessionStorage.getItem('${lineMemory}'))
      const marker = frame.querySelector('.tab-line')
      if (line && marker)
        for (const [keys, timing] of line.moves) marker.animate(keys, timing).currentTime = Date.now() - line.at
    } else if (localStorage.getItem('tc-sidebar') === 'icons') frame.parentElement.classList.add('compact')
  }
} catch {}`
