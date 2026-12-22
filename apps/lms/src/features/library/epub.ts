import { unzipSync } from 'fflate'

// An EPUB is a zip file of web pages. Its package file lists them in reading order.
export type Chapter = { path: string; body: Element }
export type Contents = { label: string; chapter: number; anchor: string }[]
export type Epub = {
  title: string
  creator: string
  chapters: number
  contents: Contents
  open: (chapter: number) => Chapter
  // The place an address inside the book leads to.
  find: (href: string, from: string) => { chapter: number; anchor: string } | undefined
  picture: (href: string, from: string) => string | undefined
  cover: () => string | undefined
  close: () => void
}

// Only pictures that cannot carry a script.
const pictures = /^image\/(png|jpeg|gif|webp)$/
// A zip can grow far beyond its own size. Nothing in a school book needs more than this.
const most = 300 * 1024 * 1024

const damaged = () => Error('This book is damaged or protected, so it cannot be opened here.')
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)]
const text = (node?: Element) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

function resolve(href: string, from: string) {
  const [path, anchor = ''] = href.split('#')
  const base = 'https://book.invalid/' + from
  const url = new URL(path || base, base)
  return url.host === 'book.invalid'
    ? { path: decodeURIComponent(url.pathname.slice(1)), anchor: decodeURIComponent(anchor) }
    : undefined
}

export function openEpub(bytes: Uint8Array): Epub {
  let total = 0
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (x) => (total += x.originalSize) < most })
  } catch {
    throw damaged()
  }
  const read = (path: string, kind: DOMParserSupportedType = 'application/xml') => {
    if (!files[path]) throw damaged()
    const source = new TextDecoder().decode(files[path])
    const page = new DOMParser().parseFromString(source, kind)
    // Many books hold pages that are not quite correct XML. Read those the way a browser would.
    return kind !== 'text/html' && page.getElementsByTagName('parsererror').length
      ? new DOMParser().parseFromString(source, 'text/html')
      : page
  }
  // Encrypted pages cannot be read here. Some books only encrypt their fonts, which are not used.
  const locked = files['META-INF/encryption.xml'] ? read('META-INF/encryption.xml') : undefined
  if (
    locked &&
    all(locked, 'CipherReference').some((x) => /html?$/i.test(x.getAttribute('URI') ?? ''))
  )
    throw damaged()

  const root = all(read('META-INF/container.xml'), 'rootfile')[0]?.getAttribute('full-path')
  if (!root) throw damaged()
  const pack = read(root)
  const items = new Map(
    all(pack, 'item').map((x) => [
      x.getAttribute('id') ?? '',
      {
        path: resolve(x.getAttribute('href') ?? '', root)?.path ?? '',
        kind: x.getAttribute('media-type') ?? '',
        properties: (x.getAttribute('properties') ?? '').split(' '),
      },
    ]),
  )
  const spine = all(pack, 'itemref')
    .filter((x) => x.getAttribute('linear') !== 'no')
    .flatMap((x) => items.get(x.getAttribute('idref') ?? '')?.path ?? [])
    .filter((path) => files[path])
  if (!spine.length) throw damaged()

  const find: Epub['find'] = (href, from) => {
    const at = resolve(href, from)
    const chapter = at ? spine.indexOf(at.path) : -1
    return chapter < 0 ? undefined : { chapter, anchor: at!.anchor }
  }
  const links = new Map<string, string>()
  const kinds = new Map([...items.values()].map((x) => [x.path, x.kind]))
  const show = (path?: string) => {
    if (!path || !files[path] || !pictures.test(kinds.get(path) ?? '')) return
    if (!links.has(path)) {
      const blob = new Blob([files[path] as BlobPart], { type: kinds.get(path) })
      links.set(path, URL.createObjectURL(blob))
    }
    return links.get(path)
  }

  // Newer books have a contents page. Older ones have a separate list.
  function contents(): Contents {
    const all_ = [...items.values()]
    const nav = all_.find((x) => x.properties.includes('nav'))?.path
    const old = all_.find((x) => x.kind === 'application/x-dtbncx+xml')?.path
    const entries: { label: string; href: string; from: string }[] = []
    if (nav && files[nav]) {
      const lists = all(read(nav, 'application/xhtml+xml'), 'nav')
      const list = lists.find((x) => /\btoc\b/.test(x.getAttribute('epub:type') ?? '')) ?? lists[0]
      for (const x of list ? all(list, 'a') : [])
        entries.push({ label: text(x), href: x.getAttribute('href') ?? '', from: nav })
    } else if (old && files[old])
      for (const x of all(read(old), 'navPoint'))
        entries.push({
          label: text(all(x, 'text')[0]),
          href: all(x, 'content')[0]?.getAttribute('src') ?? '',
          from: old,
        })
    return entries.flatMap(({ label, href, from }) => {
      const at = find(href, from)
      return at && label ? [{ label, ...at }] : []
    })
  }

  return {
    title: text(all(pack, 'title')[0]),
    creator: text(all(pack, 'creator')[0]),
    chapters: spine.length,
    contents: contents(),
    open(chapter) {
      const path = spine[chapter]
      const body = all(read(path, 'application/xhtml+xml'), 'body')[0]
      if (!body) throw damaged()
      return { path, body }
    },
    find,
    picture: (href, from) => show(resolve(href, from)?.path),
    cover() {
      const named = all(pack, 'meta').find((x) => x.getAttribute('name') === 'cover')
      const item =
        [...items.values()].find((x) => x.properties.includes('cover-image')) ??
        items.get(named?.getAttribute('content') ?? '')
      return show(item?.path)
    },
    close: () => links.forEach((x) => URL.revokeObjectURL(x)),
  }
}
