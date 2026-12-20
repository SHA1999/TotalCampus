import type { StorageConfig } from './config'
import type { ObjectStorage } from './types'

export * from './types'
export * from './config'

// Loads only the chosen provider, so its SDK is the only one in memory. To add AWS S3 or another
// store, write an adapter for ObjectStorage, add its settings to config.ts and a case here.
export async function openStorage(config: StorageConfig): Promise<ObjectStorage> {
  switch (config.provider) {
    case 'minio':
      return (await import('./minio.js')).minioStorage(config)
    case 'oci':
      return (await import('./oci.js')).ociStorage(config)
    case 'filesystem':
      return (await import('./filesystem.js')).filesystemStorage(config)
  }
}
