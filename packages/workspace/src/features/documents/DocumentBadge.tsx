import type { DocumentStatus } from '@campus/contracts'

type Look = [text: string, tone: string]
const staff: Record<DocumentStatus, Look> = {
  Submitted: ['Waiting for verification', 's2'],
  Verified: ['Verified', 's4'],
  'Correction requested': ['Correction asked', 's2'],
  Rejected: ['Rejected', 's3'],
  Superseded: ['Replaced', 's0'],
}
const family: Record<DocumentStatus, Look> = {
  ...staff,
  'Correction requested': ['Needs a new file', 's3'],
  Rejected: ['Not accepted', 's3'],
}

// Where one document of an admission stands. Families read it in their own words, and a file on a
// form they have not sent yet is only uploaded.
export function DocumentBadge({
  status,
  mandatory,
  reader = 'staff',
  sent = true,
}: {
  status?: DocumentStatus
  mandatory: boolean
  reader?: 'staff' | 'family'
  sent?: boolean
}) {
  const [text, tone]: Look = !status
    ? ['Not added', mandatory ? 's3' : 's0']
    : status === 'Submitted' && !sent
      ? ['Uploaded', 's1']
      : (reader === 'family' ? family : staff)[status]
  return (
    <span className={'badge ' + tone}>
      <i />
      {text}
    </span>
  )
}
