import { useEffect, useState } from 'react'
import { Square, Volume2 } from 'lucide-react'

// Reads the lesson aloud with the voice of the browser. Nothing leaves the computer for this.
export function Listen({ text }: { text: string }) {
  const [ready, setReady] = useState(false)
  const [on, setOn] = useState(false)
  useEffect(() => {
    setReady('speechSynthesis' in window)
    return () => window.speechSynthesis?.cancel()
  }, [])
  if (!ready || !text.trim()) return null
  function toggle() {
    window.speechSynthesis.cancel()
    if (on) return setOn(false)
    // Browsers stop a long reading, so each paragraph is its own.
    const parts = text.split(/\n+/).filter((x) => x.trim())
    parts.forEach((x, i) => {
      const speech = new SpeechSynthesisUtterance(x)
      speech.lang = 'en-IN'
      speech.onerror = () => setOn(false)
      if (i === parts.length - 1) speech.onend = () => setOn(false)
      window.speechSynthesis.speak(speech)
    })
    setOn(true)
  }
  return (
    <button type="button" className="lms-listen" onClick={toggle}>
      {on ? <Square size={14} aria-hidden /> : <Volume2 size={16} aria-hidden />}
      {on ? 'Stop reading' : 'Listen'}
    </button>
  )
}
