'use client'
import type { ReactNode } from 'react'
import { Download } from 'lucide-react'
import type { FeePaperKind } from '@campus/contracts'
import { Working } from '@campus/ui'
import { useFeePaper } from './useFeePaper'

export function PaperButton({
  kind,
  id,
  name,
  children,
}: {
  kind: FeePaperKind
  // The ID of the bill, or of the payment that the receipt is for.
  id: string
  // Tells this file from others on the page, for screen readers.
  name: string
  children?: ReactNode
}) {
  const { download, working, problem } = useFeePaper()
  return (
    <>
      <button
        type="button"
        className="text-action"
        aria-label={`Download ${kind} ${name}`}
        disabled={!!working}
        onClick={() => void download(kind, id)}
      >
        {working ? (
          <Working>Preparing…</Working>
        ) : (
          <>
            <Download size={13} aria-hidden /> {children ?? `Download ${kind}`}
          </>
        )}
      </button>
      {problem && <span role="alert">{problem}</span>}
    </>
  )
}
