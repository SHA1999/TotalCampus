import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'

// The legacy build also runs in the older browsers that schools have.
GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

// Scanned books need these decoders. The reader asks for them by name, only when a file uses them.
const decoders: Record<string, URL> = {
  'jbig2.wasm': new URL('pdfjs-dist/wasm/jbig2.wasm', import.meta.url),
  'openjpeg.wasm': new URL('pdfjs-dist/wasm/openjpeg.wasm', import.meta.url),
  'qcms_bg.wasm': new URL('pdfjs-dist/wasm/qcms_bg.wasm', import.meta.url),
  'FoxitSymbol.pfb': new URL('pdfjs-dist/standard_fonts/FoxitSymbol.pfb', import.meta.url),
  'FoxitDingbats.pfb': new URL('pdfjs-dist/standard_fonts/FoxitDingbats.pfb', import.meta.url),
}
class Decoders {
  async fetch({ filename }: { filename: string }) {
    const url = decoders[filename]
    const response = url && (await fetch(url))
    if (!response?.ok) throw Error('Missing ' + filename)
    return new Uint8Array(await response.arrayBuffer())
  }
}

// Reads a file by address in pieces, so a long book opens before all of it has arrived.
export const openPdf = (source: { url: string } | { data: ArrayBuffer }) =>
  getDocument({
    ...source,
    BinaryDataFactory: Decoders,
    useWorkerFetch: false,
    disableStream: true,
    disableAutoFetch: true,
    rangeChunkSize: 512 * 1024,
  })
export type Pdf = Awaited<ReturnType<typeof openPdf>['promise']>
export type PdfPage = Awaited<ReturnType<Pdf['getPage']>>

// Draws one page on a new canvas, `width` CSS pixels wide.
export function drawPage(page: PdfPage, width: number, density = 1) {
  const usual = page.getViewport({ scale: 1 })
  // Phones refuse a canvas that is too large.
  const most = Math.sqrt(16_000_000 / ((usual.height / usual.width) * width * width))
  const viewport = page.getViewport({ scale: (width * Math.min(density, most)) / usual.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  return { canvas, task: page.render({ canvas, viewport }) }
}
