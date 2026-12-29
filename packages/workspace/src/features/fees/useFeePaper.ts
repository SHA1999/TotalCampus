'use client'
import { useState } from 'react'
import type { FeePaperKind } from '@campus/contracts'
import { apiUrl, openOutside, request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { useWork } from '../../lib/useWork'

// Downloads a bill or a receipt as a PDF. `working` holds the ID of the one on its way.
export function useFeePaper() {
  const { token } = useWorkspace()
  const { working, run } = useWork()
  const [problem, setProblem] = useState('')
  const download = (kind: FeePaperKind, id: string) =>
    run(id, async () => {
      setProblem('')
      try {
        const { path } = await request<{ path: string }>(`fee-papers/${kind}/${id}`, token)
        const outside = openOutside()
        // The phone app hands the file to the phone's own browser, which saves it.
        if (outside) return outside(apiUrl(path, token))
        const link = document.createElement('a')
        link.href = apiUrl(path, token)
        link.download = ''
        link.click()
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  return { download, working, problem }
}
