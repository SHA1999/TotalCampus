import { useEffect, useRef } from 'react'
import { fromMap, type MapHandle, type MapProps } from './map'

// The website shows the map page in a frame.
export function MapView({ message, told, ref }: MapProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const latest = useRef({ message, told })
  latest.current = { message, told }
  const post = (next: unknown) =>
    frame.current?.contentWindow?.postMessage(next, window.location.origin)
  if (ref)
    (ref as { current: MapHandle | null }).current = { center: () => post({ type: 'center' }) }
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const heard = fromMap(event.data)
      if (heard?.type === 'ready') {
        ready.current = true
        post(latest.current.message)
      } else if (heard) latest.current.told(heard.type)
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])
  useEffect(() => {
    if (ready.current) post(message)
  }, [message])
  return (
    <iframe
      ref={frame}
      src="/m/map/index.html"
      title="Map of the bus"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
    />
  )
}
