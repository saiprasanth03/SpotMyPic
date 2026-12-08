import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { ApiEnvConfig } from '@spotmypic/configuration';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

export interface VideoInspectionResult {
  width?: number;
  height?: number;
  durationSec?: number;
  frameRate?: number;
  videoCodec: string;
  audioCodec?: string;
  browserPlayable: boolean;
  requiresProxyTranscode: boolean;
  posterBuffer: Buffer;
  posterWidth: number;
  posterHeight: number;
  posterSha256: string;
  posterSource: 'ffmpeg_frame' | 'placeholder_svg';
  usedFfprobe: boolean;
}

let cachedBinaryProbe: { ffmpeg?: string; ffprobe?: string; checked: boolean } = {
  checked: false,
};

export function resetVideoBinaryProbeCache(): void {
  cachedBinaryProbe = { checked: false };
}

function resolveBundledBinary(pkg: 'ffmpeg-static' | 'ffprobe-static'): string | undefined {
  try {
    if (pkg === 'ffmpeg-static') {
      const p = require('ffmpeg-static') as string | null | undefined;
      if (p && fsSync.existsSync(p)) return p;
    } else {
      const mod = require('ffprobe-static') as { path?: string } | undefined;
      if (mod?.path && fsSync.existsSync(mod.path)) return mod.path;
    }
  } catch {
    // Optional dependency not installed
  }
  return undefined;
}

