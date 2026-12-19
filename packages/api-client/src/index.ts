export async function request<T>(
  url: string,
  token?: string,
  data?: unknown,
  method?: string,
): Promise<T> {
  const response = await fetch('/api/' + url, {
    method: method ?? (data ? 'POST' : 'GET'),
    cache: 'no-store',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(data ? { 'Content-Type': 'application/json' } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (!response.ok) {
    const info = await response.json().catch(() => null)
    throw Error(info?.message || 'The demo API is unavailable. Check that it is running.')
  }
  return response.json()
}

// Sends a file in parts, so a video does not depend on one long request. Returns the ID of the stored file.
export async function upload(
  file: File,
  token: string,
  id: string,
  progress: (done: number) => void,
  signal: AbortSignal,
) {
  const { size } = await request<{ size: number }>('learning/files', token, {
    id,
    name: file.name.trim().slice(-160),
    bytes: file.size,
  })
  for (let at = 0, part = 0; at < file.size; at += size, part++) {
    for (let attempt = 1; ; attempt++) {
      signal.throwIfAborted()
      const response = await fetch(`/api/learning/files/${id}/parts/${part}`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
        body: file.slice(at, at + size),
        signal,
      }).catch(() => null)
      if (response?.ok) break
      // A refusal is final. A dropped connection or a busy server gets two more tries.
      if (response && response.status < 500) {
        const info = await response.json().catch(() => null)
        throw Error(info?.message || 'This file could not be uploaded.')
      }
      if (attempt === 3) throw Error('The connection dropped. Remove this file and add it again.')
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
    }
    progress(Math.min(1, (at + size) / file.size))
  }
}
