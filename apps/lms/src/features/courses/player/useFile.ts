import { useEffect, useState } from 'react'
import { useQuery } from '@campus/workspace/lib/useQuery'

// The signed address of a stored file. A later answer has a new address, which would restart a video,
// so the first one stays.
export function useFile(id: string | null) {
  const { data, error, reload } = useQueryFile(id)
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (data) setSrc((old) => old || '/api/' + data.path)
  }, [data])
  return { src, error, reload }
}
const useQueryFile = (id: string | null) =>
  useQuery<{ path: string }>(id ? 'learning/files/' + id : undefined)
