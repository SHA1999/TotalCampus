import { useState } from 'react'
import { Download, Upload } from 'lucide-react'
import dynamic from 'next/dynamic'
import {
  classFromTitle,
  classLabel,
  className,
  type LeadDownload,
  type LeadDownloadRow,
} from '@campus/contracts'
import { Button } from '@campus/ui'
import { request } from '@campus/api-client'
import { saveCsv } from '@campus/workspace/lib/csv'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { useNotice } from '@campus/workspace/features/forms/shared'
import type { RecordsModel } from '@campus/workspace/features/records/useRecords'

const UploadLeads = dynamic(() => import('./UploadLeads').then((m) => m.UploadLeads), {
  loading: LoadingOverlay,
})

const all = (value: string) => (value.startsWith('All ') ? '' : value)

// The filters on screen. The server finds the leads, so this works however many there are.
function filterOf({ current, queued }: RecordsModel): LeadDownload['filter'] {
  const { q, stage, grade, source, owner } = current
  return {
    q,
    stage: all(stage),
    grade: grade === classLabel(null) ? 0 : (classFromTitle(grade) ?? null),
    source: all(source),
    owner: all(owner),
    ready: queued,
  }
}

export function LeadTools({ model, ids }: { model: RecordsModel; ids: string[] }) {
  const { data, token, load, total } = model
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { setNotice, toast } = useNotice()
  const { crmAdmin, profiles } = data.permissions

  async function download() {
    setBusy(true)
    setError('')
    try {
      const rows = await request<LeadDownloadRow[]>('leads/download', token, {
        leads: ids,
        filter: filterOf(model),
      } satisfies LeadDownload)
      saveCsv(data.school + '-leads.csv', [
        [
          'Student',
          'Parent',
          'Mobile',
          'Email',
          'Class',
          'Stage',
          'Source',
          'Campaign',
          'Owner',
          'Created',
          'Follow-up',
          'Note',
        ],
        ...rows.map((r) => [
          r.student,
          r.guardian,
          r.phone,
          r.email,
          r.grade ? className(r.grade) : '',
          r.stage,
          r.source,
          r.campaign,
          r.owner,
          r.created,
          r.followUp ?? '',
          r.note,
        ]),
      ])
      setNotice(rows.length + (rows.length === 1 ? ' lead' : ' leads') + ' downloaded')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {(crmAdmin || profiles.includes('CRM Manager')) && (
        <Button variant="secondary" onClick={() => setUploading(true)}>
          <Upload size={16} />
          Upload leads
        </Button>
      )}
      {crmAdmin && (
        <Button variant="secondary" disabled={busy || !total} onClick={() => void download()}>
          <Download size={16} />
          {ids.length ? `Download ${ids.length} selected` : 'Download'}
        </Button>
      )}
      {error && <div role="alert">{error}</div>}
      {uploading && (
        <UploadLeads
          close={() => setUploading(false)}
          done={(message) => {
            setUploading(false)
            setNotice(message)
            void load()
          }}
          changed={() => void load()}
        />
      )}
      {toast}
    </>
  )
}
