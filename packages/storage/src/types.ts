import type { Readable } from 'node:stream'

export type ObjectInfo = {
  bytes: number
  contentType: string
  metadata: Record<string, string>
  modified: Date
}
export type UploadOptions = {
  contentType?: string
  metadata?: Record<string, string>
  // Required for a stream, so a provider never has to hold the whole file to learn its size.
  bytes?: number
}
export type ByteRange = { start: number; end: number }
export type SignedUrl = {
  url: string
  method: 'GET' | 'PUT'
  // The client must send exactly these headers with the request.
  headers: Record<string, string>
  expires: Date
}
// The headers a signed upload must carry.
export const typeHeader = (contentType?: string): Record<string, string> =>
  contentType ? { 'Content-Type': contentType } : {}
export type UploadedPart = { part: number; etag: string }

// Everything the platform needs from an object store. Business modules depend on this type only.
// Keys are made of segments of letters, digits, dots, dashes and underscores, joined by slashes.
export interface ObjectStorage {
  readonly provider: string
  // Fails when the bucket is missing or the credentials are refused. Called once at startup.
  check(): Promise<void>
  upload(key: string, body: Buffer | Readable, options?: UploadOptions): Promise<void>
  download(key: string, range?: ByteRange): Promise<Readable>
  // Deleting an object that is not there is not an error, so a retry is always safe.
  delete(key: string): Promise<void>
  exists(key: string): Promise<boolean>
  info(key: string): Promise<ObjectInfo>
  list(prefix: string): AsyncIterable<{ key: string; bytes: number; modified: Date }>
  // Anyone holding the address can use it until it expires. Check permission before issuing one.
  signedUploadUrl(
    key: string,
    options: { seconds: number; contentType?: string },
  ): Promise<SignedUrl>
  signedDownloadUrl(key: string, options: { seconds: number }): Promise<SignedUrl>
  // For large files. Parts count from 1, and every part but the last is at least 5 MiB.
  startMultipart(key: string, options?: Omit<UploadOptions, 'bytes'>): Promise<string>
  uploadPart(key: string, upload: string, part: number, body: Buffer): Promise<UploadedPart>
  finishMultipart(key: string, upload: string, parts: UploadedPart[]): Promise<void>
  cancelMultipart(key: string, upload: string): Promise<void>
}

export class StorageError extends Error {
  constructor(
    public reason: 'missing' | 'unavailable',
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause })
    this.name = 'StorageError'
  }
}

export class KeyError extends Error {}
export function checkKey(key: string) {
  if (key.length > 900 || !/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(key))
    throw new KeyError('Invalid object key.')
  return key
}
export const signedSeconds = (seconds: number) => {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 604800)
    throw Error('A signed address lasts between one second and seven days.')
  return seconds
}
// Collects a small object. Use the stream itself for anything large.
export async function readAll(body: Readable) {
  const chunks: Buffer[] = []
  for await (const chunk of body) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}
