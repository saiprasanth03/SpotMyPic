import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import type { DiagnosticLogger } from '../diagnostics/logger.js';
import {
  isSameOrDescendantPath,
  normalizeComparablePath,
  type WorkspaceManager,
} from '../staging/workspaceManager.js';

export class SourceChangedDuringCopyError extends Error {
  constructor(message = 'Source file changed on disk while copying; staging copy discarded.') {
    super(message);
    this.name = 'SourceChangedDuringCopyError';
  }
}

export interface SourceCopyResult {
  stagingPath: string;
  sha256: string;
  sizeBytes: number;
  sourceMtimeMs: number;
  sourceIdentity: string;
  capturedAtIso?: string;
}

/**
 * NON-NEGOTIABLE ORIGINAL FILE PROTECTION BOUNDARY:
 * Exposes ONLY read-only verification and non-destructive streaming copies into application-owned staging.
 * Never exposes write, unlink, rename, truncate, chmod, or chown operations on photographer source files.
 */
export class SourceReader {
  private readonly workspace: WorkspaceManager;
  private readonly logger?: DiagnosticLogger;

  constructor(workspace: WorkspaceManager, logger?: DiagnosticLogger) {
    this.workspace = workspace;
    this.logger = logger;
  }

  validateAndResolveSourcePath(
    candidatePath: string,
    approvedSourceRoots: string[]
  ): { canonicalSourcePath: string; matchedRoot: string } {
    if (!candidatePath || candidatePath.includes('\0') || !path.isAbsolute(candidatePath)) {
      throw new Error('Source path must be an absolute valid file path.');
    }

    const resolvedCandidate = path.resolve(candidatePath);
    const matchedRoot = approvedSourceRoots.find((root) =>
      isSameOrDescendantPath(root, resolvedCandidate)
    );
    if (!matchedRoot) {
      throw new Error('Source path is outside approved monitored folders.');
    }
    if (normalizeComparablePath(resolvedCandidate) === normalizeComparablePath(matchedRoot)) {
      throw new Error('Source path cannot refer to root folder itself.');
    }

    // Refuse symlinks/junctions anywhere from matchedRoot down to file
    const canonicalRoot = fsSync.realpathSync(matchedRoot);
    if (
      isSameOrDescendantPath(this.workspace.dirs.appDataRoot, canonicalRoot) ||
      isSameOrDescendantPath(canonicalRoot, this.workspace.dirs.appDataRoot)
    ) {
      throw new Error('Source root overlaps application-owned workspace.');
    }

    const relParts = path.relative(matchedRoot, resolvedCandidate).split(path.sep).filter(Boolean);
    if (relParts.some((p) => p === '..' || p === '.')) {
      throw new Error('Directory traversal segment rejected in source path.');
    }

    let cursor = matchedRoot;
    for (const part of relParts) {
      cursor = path.join(cursor, part);
      if (!fsSync.existsSync(cursor)) {
        throw new Error('Source file does not exist.');
      }
      const stat = fsSync.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error('Symlink or Windows junction inside monitored folder rejected.');
      }
    }

    const canonicalSource = fsSync.realpathSync(resolvedCandidate);
    if (!isSameOrDescendantPath(canonicalRoot, canonicalSource)) {
      throw new Error('Canonical source path escaped approved monitored folder.');
    }
    const finalStat = fsSync.lstatSync(canonicalSource);
    if (!finalStat.isFile()) {
      throw new Error('Source path does not reference a regular file.');
    }

