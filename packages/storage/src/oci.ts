import * as common from 'oci-common'
import { models, ObjectStorageClient } from 'oci-objectstorage'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import type { OciConfig } from './config'
import {
  checkKey,
  KeyError,
  signedSeconds,
  StorageError,
  typeHeader,
  type ObjectStorage,
} from './types'

const md5 = (body: Buffer) => createHash('md5').update(body).digest('base64')

// The SDK turns a date header into text in this computer's own time zone but marks it as UTC.
function headerDate(value: unknown) {
  const [year, month, day, hour, minute, second] = String(value).match(/\d+/g)?.map(Number) ?? []
  return new Date(year, month - 1, day, hour, minute, second)
}

// An API key suits a server outside OCI. The other modes take short-lived credentials from the
// compute instance, the function or the Kubernetes service account, so there is no key to store.
async function credentials(config: OciConfig): Promise<common.AuthenticationDetailsProvider> {
  switch (config.auth) {
    case 'api_key':
      return new common.SimpleAuthenticationDetailsProvider(
        config.tenancy,
        config.user,
        config.fingerprint,
        readFileSync(config.privateKeyPath, 'utf8'),
        config.passphrase,
      )
    case 'instance_principal':
      return new common.InstancePrincipalsAuthenticationDetailsProviderBuilder().build()
    case 'resource_principal':
      return common.ResourcePrincipalAuthenticationDetailsProvider.builder()
    case 'workload_identity':
      return new common.OkeWorkloadIdentityAuthenticationDetailsProvider.OkeWorkloadIdentityAuthenticationDetailsProviderBuilder().build()
  }
}

export async function ociStorage(config: OciConfig): Promise<ObjectStorage> {
  const client = new ObjectStorageClient({
    authenticationDetailsProvider: await credentials(config),
  })
  client.regionId = config.region
  if (config.endpoint) client.endpoint = config.endpoint
  const bucket = { namespaceName: config.namespace, bucketName: config.bucket }
  const at = (key: string) => ({ ...bucket, objectName: checkKey(key) })
  async function attempt<T>(op: () => Promise<T>) {
    try {
      return await op()
    } catch (err) {
      if (err instanceof KeyError) throw err
      const { statusCode, serviceCode } = err as { statusCode?: number; serviceCode?: string }
      // A missing bucket is also a 404, but it is a fault in the setup. HEAD answers have no body.
      if (statusCode === 404 && serviceCode !== 'BucketNotFound')
        throw new StorageError('missing', 'The object does not exist.', err)
      throw new StorageError(
        'unavailable',
        `OCI Object Storage request failed: ${serviceCode ?? 'error'} ${statusCode ?? ''}`.trim(),
        err,
      )
    }
  }
  const info = (key: string) =>
    attempt(async () => {
      const found = await client.headObject(at(key))
      return {
        bytes: Number(found.contentLength),
        contentType: found.contentType ?? 'application/octet-stream',
        // The SDK leaves the header prefix on the names it returns.
        metadata: Object.fromEntries(
          Object.entries(found.opcMeta ?? {}).map(([k, v]) => [k.replace(/^opc-meta-/, ''), v]),
        ),
        modified: headerDate(found.lastModified),
      }
    })
  // OCI signs addresses as pre-authenticated requests. Each one belongs to a single object.
  async function signed(
    key: string,
    seconds: number,
    accessType: models.CreatePreauthenticatedRequestDetails.AccessType,
  ) {
    const expires = new Date(Date.now() + signedSeconds(seconds) * 1000)
    const { preauthenticatedRequest: made } = await attempt(() =>
      client.createPreauthenticatedRequest({
        ...bucket,
        createPreauthenticatedRequestDetails: {
          name: 'campus-' + randomUUID(),
          objectName: checkKey(key),
          accessType,
          timeExpires: expires,
        },
      }),
    )
    return { url: made.fullPath || client.endpoint + made.accessUri, expires }
  }
  const { AccessType } = models.CreatePreauthenticatedRequestDetails
  return {
    provider: 'oci',
    async check() {
      try {
        await client.headBucket(bucket)
      } catch (err) {
        throw new StorageError(
          'unavailable',
          `Cannot open the bucket ${config.bucket} in ${config.region}. Check the OCI settings and the IAM policy.`,
          err,
        )
      }
    },
    async upload(key, body, options = {}) {
      const bytes = Buffer.isBuffer(body) ? body.length : options.bytes
      if (bytes === undefined) throw Error('Give the size of a streamed upload.')
      await attempt(() =>
        client.putObject({
          ...at(key),
          putObjectBody: body,
          contentLength: bytes,
          contentType: options.contentType,
          opcMeta: options.metadata,
          contentMD5: Buffer.isBuffer(body) ? md5(body) : undefined,
        }),
      )
    },
    download: (key, range) =>
      attempt(async () => {
        const { value } = await client.getObject({
          ...at(key),
          range: range && new common.Range(range.start, range.end, null),
        })
        return value instanceof Readable
          ? value
          : Readable.fromWeb(value as unknown as ReadableStream)
      }),
    async delete(key) {
      try {
        await attempt(() => client.deleteObject(at(key)))
      } catch (err) {
        if (!(err instanceof StorageError && err.reason === 'missing')) throw err
      }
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
      let start: string | undefined
      do {
        const { listObjects: page } = await attempt(() =>
          client.listObjects({ ...bucket, prefix, start, fields: 'name,size,timeModified' }),
        )
        for (const x of page.objects)
          yield {
            key: x.name,
            bytes: x.size ?? 0,
            modified: new Date(x.timeModified ?? 0),
          }
        start = page.nextStartWith
      } while (start)
    },
    async signedUploadUrl(key, { seconds, contentType }) {
      return {
        ...(await signed(key, seconds, AccessType.ObjectWrite)),
        method: 'PUT',
        headers: typeHeader(contentType),
      }
    },
    async signedDownloadUrl(key, { seconds }) {
      return {
        ...(await signed(key, seconds, AccessType.ObjectRead)),
        method: 'GET',
        headers: {},
      }
    },
    async startMultipart(key, options = {}) {
      const { multipartUpload } = await attempt(() =>
        client.createMultipartUpload({
          ...bucket,
          createMultipartUploadDetails: {
            object: checkKey(key),
            contentType: options.contentType,
            metadata: options.metadata,
          },
        }),
      )
      return multipartUpload.uploadId
    },
    async uploadPart(key, upload, part, body) {
      const sent = await attempt(() =>
        client.uploadPart({
          ...at(key),
          uploadId: upload,
          uploadPartNum: part,
          uploadPartBody: body,
          contentLength: body.length,
          contentMD5: md5(body),
        }),
      )
      return { part, etag: sent.eTag }
    },
    async finishMultipart(key, upload, parts) {
      await attempt(() =>
        client.commitMultipartUpload({
          ...at(key),
          uploadId: upload,
          commitMultipartUploadDetails: {
            partsToCommit: [...parts]
              .sort((a, b) => a.part - b.part)
              .map((x) => ({ partNum: x.part, etag: x.etag })),
          },
        }),
      )
    },
    async cancelMultipart(key, upload) {
      await attempt(() => client.abortMultipartUpload({ ...at(key), uploadId: upload }))
    },
  }
}
