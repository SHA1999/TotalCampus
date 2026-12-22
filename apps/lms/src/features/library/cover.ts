const width = 480

const save = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
function draw(source: CanvasImageSource, w: number, h: number) {
  if (!w || !h) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(width, w)
  canvas.height = Math.round((canvas.width * h) / w)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return save(canvas)
}
async function picture(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return draw(image, image.naturalWidth, image.naturalHeight)
}
function frame(src: string) {
  return new Promise<Blob | null>((done) => {
    const video = document.createElement('video')
    const timer = setTimeout(() => done(null), 8000)
    const finish = (result: Blob | null | Promise<Blob | null>) => {
      clearTimeout(timer)
      done(result)
    }
    video.muted = true
    video.preload = 'auto'
    video.onloadeddata = () => (video.currentTime = Math.min(2, (video.duration || 0) / 4))
    video.onseeked = () => finish(draw(video, video.videoWidth, video.videoHeight))
    video.onerror = () => finish(null)
    video.src = src
  })
}

export type Made = { cover: Blob | null; title: string; creator: string }
// Makes the picture for the card from the file itself, in the browser. A file that cannot give one
// still uploads, and its card shows a drawn cover.
export async function makeCover(file: File): Promise<Made> {
  const made: Made = { cover: null, title: '', creator: '' }
  const end = file.name.split('.').at(-1)!.toLowerCase()
  const src = URL.createObjectURL(file)
  try {
    if (['png', 'jpg', 'jpeg'].includes(end)) made.cover = await picture(src)
    else if (['mp4', 'webm'].includes(end)) made.cover = await frame(src)
    else if (end === 'pdf') {
      const { drawPage, openPdf } = await import('./pdf')
      const task = openPdf({ data: await file.arrayBuffer() })
      try {
        const page = await (await task.promise).getPage(1)
        const drawn = drawPage(page, width)
        await drawn.task.promise
        made.cover = await save(drawn.canvas)
      } finally {
        await task.destroy()
      }
    } else if (end === 'epub') {
      const { openEpub } = await import('./epub')
      const book = openEpub(new Uint8Array(await file.arrayBuffer()))
      made.title = book.title
      made.creator = book.creator
      const cover = book.cover()
      if (cover) made.cover = await picture(cover)
      book.close()
    }
  } catch {
    // The drawn cover is used instead.
  } finally {
    URL.revokeObjectURL(src)
  }
  return made
}