async function verifyExecutable(binPath: string): Promise<boolean> {
  try {
    await execFileAsync(binPath, ['-version'], { timeout: 3000, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function detectVideoBinaries(env: Pick<ApiEnvConfig, 'FFMPEG_PATH' | 'FFPROBE_PATH'>): Promise<{
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
}> {
  if (!cachedBinaryProbe.checked) {
    const ffmpegCandidates = [env.FFMPEG_PATH, 'ffmpeg', resolveBundledBinary('ffmpeg-static')].filter(
      (v): v is string => Boolean(v)
    );
    const ffprobeCandidates = [env.FFPROBE_PATH, 'ffprobe', resolveBundledBinary('ffprobe-static')].filter(
      (v): v is string => Boolean(v)
    );

    let resolvedFfmpeg: string | undefined;
    for (const candidate of ffmpegCandidates) {
      if (await verifyExecutable(candidate)) {
        resolvedFfmpeg = candidate;
        break;
      }
    }

    let resolvedFfprobe: string | undefined;
    for (const candidate of ffprobeCandidates) {
      if (await verifyExecutable(candidate)) {
        resolvedFfprobe = candidate;
        break;
      }
    }

    cachedBinaryProbe = {
      checked: true,
      ffmpeg: resolvedFfmpeg,
      ffprobe: resolvedFfprobe,
    };
  }
  return {
    ffmpegAvailable: Boolean(cachedBinaryProbe.ffmpeg),
    ffprobeAvailable: Boolean(cachedBinaryProbe.ffprobe),
    ffmpegPath: cachedBinaryProbe.ffmpeg,
    ffprobePath: cachedBinaryProbe.ffprobe,
  };
}

/**
 * Pure Node ISO BMFF (`moov` -> `mvhd` / `tkhd`) header parser for MP4/MOV containers
 * with strict bounds & integer-overflow validation when `ffprobe` is unavailable or bypassed.
 */
export function parseIsoBmffFallback(buf: Buffer): {
  durationSec?: number;
  width?: number;
  height?: number;
  videoCodec: string;
} {
  let durationSec: number | undefined;
  let width: number | undefined;
  let height: number | undefined;

  const scanBoxes = (start: number, end: number, depth = 0) => {
    if (depth > 4 || start < 0 || end > buf.length || start >= end) return;
    let pos = start;
    while (pos + 8 <= end) {
      let size = buf.readUInt32BE(pos);
      const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
      if (!/^[a-zA-Z0-9 _-]{4}$/.test(type)) break;

      let headerSize = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        const bigSize = buf.readBigUInt64BE(pos + 8);
        if (bigSize < 16n || bigSize > BigInt(end - pos)) break;
        size = Number(bigSize);
        headerSize = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (!Number.isSafeInteger(size) || size < headerSize || pos + size > end) break;

      if (type === 'mvhd' && pos + 28 <= pos + size) {
        const version = buf.readUInt8(pos + 8);
        if (version === 0 && pos + 28 <= pos + size) {
          const timescale = buf.readUInt32BE(pos + 20);
          const duration = buf.readUInt32BE(pos + 24);
          if (timescale > 0) durationSec = Number((duration / timescale).toFixed(2));
        } else if (version === 1 && pos + 40 <= pos + size) {
          const timescale = buf.readUInt32BE(pos + 28);
          const duration = Number(buf.readBigUInt64BE(pos + 32));
          if (timescale > 0 && Number.isFinite(duration)) {
            durationSec = Number((duration / timescale).toFixed(2));
          }
        }
      } else if (type === 'tkhd' && pos + 92 <= pos + size) {
        const version = buf.readUInt8(pos + 8);
        const wOffset = version === 1 ? pos + 96 : pos + 84;
        const hOffset = wOffset + 4;
        if (hOffset + 4 <= pos + size) {
          const w = Math.round(buf.readUInt32BE(wOffset) / 65536);
          const h = Math.round(buf.readUInt32BE(hOffset) / 65536);
          if (w > 0 && w <= 16384 && h > 0 && h <= 16384) {
            width = w;
            height = h;
          }
        }
      } else if (['moov', 'trak', 'mdia'].includes(type)) {
        scanBoxes(pos + headerSize, pos + size, depth + 1);
      }
      pos += size;
    }
  };

  scanBoxes(0, buf.length);
  return {
    durationSec,
    width,
    height,
    videoCodec: 'h264/iso-bmff',
  };
}

export class VideoProcessorService {
  private readonly env: ApiEnvConfig;

  constructor(env: ApiEnvConfig) {
    this.env = env;
  }

  private async renderFallbackPoster(label: string, resolution: string): Promise<Buffer> {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
      <rect width="640" height="360" fill="#0F172A"/>
      <rect x="24" y="24" width="592" height="312" rx="16" fill="#1E293B" stroke="#D97706" stroke-width="2"/>
      <circle cx="320" cy="155" r="42" fill="#D97706"/>
      <polygon points="308,136 308,174 344,155" fill="#FFFFFF"/>
      <text x="320" y="232" text-anchor="middle" fill="#F8FAFC" font-family="sans-serif" font-size="20" font-weight="bold">${label}</text>
      <text x="320" y="264" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="14">${resolution}</text>
    </svg>`;
    return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
  }

  async processVideoBuffer(
    videoBuffer: Buffer,
    detectedMimeType: string,
    extension: string
  ): Promise<VideoInspectionResult> {
    const binaries = await detectVideoBinaries(this.env);
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smp-vid-'));
    const tmpInput = path.join(tmpDir, `input${extension || '.mp4'}`);
    const tmpPoster = path.join(tmpDir, 'poster.jpg');

    try {
      await fs.writeFile(tmpInput, videoBuffer);

      if (binaries.ffprobeAvailable && binaries.ffprobePath) {
        let parsed: {
          format?: { duration?: string };
          streams?: {
            codec_type?: string;
            codec_name?: string;
            width?: number;
            height?: number;
            avg_frame_rate?: string;
          }[];
        } | null = null;
        try {
          const { stdout } = await execFileAsync(
            binaries.ffprobePath,
            ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', tmpInput],
            { timeout: 15000, windowsHide: true }
          );
          parsed = JSON.parse(stdout);
        } catch {
          parsed = null;
        }

        const vStream = parsed?.streams?.find((s) => s.codec_type === 'video');
        if (parsed && vStream) {
          const aStream = parsed.streams?.find((s) => s.codec_type === 'audio');
          const durationSec = parsed.format?.duration ? Number(parsed.format.duration) : undefined;
          let frameRate: number | undefined;
          if (vStream?.avg_frame_rate && vStream.avg_frame_rate.includes('/')) {
            const [num, den] = vStream.avg_frame_rate.split('/').map(Number);
            if (den && num !== undefined) frameRate = Number((num / den).toFixed(2));
          }

          const vCodec = vStream?.codec_name || 'unknown';
          const browserPlayable =
            ['h264', 'vp8', 'vp9', 'av1'].includes(vCodec) &&
            ['video/mp4', 'video/webm', 'video/quicktime'].includes(detectedMimeType);

          let posterBuffer: Buffer | null = null;
          let posterSource: 'ffmpeg_frame' | 'placeholder_svg' = 'placeholder_svg';
          if (binaries.ffmpegAvailable && binaries.ffmpegPath) {
            try {
              await execFileAsync(
                binaries.ffmpegPath,
                ['-y', '-ss', '00:00:00.2', '-i', tmpInput, '-vframes', '1', '-q:v', '3', tmpPoster],
                { timeout: 15000, windowsHide: true }
              );
              const rawFrame = await fs.readFile(tmpPoster);
              if (rawFrame.byteLength > 0) {
                posterBuffer = rawFrame;
                posterSource = 'ffmpeg_frame';
              }
            } catch {
              try {
                await execFileAsync(
                  binaries.ffmpegPath,
                  ['-y', '-i', tmpInput, '-vframes', '1', '-q:v', '3', tmpPoster],
                  { timeout: 15000, windowsHide: true }
                );
                const rawFrame = await fs.readFile(tmpPoster);
                if (rawFrame.byteLength > 0) {
                  posterBuffer = rawFrame;
                  posterSource = 'ffmpeg_frame';
                }
              } catch {
                posterBuffer = null;
              }
            }
          }

          if (!posterBuffer) {
            posterBuffer = await this.renderFallbackPoster(
              'Video Ready',
              `${vStream?.width || '?'}x${vStream?.height || '?'} · ${vCodec}`
            );
            posterSource = 'placeholder_svg';
          }

          const posterMeta = await sharp(posterBuffer).metadata();
          return {
            width: vStream?.width,
            height: vStream?.height,
            durationSec,
            frameRate,
            videoCodec: vCodec,
            audioCodec: aStream?.codec_name,
            browserPlayable,
            requiresProxyTranscode: !browserPlayable,
            posterBuffer,
            posterWidth: posterMeta.width ?? 640,
            posterHeight: posterMeta.height ?? 360,
            posterSha256: crypto.createHash('sha256').update(posterBuffer).digest('hex'),
            posterSource,
            usedFfprobe: true,
          };
        }
      }

      // Built-in pure-Node fallback when container has metadata headers without full encoded frames or ffprobe missing
      const isWebm = detectedMimeType === 'video/webm';
      const fallback = isWebm
        ? { width: undefined, height: undefined, durationSec: undefined, videoCodec: 'vp8/vp9 (webm)' }
        : parseIsoBmffFallback(videoBuffer);

      const browserPlayable = ['video/mp4', 'video/webm', 'video/quicktime'].includes(detectedMimeType);
      const posterBuffer = await this.renderFallbackPoster(
        `${extension.toUpperCase().replace('.', '') || 'VIDEO'} Uploaded`,
        fallback.width && fallback.height
          ? `${fallback.width}x${fallback.height}${fallback.durationSec ? ` · ${fallback.durationSec}s` : ''}`
          : 'Generic video placeholder'
      );
      const posterMeta = await sharp(posterBuffer).metadata();

      return {
        width: fallback.width,
        height: fallback.height,
        durationSec: fallback.durationSec,
        videoCodec: fallback.videoCodec,
        browserPlayable,
        requiresProxyTranscode: !browserPlayable,
        posterBuffer,
        posterWidth: posterMeta.width ?? 640,
        posterHeight: posterMeta.height ?? 360,
        posterSha256: crypto.createHash('sha256').update(posterBuffer).digest('hex'),
        posterSource: 'placeholder_svg',
        usedFfprobe: false,
      };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  }
}
