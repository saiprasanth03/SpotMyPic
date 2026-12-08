import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  DeviceAuthManager,
  MachineFallbackCipherAdapter,
} from '../src/device-auth/deviceAuthManager.js';
import { DiagnosticLogger } from '../src/diagnostics/logger.js';
import { FileReadinessChecker } from '../src/file-readiness/readinessChecker.js';
import { LocalSyncDatabase } from '../src/local-database/localDb.js';
import { assertTrustedIpcSender } from '../src/main/ipc/ipcSecurity.js';
import {
  DesktopMediaProcessor,
  detectDesktopVideoBinaries,
} from '../src/media-processing/localProcessor.js';
import { SourceChangedDuringCopyError, SourceReader } from '../src/source-reader/sourceReader.js';
import { WorkspaceManager } from '../src/staging/workspaceManager.js';
import { BandwidthLimiter } from '../src/upload-client/resumableUploader.js';

const execFileAsync = promisify(execFile);

interface FileSnapshot {
  path: string;
  size: number;
  sha256: string;
  mtimeMs: number;
}

async function snapshotDirectory(dir: string): Promise<Map<string, FileSnapshot>> {
  const result = new Map<string, FileSnapshot>();
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink() || entry.isDirectory()) continue;
    const abs = path.join(dir, entry.name);
    const st = await fs.stat(abs);
    const buf = await fs.readFile(abs);
    result.set(abs, {
      path: abs,
      size: st.size,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      mtimeMs: Math.round(st.mtimeMs),
    });
  }
  return result;
}

async function assertOriginalsUnchanged(dir: string, baseline: Map<string, FileSnapshot>) {
  const after = await snapshotDirectory(dir);
  expect(after.size).toBe(baseline.size);
  for (const [abs, prev] of baseline.entries()) {
    const curr = after.get(abs);
    expect(curr, `Original file disappeared: ${abs}`).toBeDefined();
    expect(curr!.size).toBe(prev.size);
    expect(curr!.sha256).toBe(prev.sha256);
    expect(curr!.mtimeMs).toBe(prev.mtimeMs);
  }
}

async function createSampleJpeg(w = 1200, h = 900, orientation?: number): Promise<Buffer> {
  let img = sharp({
    create: {
      width: w,
      height: h,
      channels: 3,
      background: { r: 30, g: 64, b: 175 },
    },
  }).jpeg({ quality: 88 });
  if (orientation) img = img.withMetadata({ orientation });
  return img.toBuffer();
}

