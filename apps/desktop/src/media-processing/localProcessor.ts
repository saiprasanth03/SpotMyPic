import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { DesktopSettingsConfig } from '../configuration/desktopConfig.js';
import type { DiagnosticLogger } from '../diagnostics/logger.js';

const execFileAsync = promisify(execFile);
const nodeRequire =
  typeof require !== 'undefined' ? require : createRequire(import.meta.url);

export interface LocalMediaProcessingResult {
  detectedMimeType: string;
  thumbnailPath?: string;
  previewPath?: string;
  previewSha256?: string;
  previewSizeBytes?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  posterSource?: 'ffmpeg_frame' | 'placeholder_svg';
  rawPreservedOnly: boolean;
}

export function detectDesktopVideoBinaries(): {
  ffmpegPath?: string;
  ffprobePath?: string;
} {
  let ffmpegPath = process.env.FFMPEG_PATH;
  let ffprobePath = process.env.FFPROBE_PATH;
  try {
    if (!ffmpegPath) {
      const p = nodeRequire('ffmpeg-static') as string | null | undefined;
      if (p && fsSync.existsSync(p)) ffmpegPath = p;
    }
  } catch {
    // Optional
  }
  try {
    if (!ffprobePath) {
      const m = nodeRequire('ffprobe-static') as { path?: string } | undefined;
      if (m?.path && fsSync.existsSync(m.path)) ffprobePath = m.path;
    }
  } catch {
    // Optional
  }
  return { ffmpegPath, ffprobePath };
}

export function inspectDesktopMagicBytes(
  header: Buffer,
  filename: string
): { valid: boolean; mimeType?: string; mediaType?: 'photo' | 'video'; isRaw?: boolean; error?: string } {
  if (header.length < 4) return { valid: false, error: 'File too small for magic-byte verification' };
  const ext = path.extname(filename).toLowerCase();

  // Reject PE executables, ELF binaries, PDF, ZIP, HTML/SVG/scripts
  if (header[0] === 0x4d && header[1] === 0x5a) {
    return { valid: false, error: 'Executable MZ/PE payload rejected' };
  }
  if (header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46) {
    return { valid: false, error: 'ELF binary payload rejected' };
  }
  const asciiStart = header.subarray(0, 32).toString('utf8').trimStart().toLowerCase();
  if (asciiStart.startsWith('<svg') || asciiStart.startsWith('<!doctype') || asciiStart.startsWith('<html') || asciiStart.startsWith('%pdf')) {
    return { valid: false, error: 'Document/script payload rejected' };
  }

  // JPEG
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg', mediaType: 'photo', isRaw: false };
  }
  // PNG
  if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
    return { valid: true, mimeType: 'image/png', mediaType: 'photo', isRaw: false };
  }
  // WebP
  if (header.subarray(0, 4).toString('ascii') === 'RIFF' && header.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { valid: true, mimeType: 'image/webp', mediaType: 'photo', isRaw: false };
  }
  // TIFF / RAW TIFF-based (CR2/NEF/ARW/DNG)
  const isTiffLE = header[0] === 0x49 && header[1] === 0x49 && header[2] === 0x2a && header[3] === 0x00;
  const isTiffBE = header[0] === 0x4d && header[1] === 0x4d && header[2] === 0x00 && header[3] === 0x2a;
  if (isTiffLE || isTiffBE) {
    if (['.cr2', '.nef', '.arw', '.dng', '.rw2', '.orf'].includes(ext)) {
      return { valid: true, mimeType: 'application/octet-stream', mediaType: 'photo', isRaw: true };
    }
    return { valid: true, mimeType: 'image/tiff', mediaType: 'photo', isRaw: false };
  }
  // CR3 / ISO BMFF HEIC/MP4/MOV
  if (header.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = header.subarray(8, 12).toString('ascii').toLowerCase();
    if (ext === '.cr3' || brand.startsWith('crx')) {
      return { valid: true, mimeType: 'application/octet-stream', mediaType: 'photo', isRaw: true };
    }
    if (['heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand)) {
      return { valid: true, mimeType: 'image/heic', mediaType: 'photo', isRaw: false };
    }
    if (ext === '.mov' || brand === 'qt  ') {
      return { valid: true, mimeType: 'video/quicktime', mediaType: 'video', isRaw: false };
    }
    return { valid: true, mimeType: 'video/mp4', mediaType: 'video', isRaw: false };
  }
  // WebM EBML
  if (header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3) {
    return { valid: true, mimeType: 'video/webm', mediaType: 'video', isRaw: false };
  }
  // Fujifilm RAF
  if (header.subarray(0, 8).toString('ascii') === 'FUJIFILM' && ext === '.raf') {
    return { valid: true, mimeType: 'application/octet-stream', mediaType: 'photo', isRaw: true };
  }

  return { valid: false, error: `Unsupported or mismatched binary signature for ${ext || 'unknown'}` };
}

export class DesktopMediaProcessor {
  private readonly logger?: DiagnosticLogger;

  constructor(logger?: DiagnosticLogger) {
    this.logger = logger;
  }

