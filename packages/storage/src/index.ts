import type { StorageConfig } from './config'
import type { ObjectStorage } from './types'

export * from './types'
export * from './config'

// Loads only the chosen provider, so its SDK is the only one in memory. To add another kind of
// store, write an adapter for ObjectStorage, add its settings to config.ts and a case here.
export async function openStorage(config: StorageConfig): Promise<ObjectStorage> {
  switch (config.provider) {
    case 'r2':
    case 's3':
      return (await import('./s3.js')).s3Storage(config)
    case 'oci':
      return (await import('./oci.js')).ociStorage(config)
    case 'filesystem':
      return (await import('./filesystem.js')).filesystemStorage(config)
  }
}
