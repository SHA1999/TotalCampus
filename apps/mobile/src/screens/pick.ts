import { getDocumentAsync } from 'expo-document-picker'
import { File } from 'expo-file-system'
import { fileTypes } from '@campus/contracts'
import type { Source } from '@campus/api-client'
import { installed } from '../theme'

// Asks the person for files. A phone's file is read one part at a time, so a long video fits in memory.
export async function pickFiles(): Promise<Source[]> {
  const result = await getDocumentAsync({ multiple: true, copyToCacheDirectory: installed })
  if (result.canceled) return []
  return result.assets.map(({ file, uri, name, size }) => {
    if (file) return file
    const kept = new File(uri)
    return {
      name,
      size: size ?? kept.size ?? 0,
      slice: async (from: number, to: number) => {
        const handle = kept.open()
        try {
          handle.offset = from
          return await handle.readBytes(to - from)
        } finally {
          handle.close()
        }
      },
    }
  })
}
// Phones do not filter their file list by ending, so the wrong kind is refused here.
export const allowed = (name: string) =>
  (name.split('.').pop() ?? '').toLowerCase() in (fileTypes as Record<string, unknown>)
