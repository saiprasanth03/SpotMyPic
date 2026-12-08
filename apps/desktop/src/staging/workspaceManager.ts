import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildWorkspaceDirs,
  type DesktopWorkspaceDirs,
} from '../configuration/desktopConfig.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';

export function normalizeComparablePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const cleaned =
    resolved.length > 3 && resolved.endsWith(path.sep) ? resolved.slice(0, -1) : resolved;
  return process.platform === 'win32' || process.platform === 'darwin'
    ? cleaned.toLowerCase()
    : cleaned;
}

export function isSameOrDescendantPath(parentPath: string, candidatePath: string): boolean {
  const parent = normalizeComparablePath(parentPath);
  const candidate = normalizeComparablePath(candidatePath);
  if (parent === candidate) return true;
  const sep = process.platform === 'win32' ? '\\' : '/';
  const parentWithSep = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return candidate.startsWith(parentWithSep);
}

const FORBIDDEN_SYSTEM_ROOTS_WIN = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
];

const FORBIDDEN_SYSTEM_ROOTS_POSIX = [
  '/bin',
  '/sbin',
  '/usr',
  '/etc',
  '/var',
  '/system',
  '/library',
  '/applications',
  '/private/var',
  '/private/etc',
];

export class WorkspaceManager {
  readonly dirs: DesktopWorkspaceDirs;
  private readonly logger?: DiagnosticLogger;

  constructor(appDataRoot: string, logger?: DiagnosticLogger) {
    this.dirs = buildWorkspaceDirs(appDataRoot);
    this.logger = logger;
  }

  ensureWorkspaceDirsSync(): void {
    const allDirs = [
      this.dirs.appDataRoot,
      this.dirs.stagingDir,
      this.dirs.previewsDir,
      this.dirs.thumbnailsDir,
      this.dirs.proxiesDir,
      this.dirs.uploadsCheckpointDir,
      this.dirs.databaseDir,
      this.dirs.tmpDir,
      this.dirs.logsDir,
    ];
    for (const dir of allDirs) {
      fsSync.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * Validates that a photographer-selected monitored folder:
   * - is not a filesystem root or OS system directory
   * - does not contain, equal, or reside inside the application-owned workspace
   * - resolves cleanly via realpath without overlapping cache via symlinks/junctions
   */
  validateSourceFolderCandidate(rawFolderPath: string): { canonicalPath: string } {
    if (!rawFolderPath || rawFolderPath.includes('\0') || !path.isAbsolute(rawFolderPath)) {
      throw new Error('Monitored source folder must be a valid absolute directory path.');
    }

    const resolved = path.resolve(rawFolderPath);
    const parsedRoot = path.parse(resolved).root;
    if (normalizeComparablePath(resolved) === normalizeComparablePath(parsedRoot)) {
      throw new Error('Cannot monitor an entire filesystem root drive. Choose a specific capture or import folder.');
    }
    if (normalizeComparablePath(resolved) === normalizeComparablePath(os.homedir())) {
      throw new Error('Cannot monitor your entire OS home directory. Choose a photography folder instead.');
    }

    const lower = normalizeComparablePath(resolved);
    const forbidden =
      process.platform === 'win32' ? FORBIDDEN_SYSTEM_ROOTS_WIN : FORBIDDEN_SYSTEM_ROOTS_POSIX;
    if (forbidden.some((sysDir) => lower === sysDir || lower.startsWith(sysDir + path.sep))) {
      throw new Error('Cannot monitor operating system directories.');
    }

    if (!fsSync.existsSync(resolved)) {
      throw new Error('Selected source folder does not exist.');
    }

    const lstat = fsSync.lstatSync(resolved);
    if (!lstat.isDirectory() && !lstat.isSymbolicLink()) {
      throw new Error('Selected source path is not a directory.');
    }

    const canonicalSource = fsSync.realpathSync(resolved);
    this.ensureWorkspaceDirsSync();
    const canonicalWorkspace = fsSync.realpathSync(this.dirs.appDataRoot);

    if (
      isSameOrDescendantPath(canonicalWorkspace, canonicalSource) ||
      isSameOrDescendantPath(canonicalSource, canonicalWorkspace) ||
      isSameOrDescendantPath(this.dirs.appDataRoot, resolved) ||
      isSameOrDescendantPath(resolved, this.dirs.appDataRoot)
    ) {
      throw new Error(
        'Monitored source folder cannot equal, contain, or be inside the LuminaSync application cache directory.'
      );
    }

    return { canonicalPath: canonicalSource };
  }

  buildStagingFilePath(jobId: string, extension: string): string {
    const safeExt = extension.replace(/[^a-zA-Z0-9.]/g, '').toLowerCase() || '.bin';
    const safeJob = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.dirs.stagingDir, `${safeJob}_${crypto.randomUUID().slice(0, 8)}${safeExt}`);
  }

  buildPreviewFilePath(jobId: string): string {
    const safeJob = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.dirs.previewsDir, `${safeJob}_preview.jpg`);
  }

