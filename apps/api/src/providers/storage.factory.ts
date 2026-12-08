import type { ApiEnvConfig } from '@spotmypic/configuration';
import { LocalStorageProvider, type IStorageProvider } from './storage.provider.js';
import { S3StorageProvider } from './s3.storage.provider.js';

export function createStorageProvider(env: ApiEnvConfig): IStorageProvider {
  if (env.STORAGE_PROVIDER === 's3') {
    return new S3StorageProvider({
      region: env.AWS_REGION,
      bucket: env.AWS_S3_BUCKET || '',
      endpoint: env.AWS_S3_ENDPOINT,
      forcePathStyle: env.AWS_S3_FORCE_PATH_STYLE,
    });
  }
  return new LocalStorageProvider(env.LOCAL_STORAGE_ROOT, env.JWT_ACCESS_SECRET);
}
