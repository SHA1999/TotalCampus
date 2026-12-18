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