  buildThumbnailFilePath(jobId: string): string {
    const safeJob = jobId.replace(/[^a-zA-Z0-9_-]/g, '');
    return path.join(this.dirs.thumbnailsDir, `${safeJob}_thumb.jpg`);
  }

  buildTempFilePath(prefix = 'tmp', extension = '.tmp'): string {
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeExt = extension.replace(/[^a-zA-Z0-9.]/g, '');
    return path.join(this.dirs.tmpDir, `${safePrefix}_${crypto.randomUUID()}${safeExt}`);
  }

  private getDeletableCacheRoots(): string[] {
    return [
      this.dirs.stagingDir,
      this.dirs.previewsDir,
      this.dirs.thumbnailsDir,
      this.dirs.proxiesDir,
      this.dirs.tmpDir,
    ];
  }

  /**
   * Verifies a path is strictly an owned single file inside one of our deletable cache folders,
   * never a symlink, junction, hard-linked original, or path inside any source folder.
   */
  verifyCacheFileOwnership(targetPath: string, registeredSourceRoots: string[] = []): string {
    if (!targetPath || targetPath.includes('\0') || !path.isAbsolute(targetPath)) {
      throw new Error('Rejected cache cleanup: path is empty or non-absolute.');
    }

    const resolvedTarget = path.resolve(targetPath);
    const deletableRoots = this.getDeletableCacheRoots();
    const matchedRoot = deletableRoots.find((r) => isSameOrDescendantPath(r, resolvedTarget));
    if (!matchedRoot) {
      throw new Error('Rejected cache cleanup: path is outside application deletable cache folders.');
    }
    if (normalizeComparablePath(resolvedTarget) === normalizeComparablePath(matchedRoot)) {
      throw new Error('Rejected cache cleanup: refusing to delete cache root directory.');
    }

    for (const srcRoot of registeredSourceRoots) {
      if (isSameOrDescendantPath(srcRoot, resolvedTarget) || isSameOrDescendantPath(resolvedTarget, srcRoot)) {
        throw new Error('Rejected cache cleanup: path overlaps a monitored source directory.');
      }
    }

    if (!fsSync.existsSync(resolvedTarget)) {
      return resolvedTarget;
    }

    const lstat = fsSync.lstatSync(resolvedTarget);
    if (lstat.isSymbolicLink() || lstat.isDirectory()) {
      throw new Error('Rejected cache cleanup: symbolic links, junctions, and directories are forbidden.');
    }
    if (!lstat.isFile()) {
      throw new Error('Rejected cache cleanup: target is not a regular file.');
    }
    if (lstat.nlink > 1) {
      throw new Error('Rejected cache cleanup: unexpected hard link (nlink > 1) refused.');
    }

    const realTarget = fsSync.realpathSync(resolvedTarget);
    const realRoot = fsSync.realpathSync(matchedRoot);
    if (!isSameOrDescendantPath(realRoot, realTarget) || normalizeComparablePath(realTarget) === normalizeComparablePath(realRoot)) {
      throw new Error('Rejected cache cleanup: canonical path escaped cache folder.');
    }

    return realTarget;
  }

  async safeDeleteCacheFile(
    targetPath: string,
    registeredSourceRoots: string[],
    isTrackedAndSafe: boolean
  ): Promise<{ deleted: boolean; freedBytes: number }> {
    if (!isTrackedAndSafe) {
      throw new Error('Rejected cache cleanup: file is still referenced by pending work or untracked.');
    }
    const verifiedPath = this.verifyCacheFileOwnership(targetPath, registeredSourceRoots);
    if (!fsSync.existsSync(verifiedPath)) {
      return { deleted: false, freedBytes: 0 };
    }
    const st = await fs.lstat(verifiedPath);
    if (st.isSymbolicLink() || st.isDirectory() || st.nlink > 1) {
      throw new Error('Rejected cache cleanup during final pre-unlink check.');
    }
    await fs.unlink(verifiedPath);
    this.logger?.debug('cache', 'Safely removed verified cache object', {
      file: path.basename(verifiedPath),
      freedBytes: st.size,
    });
    return { deleted: true, freedBytes: st.size };
  }

  async measureCacheUsageBytes(): Promise<{ totalBytes: number; freeDiskBytes: number }> {
    this.ensureWorkspaceDirsSync();
    let totalBytes = 0;
    for (const dir of [
      this.dirs.stagingDir,
      this.dirs.previewsDir,
      this.dirs.thumbnailsDir,
      this.dirs.proxiesDir,
      this.dirs.tmpDir,
    ]) {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isFile()) {
          const st = await fs.stat(path.join(dir, entry.name)).catch(() => null);
          if (st) totalBytes += st.size;
        }
      }
    }

    let freeDiskBytes = Number.MAX_SAFE_INTEGER;
    try {
      const fsStats = await fs.statfs(this.dirs.appDataRoot);
      freeDiskBytes = Number(fsStats.bsize) * Number(fsStats.bavail);
    } catch {
      // Fallback when statfs is unsupported on a virtual FS
    }

    return { totalBytes, freeDiskBytes };
  }
}
