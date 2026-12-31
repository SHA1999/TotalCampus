import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { Readable } from 'node:stream'
import type { S3Config } from './config'
import {
  checkKey,
  KeyError,
  signedSeconds,
  StorageError,
  typeHeader,
  type ObjectStorage,
} from './types'

// Cloudflare R2, and every other store that speaks the S3 protocol.
export function s3Storage(config: S3Config): ObjectStorage {
  const name = config.provider === 'r2' ? 'Cloudflare R2' : 'The S3 store'
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    // R2 does not know every checksum that the SDK would add by itself. The files carry their own check,
    // because the app seals them before they get here.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: { connectionTimeout: 5000, requestTimeout: 60000 },
  })
  const Bucket = config.bucket
  const at = (key: string) => ({ Bucket, Key: checkKey(key) })
  async function attempt<T>(op: () => Promise<T>) {
    try {
      return await op()
    } catch (err) {
      if (err instanceof KeyError) throw err
      const { name: code, $metadata } = err as {
        name?: string
        $metadata?: { httpStatusCode?: number }
      }
      if (code === 'NoSuchKey' || code === 'NotFound')
        throw new StorageError('missing', 'The object does not exist.', err)
      throw new StorageError(
        'unavailable',
        `${name} refused a request: ${code ?? 'error'} ${$metadata?.httpStatusCode ?? ''}`.trim(),
        err,
      )
    }
  }
  const info = (key: string) =>
    attempt(async () => {
      const found = await client.send(new HeadObjectCommand(at(key)))
      return {
        bytes: found.ContentLength ?? 0,
        contentType: found.ContentType ?? 'application/octet-stream',
        metadata: found.Metadata ?? {},
        modified: found.LastModified ?? new Date(0),
      }
    })
  return {
    provider: config.provider,
    async check() {
      try {
        // Listing needs the same right that the app needs later, so a key that only sees the bucket fails here.
        await client.send(new ListObjectsV2Command({ Bucket, MaxKeys: 1 }))
      } catch (err) {
        throw new StorageError(
          'unavailable',
          `Cannot open the bucket ${Bucket} at ${config.endpoint}. Check the address, the bucket and its key.`,
          err,
        )
      }
    },
    async upload(key, body, options = {}) {
      const bytes = Buffer.isBuffer(body) ? body.length : options.bytes
      if (bytes === undefined) throw Error('Give the size of a streamed upload.')
      await attempt(() =>
        client.send(
          new PutObjectCommand({
            ...at(key),
            Body: body,
            ContentLength: bytes,
            ContentType: options.contentType,
            Metadata: options.metadata,
          }),
        ),
      )
    },
    download: (key, range) =>
      attempt(async () => {
        const found = await client.send(
          new GetObjectCommand({
            ...at(key),
            Range: range && `bytes=${range.start}-${range.end}`,
          }),
        )
        return found.Body as Readable
      }),
    async delete(key) {
      await attempt(() => client.send(new DeleteObjectCommand(at(key))))
    },
    exists: (key) =>
      info(key).then(
        () => true,
        (err) => {
          if (err instanceof StorageError && err.reason === 'missing') return false
          throw err
        },
      ),
    info,
    async *list(prefix) {
      let next: string | undefined
      do {
        const page = await attempt(() =>
          client.send(
            new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: next }),
          ),
        )
        for (const x of page.Contents ?? [])
          yield { key: x.Key!, bytes: x.Size ?? 0, modified: x.LastModified ?? new Date(0) }
        next = page.NextContinuationToken
      } while (next)
    },
    async signedUploadUrl(key, { seconds, contentType }) {
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({ ...at(key), ContentType: contentType }),
        {
          expiresIn: signedSeconds(seconds),
          signableHeaders: new Set(contentType ? ['host', 'content-type'] : ['host']),
        },
      )
      return {
        url,
        method: 'PUT',
        headers: typeHeader(contentType),
        expires: new Date(Date.now() + seconds * 1000),
      }
    },
    async signedDownloadUrl(key, { seconds }) {
      const url = await getSignedUrl(client, new GetObjectCommand(at(key)), {
        expiresIn: signedSeconds(seconds),
      })
      return { url, method: 'GET', headers: {}, expires: new Date(Date.now() + seconds * 1000) }
    },
    async startMultipart(key, options = {}) {
      const started = await attempt(() =>
        client.send(
          new CreateMultipartUploadCommand({
            ...at(key),
            ContentType: options.contentType,
            Metadata: options.metadata,
          }),
        ),
      )
      return started.UploadId!
    },
    async uploadPart(key, upload, part, body) {
      const sent = await attempt(() =>
        client.send(
          new UploadPartCommand({ ...at(key), UploadId: upload, PartNumber: part, Body: body }),
        ),
      )
      return { part, etag: sent.ETag! }
    },
    async finishMultipart(key, upload, parts) {
      const Parts = [...parts]
        .sort((a, b) => a.part - b.part)
        .map((x) => ({ PartNumber: x.part, ETag: x.etag }))
      await attempt(() =>
        client.send(
          new CompleteMultipartUploadCommand({
            ...at(key),
            UploadId: upload,
            MultipartUpload: { Parts },
          }),
        ),
      )
    },
    async cancelMultipart(key, upload) {
      await attempt(() =>
        client.send(new AbortMultipartUploadCommand({ ...at(key), UploadId: upload })),
      )
    },
  }
}
