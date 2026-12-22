import { createElement, type ReactNode } from 'react'
import type { Chapter, Epub } from './epub'

// A book is somebody else's web page, so only these tags are kept, without their attributes. Scripts,
// styles, forms and frames never reach our page.
const kept = new Set(
  (
    'p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd em strong b i u s small sub sup blockquote q cite pre code ' +
    'table caption thead tbody tfoot tr th td figure figcaption div span section article aside'
  ).split(' '),
)
const single = new Set(['br', 'hr'])
const dropped = new Set(
  'script style head title link meta iframe object embed form input button textarea select template audio video math'.split(
    ' ',
  ),
)
// React does not allow loose spaces inside these.
const strict = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr'])

export const anchorId = (name: string) => 'book-' + name

export function BookText({
  book,
  chapter: { path, body },
  go,
}: {
  book: Epub
  chapter: Chapter
  go: (chapter: number, anchor: string) => void
}) {
  function show(node: Node, key: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    if (!(node instanceof Element)) return null
    const tag = node.localName.toLowerCase()
    if (dropped.has(tag)) return null
    const id = node.getAttribute('id') ?? node.getAttribute('name')
    const common = {
      key,
      ...(id ? { id: anchorId(id) } : {}),
      ...(node.getAttribute('lang') ? { lang: node.getAttribute('lang')! } : {}),
      ...(node.getAttribute('dir') === 'rtl' ? { dir: 'rtl' } : {}),
    }
    if (single.has(tag)) return createElement(tag, common)
    // Covers often sit in a drawing.
    if (tag === 'img' || tag === 'image') {
      const href =
        node.getAttribute('src') ??
        node.getAttribute('href') ??
        node.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      const src = href ? book.picture(href, path) : undefined
      return src && <img {...common} key={key} src={src} alt={node.getAttribute('alt') ?? ''} />
    }
    const children = [...node.childNodes]
      .filter((x) => !strict.has(tag) || x.nodeType !== Node.TEXT_NODE)
      .map(show)
    if (tag === 'a') {
      const href = node.getAttribute('href') ?? ''
      if (/^https?:\/\//i.test(href))
        return (
          <a {...common} key={key} href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        )
      const at = href ? book.find(href, path) : undefined
      return at ? (
        <button {...common} key={key} type="button" onClick={() => go(at.chapter, at.anchor)}>
          {children}
        </button>
      ) : (
        <span {...common} key={key}>
          {children}
        </span>
      )
    }
    if (!kept.has(tag))
      return (
        <span {...common} key={key}>
          {children}
        </span>
      )
    const spans = ['colspan', 'rowspan'].flatMap((name) => {
      const value = Number(node.getAttribute(name))
      return value > 1 && value < 100 ? [[name === 'colspan' ? 'colSpan' : 'rowSpan', value]] : []
    })
    return createElement(tag, { ...common, ...Object.fromEntries(spans) }, children)
  }
  return <>{[...body.childNodes].map(show)}</>
}