    return { canonicalSourcePath: canonicalSource, matchedRoot: canonicalRoot };
  }

  async readSourceStats(
    candidatePath: string,
    approvedSourceRoots: string[]
  ): Promise<{
    canonicalSourcePath: string;
    sizeBytes: number;
    mtimeMs: number;
    sourceIdentity: string;
    capturedAtIso: string;
  }> {
    const { canonicalSourcePath } = this.validateAndResolveSourcePath(
      candidatePath,
      approvedSourceRoots
    );
    const stat = await fs.stat(canonicalSourcePath);
    const capturedAtMs =
      stat.birthtimeMs && stat.birthtimeMs > 0 ? Math.min(stat.birthtimeMs, stat.mtimeMs) : stat.mtimeMs;
    return {
      canonicalSourcePath,
      sizeBytes: stat.size,
      mtimeMs: Math.round(stat.mtimeMs),
      sourceIdentity: `${stat.dev}:${stat.ino}`,
      capturedAtIso: new Date(capturedAtMs).toISOString(),
    };
  }

  async verifyReadableOnlyHeader(
    candidatePath: string,
    approvedSourceRoots: string[]
  ): Promise<Buffer> {
    const { canonicalSourcePath } = this.validateAndResolveSourcePath(
      candidatePath,
      approvedSourceRoots
    );
    const handle = await fs.open(canonicalSourcePath, fsSync.constants.O_RDONLY);
    try {
      const buf = Buffer.alloc(64);
      const { bytesRead } = await handle.read(buf, 0, 64, 0);
      return buf.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  /**
   * Streams source file contents from a strictly read-only file descriptor into an independent
   * application-owned staging file, verifies SHA-256 and pre/post source invariance.
   * Discards only the incomplete staging file if source changes mid-copy.
   */
  async copyToStaging(params: {
    sourcePath: string;
    approvedSourceRoots: string[];
    destStagingPath: string;
  }): Promise<SourceCopyResult> {
    const { canonicalSourcePath } = this.validateAndResolveSourcePath(
      params.sourcePath,
      params.approvedSourceRoots
    );

    // Ensure destination sits strictly inside application stagingDir
    this.workspace.verifyCacheFileOwnership(params.destStagingPath, params.approvedSourceRoots);

    const statBefore = await fs.stat(canonicalSourcePath);
    if (!statBefore.isFile() || statBefore.size <= 0) {
      throw new Error('Source file is empty or unreadable.');
    }

    const tmpDest = this.workspace.buildTempFilePath('stage', path.extname(canonicalSourcePath) || '.tmp');
    await fs.mkdir(path.dirname(tmpDest), { recursive: true });
    await fs.mkdir(path.dirname(params.destStagingPath), { recursive: true });

    const readHandle = await fs.open(canonicalSourcePath, fsSync.constants.O_RDONLY);
    const writeHandle = await fs.open(tmpDest, 'w');
    const hash = crypto.createHash('sha256');
    const chunkSize = 256 * 1024;
    const buffer = Buffer.allocUnsafe(chunkSize);
    let totalCopied = 0;

    try {
      while (true) {
        const { bytesRead } = await readHandle.read(buffer, 0, chunkSize, totalCopied);
        if (bytesRead === 0) break;
        const slice = buffer.subarray(0, bytesRead);
        hash.update(slice);
        await writeHandle.write(slice, 0, bytesRead);
        totalCopied += bytesRead;
      }
      await writeHandle.sync();
    } catch (err) {
      await writeHandle.close().catch(() => {});
      await readHandle.close().catch(() => {});
      await fs.rm(tmpDest, { force: true }).catch(() => {});
      throw err;
    }

    await writeHandle.close();
    await readHandle.close();

    const statAfter = await fs.stat(canonicalSourcePath).catch(() => null);
    if (
      !statAfter ||
      statAfter.size !== statBefore.size ||
      Math.round(statAfter.mtimeMs) !== Math.round(statBefore.mtimeMs) ||
      totalCopied !== statBefore.size
    ) {
      await fs.rm(tmpDest, { force: true }).catch(() => {});
      throw new SourceChangedDuringCopyError();
    }

    const digest = hash.digest('hex');

    // Verify independent copy file size before promoting staging artifact
    const tmpStat = await fs.stat(tmpDest);
    if (tmpStat.size !== totalCopied) {
      await fs.rm(tmpDest, { force: true }).catch(() => {});
      throw new Error('Staging file verification failed size check.');
    }

    await fs.rename(tmpDest, params.destStagingPath);

    this.logger?.info('source-reader', 'Copied source file safely to staging (read-only)', {
      filename: path.basename(canonicalSourcePath),
      sizeBytes: totalCopied,
      sha256Prefix: digest.slice(0, 12),
    });

    const capturedAtMs =
      statBefore.birthtimeMs && statBefore.birthtimeMs > 0
        ? Math.min(statBefore.birthtimeMs, statBefore.mtimeMs)
        : statBefore.mtimeMs;

    return {
      stagingPath: params.destStagingPath,
      sha256: digest,
      sizeBytes: totalCopied,
      sourceMtimeMs: Math.round(statBefore.mtimeMs),
      sourceIdentity: `${statBefore.dev}:${statBefore.ino}`,
      capturedAtIso: new Date(capturedAtMs).toISOString(),
    };
  }
}
