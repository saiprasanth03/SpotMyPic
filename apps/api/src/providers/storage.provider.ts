import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import jwt from 'jsonwebtoken';
import type { StorageProviderName } from '@spotmypic/shared-types';

export type StorageObjectCategory =
  | 'source'
  | 'preview'
  | 'thumbnail'
  | 'video-poster'
  | 'video-proxy'
  | 'temporary';

export interface BuildObjectKeyParams {
  studioId: string;
  eventId: string;
  mediaId?: string;
  jobId?: string;
  category: StorageObjectCategory;
  extension?: string;
}

export interface ObjectMetadataInfo {
  exists: boolean;
  sizeBytes?: number;
  etag?: string;
  contentType?: string;
}

export interface SignedUploadTarget {
  method: 'PUT';
  uploadUrl: string;
  headers: Record<string, string>;
}

export interface IStorageProvider {
  readonly name: StorageProviderName;
  ensureBucketReady(): Promise<void>;
  buildObjectKey(parts: BuildObjectKeyParams): string;
  createUploadSessionUrl(params: {
    key: string;
    uploadId: string;
    studioId: string;
    userId: string;
    contentType: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<SignedUploadTarget>;
  initiateMultipartUpload(params: {
    key: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }>;
  createMultipartPartUploadUrl(params: {
    key: string;
    uploadId: string;
    studioId: string;
    userId: string;
    multipartUploadId: string;
    partNumber: number;
    expiresInSeconds: number;
  }): Promise<{ method: 'PUT'; uploadUrl: string }>;
  completeMultipartUpload(params: {
    key: string;
    multipartUploadId: string;
    parts: { partNumber: number; etag: string }[];
  }): Promise<{ etag?: string; sizeBytes: number }>;
  abortMultipartUpload(params: { key: string; multipartUploadId: string }): Promise<void>;
  headObject(key: string): Promise<ObjectMetadataInfo>;
  computeSha256(key: string): Promise<string>;
  getObjectStream(key: string, range?: { start: number; end: number }): Promise<Readable>;
  getObjectBuffer(key: string): Promise<Buffer>;
  putObject(
    key: string,
    data: Buffer,
    options?: { contentType?: string; allowOverwrite?: boolean }
  ): Promise<{ key: string; sizeBytes: number; sha256: string }>;
  createViewUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    userId?: string;
    variantType: string;
    disposition?: 'inline' | 'attachment';
    filename?: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string>;
  createDownloadUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    userId?: string;
    variantType: string;
    filename: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  healthCheck(): Promise<{ healthy: boolean; provider: StorageProviderName; details: string }>;
}

export interface LocalStorageTokenPayload {
  action: 'upload' | 'part' | 'stream';
  key: string;
  studioId: string;
  userId?: string;
  uploadId?: string;
  partNumber?: number;
  mediaId?: string;
  variantType?: string;
  disposition?: 'inline' | 'attachment';
  filename?: string;
  contentType?: string;
  exp: number;
}

export function signLocalStorageToken(
  payload: Omit<LocalStorageTokenPayload, 'exp'>,
  secret: string,
  expiresInSeconds: number
): string {
  return jwt.sign(payload, secret, { expiresIn: expiresInSeconds, algorithm: 'HS256' });
}

export function verifyLocalStorageToken(token: string, secret: string): LocalStorageTokenPayload {
  return jwt.verify(token, secret, { algorithms: ['HS256'] }) as LocalStorageTokenPayload;
}

/**
 * Local filesystem emulator for zero-cost development under `.local-storage/media/`.
 * Prevents directory traversal, absolute path injection, symlink/junction escapes, and source overwrites.
 */
export class LocalStorageProvider implements IStorageProvider {
  readonly name = 'local' as const;
  private readonly rootDir: string;
  private readonly signingSecret: string;

  constructor(storageRootDir: string, signingSecret = 'local_dev_storage_secret') {
    const base = path.resolve(storageRootDir);
    this.rootDir = path.join(base, 'media');
    this.signingSecret = signingSecret;
  }

  async ensureBucketReady(): Promise<void> {
    await fs.mkdir(this.rootDir, { recursive: true });
    await fs.mkdir(path.join(this.rootDir, '.tmp'), { recursive: true });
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
      const jobId = safeId(parts.jobId || 'tmp');
      return `studios/${studioId}/events/${eventId}/temporary/${jobId}/${objectId}${ext}`;
    }

    const mediaId = safeId(parts.mediaId || crypto.randomUUID().slice(0, 12));
    return `studios/${studioId}/events/${eventId}/media/${mediaId}/${parts.category}/${objectId}${ext}`;
  }

  /**
   * Resolves a key safely inside `rootDir` while blocking traversal, symlinks, and Windows junctions.
   */
  resolveSafePath(rawKey: string, allowTmp = false): string {
    if (!rawKey || rawKey.includes('\0') || rawKey.includes('\\')) {
      throw new Error('Invalid storage object key characters');
    }
    if (path.posix.isAbsolute(rawKey) || /^[a-zA-Z]:/.test(rawKey)) {
      throw new Error('Absolute path injection in storage key rejected');
    }

    const segments = rawKey.split('/');
    if (
      segments.length === 0 ||
      segments.some((seg) => !seg || seg === '.' || seg === '..')
    ) {
      throw new Error('Directory traversal segment rejected');
    }
    if (!allowTmp && segments[0] === '.tmp') {
      throw new Error('Direct access to internal temporary folder rejected');
    }

    const resolvedRoot = fsSync.existsSync(this.rootDir)
      ? fsSync.realpathSync(this.rootDir)
      : path.resolve(this.rootDir);

    const target = path.resolve(resolvedRoot, ...segments);
    if (!target.startsWith(resolvedRoot + path.sep)) {
      throw new Error('Storage key escaped configured root directory');
    }

    // Walk every existing prefix to prevent symlink or Windows directory junction escapes
    let cursor = resolvedRoot;
    for (const seg of segments) {
      cursor = path.join(cursor, seg);
      if (!fsSync.existsSync(cursor)) {
        break;
      }
      const stat = fsSync.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error('Symbolic link or Windows junction inside storage root rejected');
      }
      const realCursor = fsSync.realpathSync(cursor);
      if (!realCursor.startsWith(resolvedRoot + path.sep) && realCursor !== resolvedRoot) {
        throw new Error('Symlink realpath escape rejected');
      }
    }

    return target;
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
    this.resolveSafePath(params.key);
    const token = signLocalStorageToken(
      {
        action: 'upload',
        key: params.key,
        studioId: params.studioId,
        uploadId: params.uploadId,
        contentType: params.contentType,
      },
      this.signingSecret,
      params.expiresInSeconds
    );
    return {
      method: 'PUT',
      uploadUrl: `/api/v1/uploads/${encodeURIComponent(params.uploadId)}/local-binary?token=${encodeURIComponent(token)}`,
      headers: {
        'Content-Type': params.contentType,
      },
    };
  }

  async initiateMultipartUpload(params: {
    key: string;
    contentType: string;
  }): Promise<{ multipartUploadId: string }> {
    this.resolveSafePath(params.key);
    await this.ensureBucketReady();
    const multipartUploadId = `local-mp-${crypto.randomUUID()}`;
    const partDir = path.join(this.rootDir, '.tmp', multipartUploadId);
    await fs.mkdir(partDir, { recursive: true });
    return { multipartUploadId };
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
    this.resolveSafePath(params.key);
    const token = signLocalStorageToken(
      {
        action: 'part',
        key: params.key,
        studioId: params.studioId,
        uploadId: params.uploadId,
        partNumber: params.partNumber,
      },
      this.signingSecret,
      params.expiresInSeconds
    );
    return {
      method: 'PUT',
      uploadUrl: `/api/v1/uploads/${encodeURIComponent(params.uploadId)}/parts?partNumber=${params.partNumber}&token=${encodeURIComponent(token)}`,
    };
  }

  async writeMultipartPart(
    multipartUploadId: string,
    partNumber: number,
    data: Buffer
  ): Promise<{ etag: string; sizeBytes: number }> {
    const safeMpId = multipartUploadId.replace(/[^a-zA-Z0-9_-]/g, '');
    const partDir = path.join(this.rootDir, '.tmp', safeMpId);
    await fs.mkdir(partDir, { recursive: true });
    const partPath = path.join(partDir, `part-${partNumber}`);
    await fs.writeFile(partPath, data);
    const etag = crypto.createHash('md5').update(data).digest('hex');
    return { etag, sizeBytes: data.byteLength };
  }

  async completeMultipartUpload(params: {
    key: string;
    multipartUploadId: string;
    parts: { partNumber: number; etag: string }[];
  }): Promise<{ etag?: string; sizeBytes: number }> {
    const target = this.resolveSafePath(params.key);
    if (fsSync.existsSync(target)) {
      throw new Error('Destination media object already exists; overwrite forbidden');
    }
    const safeMpId = params.multipartUploadId.replace(/[^a-zA-Z0-9_-]/g, '');
    const partDir = path.join(this.rootDir, '.tmp', safeMpId);
    const sorted = [...params.parts].sort((a, b) => a.partNumber - b.partNumber);
    const stagedTmp = path.join(this.rootDir, '.tmp', `stage-${crypto.randomUUID()}`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.mkdir(path.dirname(stagedTmp), { recursive: true });

    const outHandle = await fs.open(stagedTmp, 'w');
    let total = 0;
    try {
      for (const part of sorted) {
        const chunk = await fs.readFile(path.join(partDir, `part-${part.partNumber}`));
        await outHandle.write(chunk);
        total += chunk.byteLength;
      }
    } finally {
      await outHandle.close();
    }

    await fs.rename(stagedTmp, target);
    await fs.rm(partDir, { recursive: true, force: true });
    return { etag: crypto.createHash('md5').update(`${params.multipartUploadId}:${total}`).digest('hex'), sizeBytes: total };
  }

  async abortMultipartUpload(params: { key: string; multipartUploadId: string }): Promise<void> {
    const safeMpId = params.multipartUploadId.replace(/[^a-zA-Z0-9_-]/g, '');
    const partDir = path.join(this.rootDir, '.tmp', safeMpId);
    await fs.rm(partDir, { recursive: true, force: true });
  }

  async headObject(key: string): Promise<ObjectMetadataInfo> {
    const target = this.resolveSafePath(key);
    try {
      const st = await fs.stat(target);
      return {
        exists: st.isFile(),
        sizeBytes: st.size,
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
    const target = this.resolveSafePath(key);
    if (!fsSync.existsSync(target)) {
      throw new Error('Storage object not found');
    }
    return fsSync.createReadStream(target, range ? { start: range.start, end: range.end } : undefined);
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const target = this.resolveSafePath(key);
    return fs.readFile(target);
  }

  async putObject(
    key: string,
    data: Buffer,
    options?: { contentType?: string; allowOverwrite?: boolean }
  ): Promise<{ key: string; sizeBytes: number; sha256: string }> {
    await this.ensureBucketReady();
    const target = this.resolveSafePath(key);
    if (!options?.allowOverwrite && fsSync.existsSync(target)) {
      throw new Error('Storage object already exists; accidental overwrite rejected');
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    const stagePath = path.join(this.rootDir, '.tmp', `write-${crypto.randomUUID()}`);
    await fs.writeFile(stagePath, data);
    await fs.rename(stagePath, target);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    return { key, sizeBytes: data.byteLength, sha256 };
  }

  async createViewUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    userId?: string;
    variantType: string;
    disposition?: 'inline' | 'attachment';
    filename?: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string> {
    this.resolveSafePath(params.key);
    const token = signLocalStorageToken(
      {
        action: 'stream',
        key: params.key,
        studioId: params.studioId,
        userId: params.userId,
        mediaId: params.mediaId,
        variantType: params.variantType,
        disposition: params.disposition ?? 'inline',
        filename: params.filename,
        contentType: params.contentType,
      },
      this.signingSecret,
      params.expiresInSeconds
    );
    return `/api/v1/media/${encodeURIComponent(params.mediaId)}/local-stream?token=${encodeURIComponent(token)}`;
  }

  async createDownloadUrl(params: {
    key: string;
    mediaId: string;
    studioId: string;
    userId?: string;
    variantType: string;
    filename: string;
    contentType?: string;
    expiresInSeconds: number;
  }): Promise<string> {
    return this.createViewUrl({
      ...params,
      disposition: 'attachment',
    });
  }

  async deleteObject(key: string): Promise<void> {
    const target = this.resolveSafePath(key);
    await fs.rm(target, { force: true });
  }

  async exists(key: string): Promise<boolean> {
    const info = await this.headObject(key);
    return info.exists;
  }

  async healthCheck(): Promise<{ healthy: boolean; provider: StorageProviderName; details: string }> {
    try {
      await this.ensureBucketReady();
      return {
        healthy: true,
        provider: 'local',
        details: 'Local filesystem storage adapter ready (.local-storage/media)',
      };
    } catch (err) {
      return {
        healthy: false,
        provider: 'local',
        details: (err as Error).message,
      };
    }
  }
}