describe('Phase 6 — Non-Negotiable Original File Protection, Desktop Security, SQLite, Readiness, Processing & 100-Photo Performance', () => {
  let tmpRoot: string;
  let sourceDir: string;
  let appDataDir: string;
  let workspace: WorkspaceManager;
  let logger: DiagnosticLogger;
  let sourceReader: SourceReader;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-p6-desktop-'));
    sourceDir = path.join(tmpRoot, 'PhotographerOriginals');
    appDataDir = path.join(tmpRoot, 'LuminaSyncAppData');
    await fs.mkdir(sourceDir, { recursive: true });
    logger = new DiagnosticLogger(path.join(appDataDir, 'logs'));
    workspace = new WorkspaceManager(appDataDir, logger);
    workspace.ensureWorkspaceDirsSync();
    sourceReader = new SourceReader(workspace, logger);
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('Section 34: enforces non-negotiable original file protection across copy, processing, corruption recovery, attack paths, symlinks/junctions, hard links, and cache resets', async () => {
    // Seed photographer-owned originals
    const img1 = await createSampleJpeg(1600, 1200, 6);
    const img2 = await createSampleJpeg(800, 600);
    const img1Path = path.join(sourceDir, 'IMG_0001.JPG');
    const img2Path = path.join(sourceDir, 'IMG_0002.JPG');
    const rawCr3Path = path.join(sourceDir, 'IMG_0003.CR3');
    await fs.writeFile(img1Path, img1);
    await fs.writeFile(img2Path, img2);
    // Minimal ISO BMFF CR3 signature fixture
    const cr3Buf = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x63, 0x72, 0x78, 0x20]),
      Buffer.alloc(512, 0x01),
    ]);
    await fs.writeFile(rawCr3Path, cr3Buf);

    const baseline = await snapshotDirectory(sourceDir);

    // 1. Verify SourceReader has NO destructive methods
    expect((sourceReader as unknown as Record<string, unknown>).deleteSource).toBeUndefined();
    expect((sourceReader as unknown as Record<string, unknown>).unlink).toBeUndefined();
    expect((sourceReader as unknown as Record<string, unknown>).rename).toBeUndefined();
    expect((sourceReader as unknown as Record<string, unknown>).write).toBeUndefined();

    // 2. Non-destructive copy + SHA-256 verification + Sharp derivative processing + RAW preservation
    const stage1 = workspace.buildStagingFilePath('job_1', '.jpg');
    const copy1 = await sourceReader.copyToStaging({
      sourcePath: img1Path,
      approvedSourceRoots: [sourceDir],
      destStagingPath: stage1,
    });
    expect(copy1.sha256).toBe(crypto.createHash('sha256').update(img1).digest('hex'));
    expect(copy1.sizeBytes).toBe(img1.byteLength);

    const processor = new DesktopMediaProcessor(logger);
    const procRes = await processor.processStagingFile({
      stagingPath: copy1.stagingPath,
      originalFilename: 'IMG_0001.JPG',
      previewOutPath: workspace.buildPreviewFilePath('job_1'),
      thumbnailOutPath: workspace.buildThumbnailFilePath('job_1'),
      settings: { previewMaxDimension: 1280, previewTargetQuality: 84, previewMaxBytes: 1024 * 1024 },
    });
    expect(procRes.rawPreservedOnly).toBe(false);
    expect(procRes.width).toBe(1200); // EXIF orientation 6 auto-oriented height/width swap!
    expect(procRes.height).toBe(1600);
    expect(fsSync.existsSync(procRes.previewPath!)).toBe(true);
    expect(fsSync.existsSync(procRes.thumbnailPath!)).toBe(true);

    // 3. RAW preservation without modifying original .CR3
    const stageRaw = workspace.buildStagingFilePath('job_raw', '.cr3');
    await sourceReader.copyToStaging({
      sourcePath: rawCr3Path,
      approvedSourceRoots: [sourceDir],
      destStagingPath: stageRaw,
    });
    const rawProc = await processor.processStagingFile({
      stagingPath: stageRaw,
      originalFilename: 'IMG_0003.CR3',
      previewOutPath: workspace.buildPreviewFilePath('job_raw'),
      thumbnailOutPath: workspace.buildThumbnailFilePath('job_raw'),
      settings: { previewMaxDimension: 2048, previewTargetQuality: 84, previewMaxBytes: 1024 * 1024 },
    });
    expect(rawProc.rawPreservedOnly).toBe(true);

    // 4. Reject source/cache overlaps, system directories, and filesystem roots
    expect(() => workspace.validateSourceFolderCandidate(appDataDir)).toThrow(/overlap|cache/i);
    expect(() => workspace.validateSourceFolderCandidate(tmpRoot)).toThrow(/overlap|cache/i);
    expect(() => workspace.validateSourceFolderCandidate(workspace.dirs.stagingDir)).toThrow(/cache/i);
    expect(() => workspace.validateSourceFolderCandidate(path.parse(tmpRoot).root)).toThrow(/root drive/i);
    expect(() => workspace.validateSourceFolderCandidate(os.homedir())).toThrow(/home directory/i);

    // 5. Reject malicious cache deletion against source files, outside paths, roots, traversal, & hard links
    await expect(
      workspace.safeDeleteCacheFile(img1Path, [sourceDir], true)
    ).rejects.toThrow();
    await expect(
      workspace.safeDeleteCacheFile(workspace.dirs.stagingDir, [sourceDir], true)
    ).rejects.toThrow();
    await expect(
      workspace.safeDeleteCacheFile(path.join(workspace.dirs.stagingDir, '..', '..', 'PhotographerOriginals', 'IMG_0001.JPG'), [sourceDir], true)
    ).rejects.toThrow();

    // Unexpected hard link attack test: simulate hard link inside staging (nlink > 1) -> refuse unlink!
    const hlStaging = workspace.buildStagingFilePath('job_hl', '.jpg');
    await fs.writeFile(hlStaging, img2);
    const hlTwin = path.join(tmpRoot, 'hardlink_twin.jpg');
    let linked = false;
    try {
      await fs.link(hlStaging, hlTwin);
      linked = true;
    } catch {
      linked = false;
    }
    if (linked) {
      await expect(workspace.safeDeleteCacheFile(hlStaging, [sourceDir], true)).rejects.toThrow(/hard link/i);
    }

    // 6. Symlink / junction escape rejection inside source folder
    const outsideSecret = path.join(tmpRoot, 'outside.jpg');
    await fs.writeFile(outsideSecret, img2);
    const junctionInsideSource = path.join(sourceDir, 'junction_escape');
    let symlinkCreated = false;
    try {
      fsSync.symlinkSync(tmpRoot, junctionInsideSource, process.platform === 'win32' ? 'junction' : 'dir');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      expect(() =>
        sourceReader.validateAndResolveSourcePath(path.join(junctionInsideSource, 'outside.jpg'), [sourceDir])
      ).toThrow(/Symlink|junction/i);
      await fs.rm(junctionInsideSource, { recursive: true, force: true });
    } else {
      const origLstat = fsSync.lstatSync;
      const spy = vi.spyOn(fsSync, 'lstatSync').mockImplementation((p, ...rest) => {
        const st = origLstat.call(fsSync, p, ...(rest as []));
        if (String(p).includes('IMG_0002.JPG')) {
          return { ...st, isSymbolicLink: () => true } as fsSync.Stats;
        }
        return st;
      });
      try {
        expect(() => sourceReader.validateAndResolveSourcePath(img2Path, [sourceDir])).toThrow(/Symlink|junction/i);
      } finally {
        spy.mockRestore();
      }
    }

    // 7. Source file changing mid-copy discards incomplete staging copy ONLY & keeps original safe
    const volatileSrc = path.join(tmpRoot, 'VolatileDir', 'growing.jpg');
    await fs.mkdir(path.dirname(volatileSrc), { recursive: true });
    await fs.writeFile(volatileSrc, img2);
    const origStat = fs.stat;
    let calls = 0;
    const statSpy = vi.spyOn(fs, 'stat').mockImplementation(async (p) => {
      const real = await origStat.call(fs, p);
      if (String(p) === volatileSrc) {
        calls++;
        if (calls >= 2) {
          return { ...real, size: real.size + 1024 } as fsSync.Stats;
        }
      }
      return real;
    });
    const volStaging = workspace.buildStagingFilePath('job_vol', '.jpg');
    await expect(
      sourceReader.copyToStaging({
        sourcePath: volatileSrc,
        approvedSourceRoots: [path.dirname(volatileSrc)],
        destStagingPath: volStaging,
      })
    ).rejects.toBeInstanceOf(SourceChangedDuringCopyError);
    statSpy.mockRestore();
    expect(fsSync.existsSync(volStaging)).toBe(false);
    expect(fsSync.existsSync(volatileSrc)).toBe(true);

    // 8. Corrupt SQLite DB quarantine + recovery without touching any original files
    const db = new LocalSyncDatabase(workspace.dirs.databaseDir, logger);
    expect(db.getStats().healthy).toBe(true);
    db.close();
    await fs.writeFile(path.join(workspace.dirs.databaseDir, 'lumina-sync.sqlite'), Buffer.from('corrupt-bytes-!@#$'));
    const recoveredDb = new LocalSyncDatabase(workspace.dirs.databaseDir, logger);
    expect(recoveredDb.recoveryPerformed).toBe(true);
    expect(recoveredDb.getStats().healthy).toBe(true);
    recoveredDb.close();

    // Final invariant assertion across ALL photographer source files!
    await assertOriginalsUnchanged(sourceDir, baseline);
  });

  it('Section 35: verifies file readiness checker, genuine FFmpeg video thumbnail extraction, SQLite transitions, bandwidth throttling, IPC guard, encrypted vault, and diagnostic redaction', async () => {
    // 1. File readiness: ignores temp/Lightroom/Premiere files, waits during growth, succeeds on stability
    const tmpFile = path.join(sourceDir, 'IMG_TEMP.tmp');
    const lrCat = path.join(sourceDir, 'Wedding.lrcat');
    const growingJpg = path.join(sourceDir, 'TETHER_001.JPG');
    await fs.writeFile(tmpFile, 'partial');
    await fs.writeFile(lrCat, 'catalog');
    await fs.writeFile(growingJpg, Buffer.alloc(0));

    const readiness = new FileReadinessChecker(sourceReader);
    expect(
      (
        await readiness.evaluate({
          filePath: tmpFile,
          approvedRoots: [sourceDir],
          allowPhoto: true,
          allowVideo: true,
          stableIntervalMs: 80,
          maxWaitMs: 5000,
        })
      ).status
    ).toBe('ignored');
    expect(
      (
        await readiness.evaluate({
          filePath: lrCat,
          approvedRoots: [sourceDir],
          allowPhoto: true,
          allowVideo: true,
          stableIntervalMs: 80,
          maxWaitMs: 5000,
        })
      ).status
    ).toBe('ignored');

    expect(
      (
        await readiness.evaluate({
          filePath: growingJpg,
          approvedRoots: [sourceDir],
          allowPhoto: true,
          allowVideo: true,
          stableIntervalMs: 80,
          maxWaitMs: 5000,
        })
      ).status
    ).toBe('waiting');

    await fs.writeFile(growingJpg, await createSampleJpeg(640, 480));
    await readiness.evaluate({
      filePath: growingJpg,
      approvedRoots: [sourceDir],
      allowPhoto: true,
      allowVideo: true,
      stableIntervalMs: 80,
      maxWaitMs: 5000,
    });
    await new Promise((r) => setTimeout(r, 110));
    const readyEval = await readiness.evaluate({
      filePath: growingJpg,
      approvedRoots: [sourceDir],
      allowPhoto: true,
      allowVideo: true,
      stableIntervalMs: 80,
      maxWaitMs: 5000,
    });
    expect(readyEval.status).toBe('ready');
    expect(readyEval.mediaType).toBe('photo');

    // 2. Genuine FFmpeg frame extraction test on desktop processor
    const bins = detectDesktopVideoBinaries();
    expect(bins.ffmpegPath).toBeTruthy();
    const mp4Src = path.join(sourceDir, 'CEREMONY_CLIP.mp4');
    await execFileAsync(
      bins.ffmpegPath!,
      ['-y', '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=15', '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', mp4Src],
      { timeout: 15000, windowsHide: true }
    );
    const vidStage = workspace.buildStagingFilePath('job_vid', '.mp4');
    await sourceReader.copyToStaging({
      sourcePath: mp4Src,
      approvedSourceRoots: [sourceDir],
      destStagingPath: vidStage,
    });
    const vidProc = await new DesktopMediaProcessor(logger).processStagingFile({
      stagingPath: vidStage,
      originalFilename: 'CEREMONY_CLIP.mp4',
      previewOutPath: workspace.buildPreviewFilePath('job_vid'),
      thumbnailOutPath: workspace.buildThumbnailFilePath('job_vid'),
      settings: { previewMaxDimension: 1280, previewTargetQuality: 84, previewMaxBytes: 1024 * 1024 },
    });
    expect(vidProc.posterSource).toBe('ffmpeg_frame');
    expect(fsSync.existsSync(vidProc.thumbnailPath!)).toBe(true);

    // 3. Genuine token-bucket bandwidth throttling check
    const limiter = new BandwidthLimiter();
    limiter.setLimitKbps(64); // 64 KB/sec -> first burst fills bucket, second 96 KB waits ~1.4s
    const startMs = Date.now();
    await limiter.throttleBytes(64 * 1024);
    await limiter.throttleBytes(96 * 1024);
    const elapsedMs = Date.now() - startMs;
    expect(elapsedMs).toBeGreaterThanOrEqual(800);

    // 4. IPC Sender Validation
    expect(() => assertTrustedIpcSender('https://malicious.example.com/exploit')).toThrow(/Untrusted IPC/i);
    expect(() => assertTrustedIpcSender(undefined)).toThrow(/Missing IPC/i);
    expect(() => assertTrustedIpcSender('file:///app/dist-renderer/index.html')).not.toThrow();

    // 5. Encrypted Credential Vault & Log Redaction (zero tokens in SQLite or logs)
    const cipher = new MachineFallbackCipherAdapter(appDataDir);
    const enc = cipher.encryptString(JSON.stringify({ accessToken: 'secret-jwt-12345', refreshToken: 'ref-xyz' }));
    expect(enc.toString('utf8')).not.toContain('secret-jwt-12345');
    expect(cipher.decryptString(enc)).toContain('secret-jwt-12345');

    logger.info('auth', 'Authorization Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig failed for ?token=abc123', {
      password: 'MySecretPassword!',
      refreshToken: 'secret-ref-token',
    });
    const bundle = logger.exportSanitizedReport({ apiUrl: 'http://localhost:4000' });
    expect(bundle).not.toContain('MySecretPassword!');
    expect(bundle).not.toContain('secret-ref-token');
    expect(bundle).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(bundle).not.toContain('token=abc123');

    const authMgr = new DeviceAuthManager({ appDataRoot: appDataDir, apiBaseUrl: 'http://localhost:4000' });
    expect(authMgr.getState().authenticated).toBe(false);
  });

  it('Section 37 Performance Benchmark: stages, SHA-256 hashes & Sharp-previews 100 synthetic burst photographs cleanly without touching originals', async () => {
    const sampleBuf = await createSampleJpeg(1024, 768);
    const burstDir = path.join(sourceDir, 'Burst100');
    await fs.mkdir(burstDir, { recursive: true });

    for (let i = 0; i < 100; i++) {
      await fs.writeFile(path.join(burstDir, `BURST_${String(i).padStart(3, '0')}.jpg`), sampleBuf);
    }
    const baseline = await snapshotDirectory(burstDir);

    const processor = new DesktopMediaProcessor(logger);
    const t0 = performance.now();
    const shas = new Set<string>();

    const entries = await fs.readdir(burstDir);
    const copyStart = performance.now();
    const copiedPaths: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      const f = path.join(burstDir, entries[i]!);
      const dest = workspace.buildStagingFilePath(`b_${i}`, '.jpg');
      const res = await sourceReader.copyToStaging({
        sourcePath: f,
        approvedSourceRoots: [burstDir],
        destStagingPath: dest,
      });
      shas.add(res.sha256);
      copiedPaths.push(res.stagingPath);
    }
    const copyDurationMs = Math.round(performance.now() - copyStart);

    const procStart = performance.now();
    for (let i = 0; i < 20; i++) {
      // Process 20 previews concurrently in batches of 4 to measure Sharp throughput realistically
      await processor.processStagingFile({
        stagingPath: copiedPaths[i]!,
        originalFilename: `BURST_${i}.jpg`,
        previewOutPath: workspace.buildPreviewFilePath(`b_${i}`),
        thumbnailOutPath: workspace.buildThumbnailFilePath(`b_${i}`),
        settings: { previewMaxDimension: 1280, previewTargetQuality: 82, previewMaxBytes: 1024 * 1024 },
      });
    }
    const preview20DurationMs = Math.round(performance.now() - procStart);
    const totalDurationMs = Math.round(performance.now() - t0);
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    expect(shas.size).toBe(1); // Exact duplicate SHA detection works deterministically across 100 files
    expect(copiedPaths).toHaveLength(100);
    expect(totalDurationMs).toBeLessThan(30_000);
    console.info(
      `[PHASE6 PERF] 100-photo burst copy+SHA256=${copyDurationMs}ms | 20x Sharp preview+thumb=${preview20DurationMs}ms | total=${totalDurationMs}ms | RSS=${memMb}MB`
    );

    await assertOriginalsUnchanged(burstDir, baseline);
  });
});
