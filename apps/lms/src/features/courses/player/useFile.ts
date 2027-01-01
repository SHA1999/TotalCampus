import { useEffect, useState } from 'react'
import type { FileAddress } from '@campus/contracts'
import { useQuery } from '@campus/workspace/lib/useQuery'

// The signed address of a stored file, and of the captions of a video. A later answer has new addresses,
// which would restart a video, so the first ones stay.
export function useFile(id: string | null) {
  const { data, error, reload } = useQuery<FileAddress>(id ? 'learning/files/' + id : undefined)
  const [first, setFirst] = useState<FileAddress>()
  useEffect(() => {
    if (data) setFirst((old) => old ?? data)
  }, [data])
  return {
    src: first ? '/api/' + first.path : '',
    captions: first?.captions ? '/api/' + first.captions.path : undefined,
    error,
    reload,
  }
}
