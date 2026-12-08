import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { StorageProviderName } from '@spotmypic/shared-types';
import type {
  BuildObjectKeyParams,
  IStorageProvider,
  ObjectMetadataInfo,
  SignedUploadTarget,
} from './storage.provider.js';

export interface S3StorageAdapterConfig {
  region: string;
  bucket: string;
  endpoint?: string;
  forcePathStyle?: boolean;
  client?: S3Client;
  presigner?: typeof getSignedUrl;
}

/**
 * AWS S3 storage provider adapter (SDK v3).
 * Configured for Mumbai (`ap-south-1`) or S3-compatible local emulators without activating paid AWS infrastructure.
 */
export class S3StorageProvider implements IStorageProvider {
  readonly name: StorageProviderName = 's3';
  private readonly bucket: string;
  private readonly region: string;
  private readonly client: S3Client;
  private readonly presigner: typeof getSignedUrl;

  constructor(config: S3StorageAdapterConfig) {
    this.bucket = config.bucket;
    this.region = config.region;
    this.presigner = config.presigner ?? getSignedUrl;
    this.client =
      config.client ??
      new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        forcePathStyle: config.forcePathStyle ?? Boolean(config.endpoint),
      });
  }

  async ensureBucketReady(): Promise<void> {
    if (!this.bucket) {
      throw new Error('AWS_S3_BUCKET is not configured');
    }
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  buildObjectKey(parts: BuildObjectKeyParams): string {
    const safeId = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '');
    const studioId = safeId(parts.studioId);
    const eventId = safeId(parts.eventId);
    const objectId = crypto.randomUUID().replace(/-/g, '');
    const ext = parts.extension
      ? `.${parts.extension.replace(/^\.+/, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`
      : '';

    if (parts.category === 'temporary') {
      return `studios/${studioId}/events/${eventId}/temporary/${safeId(parts.jobId || 'tmp')}/${objectId}${ext}`;
    }
    return `studios/${studioId}/events/${eventId}/media/${safeId(parts.mediaId || 'm')}/${parts.category}/${objectId}${ext}`;
  }

  async createUploadSessionUrl(params: {
    key: string;
    uploadId: string;
    studioId: string;
    userId: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<SignedUploadTarget> {
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.contentType,
      ContentLength: params.contentLength,
      ServerSideEncryption: 'AES256',
      Metadata: {
        studioid: params.studioId,
        uploadid: params.uploadId,
      },
    });
    const uploadUrl = await this.presigner(this.client, cmd, {
      expiresIn: params.expiresInSeconds,
    });
    return {
      method: 'PUT',
      uploadUrl,
      headers: {
        'Content-Type': params.contentType,
        'x-amz-server-side-encryption': 'AES256',
      },
    };
  }

  async initiateMultipartUpload(params: {
    key: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }> {
    const out = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: params.key,
        ContentType: params.contentType,
        ServerSideEncryption: 'AES256',
      })
    );
    if (!out.UploadId) {
      throw new Error('S3 CreateMultipartUpload did not return UploadId');
    }
    return { multipartUploadId: out.UploadId };
  }

  async createMultipartPartUploadUrl(params: {
    key: string;
    uploadId: string;
    studioId: string;
    userId: string;
    multipartUploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<{ method: 'PUT'; uploadUrl: string }> {
    const cmd = new UploadPartCommand({
      Bucket: this.bucket,
      Key: params.key,
      UploadId: params.multipartUploadId,
      PartNumber: params.partNumber,
    });
    const uploadUrl = await this.presigner(this.client, cmd, {
      expiresIn: params.expiresInSeconds,
    });
    return { method: 'PUT', uploadUrl };
  }

  async completeMultipartUpload(params: {
    key: string;
    multipartUploadId: string;
    parts: { partNumber: number; etag: string }[];
  }): Promise<{ etag?: string; sizeBytes: number }> {
    const out = await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: params.key,
        UploadId: params.multipartUploadId,
        MultipartUpload: {
          Parts: params.parts
            .slice()
            .sort((a, b) => a.partNumber - b.partNumber)
            .map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
        },
      })
    );
    const meta = await this.headObject(params.key);
    return { etag: out.ETag, sizeBytes: meta.sizeBytes ?? 0 };
  }

  async abortMultipartUpload(params: { key: string; multipartUploadId: string }): Promise<void> {
    await this.client.send(
      new AbortMultipartUploadCommand({
        Bucket: this.bucket,
        Key: params.key,
        UploadId: params.multipartUploadId,
      })
    );
  }

  async headObject(key: string): Promise<ObjectMetadataInfo> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key })
      );
      return {
        exists: true,
        sizeBytes: res.ContentLength ?? 0,
        etag: res.ETag,
        contentType: res.ContentType,
      };
    } catch {
      return { exists: false };
    }
  }

  async computeSha256(key: string): Promise<string> {
    const stream = await this.getObjectStream(key);
    return new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      stream.on('data', (chunk: Buffer) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
  }

  async getObjectStream(key: string, range?: { start: number; end: number }): Promise<Readable> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Range: range ? `bytes=${range.start}-${range.end}` : undefined,
      })
    );
    if (!res.Body) {
      throw new Error('Empty S3 GetObject response body');
    }
    return res.Body as Readable;
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const stream = await this.getObjectStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async putObject(
    key: string,
    data: Buffer,
    options?: { contentType?: string }
  ): Promise<{ key: string; sizeBytes: number; sha256: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: options?.contentType ?? 'application/octet-stream',
        ServerSideEncryption: 'AES256',
      })
    );
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    return { key, sizeBytes: data.byteLength, sha256 };
  }

  async createViewUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    variantType: string;
    disposition?: 'inline' | 'attachment';
    filename?: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string> {
    const safeName = (params.filename || 'media').replace(/["\r\n]/g, '_');
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ResponseContentDisposition: `${params.disposition ?? 'inline'}; filename="${safeName}"`,
      ...(params.contentType ? { ResponseContentType: params.contentType } : {}),
    });
    return this.presigner(this.client, cmd, { expiresIn: params.expiresInSeconds });
  }

  async createDownloadUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    variantType: string;
    filename: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string> {
    return this.createViewUrl({ ...params, disposition: 'attachment' });
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async exists(key: string): Promise<boolean> {
    const info = await this.headObject(key);
    return info.exists;
  }

  async healthCheck(): Promise<{ healthy: boolean; provider: StorageProviderName; details: string }> {
    if (!this.bucket) {
      return {
        healthy: false,
        provider: 's3',
        details: 'S3 bucket not configured',
      };
    }
    try {
      await this.ensureBucketReady();
      return {
        healthy: true,
        provider: 's3',
        details: `S3 adapter connected (${this.region})`,
      };
    } catch (err) {
      return {
        healthy: false,
        provider: 's3',
        details: (err as Error).message,
      };
    }
  }
}