  async processStagingFile(params: {
    stagingPath: string;
    originalFilename: string;
    previewOutPath: string;
    thumbnailOutPath: string;
    settings: Pick<
      DesktopSettingsConfig,
      'previewMaxDimension' | 'previewTargetQuality' | 'previewMaxBytes'
    >;
  }): Promise<LocalMediaProcessingResult> {
    const handle = await fs.open(params.stagingPath, 'r');
    const hdr = Buffer.alloc(64);
    try {
      await handle.read(hdr, 0, 64, 0);
    } finally {
      await handle.close();
    }

    const sig = inspectDesktopMagicBytes(hdr, params.originalFilename);
    if (!sig.valid || !sig.mimeType || !sig.mediaType) {
      throw new Error(sig.error || 'Unsupported file signature');
    }

    if (sig.mediaType === 'photo') {
      if (sig.isRaw) {
        return {
          detectedMimeType: sig.mimeType,
          rawPreservedOnly: true,
        };
      }

      await fs.mkdir(path.dirname(params.previewOutPath), { recursive: true });
      await fs.mkdir(path.dirname(params.thumbnailOutPath), { recursive: true });

      const meta = await sharp(params.stagingPath, { limitInputPixels: 100_000_000 }).metadata();
      const swapped = Boolean(meta.orientation && meta.orientation >= 5 && meta.orientation <= 8);
      const width = swapped ? meta.height : meta.width;
      const height = swapped ? meta.width : meta.height;

      // Optimized preview up to previewMaxDimension (no upscaling, EXIF orientation baked in, metadata stripped)
      const maxDim = Math.min(2560, Math.max(800, params.settings.previewMaxDimension));
      let quality = Math.min(92, Math.max(60, params.settings.previewTargetQuality));
      let previewBuf = await sharp(params.stagingPath, { limitInputPixels: 100_000_000 })
        .rotate()
        .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();

      // Adapt quality gently if preview exceeds target max bytes (default 1 MB)
      while (previewBuf.byteLength > params.settings.previewMaxBytes && quality > 62) {
        quality -= 8;
        previewBuf = await sharp(params.stagingPath, { limitInputPixels: 100_000_000 })
          .rotate()
          .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality, mozjpeg: true })
          .toBuffer();
      }

      const thumbBuf = await sharp(params.stagingPath, { limitInputPixels: 100_000_000 })
        .rotate()
        .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();

      await Promise.all([
        fs.writeFile(params.previewOutPath, previewBuf),
        fs.writeFile(params.thumbnailOutPath, thumbBuf),
      ]);

      const previewSha256 = crypto.createHash('sha256').update(previewBuf).digest('hex');

      return {
        detectedMimeType: sig.mimeType,
        thumbnailPath: params.thumbnailOutPath,
        previewPath: params.previewOutPath,
        previewSha256,
        previewSizeBytes: previewBuf.byteLength,
        width,
        height,
        rawPreservedOnly: false,
      };
    }

    // Video handling: inspect via bundled/local ffprobe & extract real video frame thumbnail via ffmpeg if available
    const bins = detectDesktopVideoBinaries();
    let width: number | undefined;
    let height: number | undefined;
    let durationSec: number | undefined;
    let posterSource: 'ffmpeg_frame' | 'placeholder_svg' = 'placeholder_svg';

    if (bins.ffprobePath) {
      try {
        const { stdout } = await execFileAsync(
          bins.ffprobePath,
          ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', params.stagingPath],
          { timeout: 12_000, windowsHide: true }
        );
        const parsed = JSON.parse(stdout) as {
          format?: { duration?: string };
          streams?: { codec_type?: string; width?: number; height?: number }[];
        };
        const vs = parsed.streams?.find((s) => s.codec_type === 'video');
        if (vs) {
          width = vs.width;
          height = vs.height;
          durationSec = parsed.format?.duration ? Number(parsed.format.duration) : undefined;
        }
      } catch {
        // Ignore probe errors on header-only fixtures
      }
    }

    if (bins.ffmpegPath) {
      await fs.mkdir(path.dirname(params.thumbnailOutPath), { recursive: true });
      const tmpFrame = path.join(os.tmpdir(), `ls-thumb-${crypto.randomUUID().slice(0, 8)}.jpg`);
      try {
        await execFileAsync(
          bins.ffmpegPath,
          ['-y', '-ss', '00:00:00.2', '-i', params.stagingPath, '-vframes', '1', '-q:v', '4', tmpFrame],
          { timeout: 12_000, windowsHide: true }
        );
        const frameBuf = await fs.readFile(tmpFrame);
        if (frameBuf.byteLength > 0) {
          await fs.writeFile(params.thumbnailOutPath, frameBuf);
          posterSource = 'ffmpeg_frame';
        }
      } catch {
        // Ignore if minimal fixture has no encoded video frames
      } finally {
        await fs.rm(tmpFrame, { force: true }).catch(() => {});
      }
    }

    this.logger?.debug('media-processing', 'Processed staged media copy', {
      filename: params.originalFilename,
      mimeType: sig.mimeType,
      posterSource,
    });

    return {
      detectedMimeType: sig.mimeType,
      thumbnailPath: posterSource === 'ffmpeg_frame' ? params.thumbnailOutPath : undefined,
      width,
      height,
      durationSec,
      posterSource,
      rawPreservedOnly: false,
    };
  }
}
