import { useEffect, useRef, type RefObject } from 'react'

const site = 'https://www.youtube-nocookie.com'
export const youtubeSrc = (id: string, start: number) =>
  `${site}/embed/${id}?` +
  new URLSearchParams({
    enablejsapi: '1',
    rel: '0',
    playsinline: '1',
    origin: location.origin,
    ...(start > 0 ? { start: String(start) } : {}),
  })

type Report = { time?: number; duration?: number; ended?: boolean }
// Talks to YouTube's player with messages, as its own script does, so no outside script runs here.
export function useYoutube(frame: RefObject<HTMLIFrameElement | null>, on: (x: Report) => void) {
  const latest = useRef(on)
  latest.current = on
  const send = (message: object) =>
    frame.current?.contentWindow?.postMessage(JSON.stringify(message), site)
  const run = (func: string, ...args: unknown[]) => send({ event: 'command', func, args })
  const heard = useRef(false)
  useEffect(() => {
    // The player answers only after it has loaded, so ask until it does.
    const timer = setInterval(() => {
      if (heard.current) clearInterval(timer)
      else send({ event: 'listening', id: 1, channel: 'widget' })
    }, 500)
    const listen = (event: MessageEvent) => {
      if (event.origin !== site || event.source !== frame.current?.contentWindow) return
      let data: { info?: { currentTime?: number; duration?: number; playerState?: number } }
      try {
        data = JSON.parse(String(event.data))
      } catch {
        return
      }
      heard.current = true
      const info = data.info
      if (!info || typeof info !== 'object') return
      latest.current({
        time: info.currentTime,
        duration: info.duration,
        ended: info.playerState === 0,
      })
    }
    window.addEventListener('message', listen)
    return () => {
      clearInterval(timer)
      window.removeEventListener('message', listen)
    }
  }, [])
  return {
    play: () => run('playVideo'),
    pause: () => run('pauseVideo'),
    seek: (seconds: number) => run('seekTo', seconds, true),
  }
}
