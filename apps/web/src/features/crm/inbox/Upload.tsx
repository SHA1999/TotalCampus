import { useState, useRef } from 'react'
import { Paperclip } from 'lucide-react'
import { type Command } from '@campus/contracts'
import { Send } from '@/features/crm/editor/types'

export function Upload({ lead, call, send }: { lead: string; call?: string; send: Send }) {
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  return (
    <div>
      <input
        hidden
        type="file"
        ref={input}
        aria-label={call ? 'Recording file' : 'Attachment file'}
        accept={call ? '.mp3,.wav' : '.pdf,.png,.jpg,.jpeg,.txt'}
        onChange={async (ev) => {
          const file = ev.target.files?.[0]
          ev.target.value = ''
          if (!file) return
          setError('')
          try {
            if (file.size > 5000000) throw Error('File exceeds 5 MB.')
            const bytes = new Uint8Array(await file.arrayBuffer())
            let raw = ''
            for (let i = 0; i < bytes.length; i += 16384)
              raw += String.fromCharCode(...bytes.subarray(i, i + 16384))
            const kind = (file.type === 'audio/x-wav' ? 'audio/wav' : file.type) as Extract<
              Command,
              { action: 'upload' }
            >['kind']
            await send(
              {
                action: 'upload',
                lead,
                call_id: call || null,
                filename: file.name,
                kind,
                base64: btoa(raw),
              },
              'File saved',
            )
          } catch (err) {
            setError((err as Error).message)
          }
        }}
      />
      <button className="text-action" type="button" onClick={() => input.current?.click()}>
        <Paperclip size={15} />
        {call ? 'Add recording' : 'Attach file'}
      </button>
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
