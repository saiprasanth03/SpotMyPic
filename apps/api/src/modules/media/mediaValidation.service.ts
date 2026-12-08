import path from 'node:path';
import type { MediaType } from '@spotmypic/shared-types';

export interface SignatureInspectionResult {
  valid: boolean;
  mediaType?: MediaType;
  detectedMimeType?: string;
  extension: string;
  isRaw?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

const CAMERA_RAW_EXTENSIONS = new Set(['.cr2', '.cr3', '.nef', '.arw', '.dng', '.raf']);
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.heic', '.heif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mxf', '.mts', '.avi']);

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.posix.basename(rawName.replace(/\\/g, '/'));
  const cleaned = base
    .replace(/[\0\r\n<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'unnamed-media').slice(0, 200);
}

export function extractLowerExtension(filename: string): string {
  const ext = path.posix.extname(filename).toLowerCase();
  return ext.slice(0, 16);
}

function startsWithBytes(buf: Buffer, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

/**
 * Inspects actual leading bytes of a file buffer rather than trusting client-supplied extension or Content-Type.
 * Rejects executables, scripts, HTML/SVG payloads, and archive masquerades immediately.
 */
export function inspectMediaSignature(
  headerBytes: Buffer,
  filename: string
): SignatureInspectionResult {
  const ext = extractLowerExtension(filename);

  // Reject executable, archive, PDF, and script payloads regardless of filename extension
  const trimmedAscii = headerBytes.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (
    startsWithBytes(headerBytes, [0x4d, 0x5a]) || // PE / DOS MZ executable
    startsWithBytes(headerBytes, [0x7f, 0x45, 0x4c, 0x46]) || // ELF binary
    startsWithBytes(headerBytes, [0x50, 0x4b, 0x03, 0x04]) || // ZIP / JAR / APK
    startsWithBytes(headerBytes, [0x25, 0x50, 0x44, 0x46]) || // PDF
    trimmedAscii.startsWith('<svg') ||
    trimmedAscii.startsWith('<!doctype') ||
    trimmedAscii.startsWith('<html') ||
    trimmedAscii.startsWith('<script') ||
    trimmedAscii.startsWith('#!')
  ) {
    return {
      valid: false,
      extension: ext,
      errorCode: 'MALICIOUS_OR_DISALLOWED_FILE',
      errorMessage: 'Executable, script, archive, SVG, or HTML payloads are strictly rejected.',
    };
  }

  // JPEG: FF D8 FF
  if (startsWithBytes(headerBytes, [0xff, 0xd8, 0xff])) {
    return { valid: true, mediaType: 'photo', detectedMimeType: 'image/jpeg', extension: ext || '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWithBytes(headerBytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { valid: true, mediaType: 'photo', detectedMimeType: 'image/png', extension: ext || '.png' };
  }

  // RIFF container: WebP vs AVI
  if (startsWithBytes(headerBytes, [0x52, 0x49, 0x46, 0x46]) && headerBytes.length >= 12) {
    const fourcc = headerBytes.subarray(8, 12).toString('ascii');
    if (fourcc === 'WEBP') {
      return { valid: true, mediaType: 'photo', detectedMimeType: 'image/webp', extension: ext || '.webp' };
    }
    if (fourcc === 'AVI ') {
      return { valid: true, mediaType: 'video', detectedMimeType: 'video/x-msvideo', extension: ext || '.avi' };
    }
  }

  // TIFF / RAW TIFF-based headers (CR2/NEF/ARW/DNG share TIFF II* / MM*)
  const isTiffLE = startsWithBytes(headerBytes, [0x49, 0x49, 0x2a, 0x00]);
  const isTiffBE = startsWithBytes(headerBytes, [0x4d, 0x4d, 0x00, 0x2a]);
  const isRaf = headerBytes.subarray(0, 15).toString('ascii') === 'FUJIFILMCCD-RAW';
  if (isTiffLE || isTiffBE || isRaf) {
    if (CAMERA_RAW_EXTENSIONS.has(ext)) {
      return {
        valid: true,
        mediaType: 'photo',
        detectedMimeType: 'application/x-raw-image',
        extension: ext,
        isRaw: true,
      };
    }
    return { valid: true, mediaType: 'photo', detectedMimeType: 'image/tiff', extension: ext || '.tiff' };
  }

  // ISO Base Media File Format (`ftyp` at offset 4): MP4, MOV, HEIC, CR3
  if (headerBytes.length >= 12 && headerBytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = headerBytes.subarray(8, 12).toString('ascii');
    if (brand === 'crx ') {
      return {
        valid: true,
        mediaType: 'photo',
        detectedMimeType: 'image/x-canon-cr3',
        extension: ext || '.cr3',
        isRaw: true,
      };
    }
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return { valid: true, mediaType: 'photo', detectedMimeType: 'image/heic', extension: ext || '.heic' };
    }
    if (brand === 'qt  ') {
      return { valid: true, mediaType: 'video', detectedMimeType: 'video/quicktime', extension: ext || '.mov' };
    }
    return { valid: true, mediaType: 'video', detectedMimeType: 'video/mp4', extension: ext || '.mp4' };
  }

  // WebM / Matroska: 1A 45 DF A3
  if (startsWithBytes(headerBytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return { valid: true, mediaType: 'video', detectedMimeType: 'video/webm', extension: ext || '.webm' };
  }

  return {
    valid: false,
    extension: ext,
    errorCode: 'UNSUPPORTED_MEDIA_SIGNATURE',
    errorMessage: 'File signature does not match any supported photograph or video format.',
  };
}

export function isDeclaredExtensionAllowedForType(filename: string, mediaType: MediaType): boolean {
  const ext = extractLowerExtension(filename);
  if (mediaType === 'photo') {
    return IMAGE_EXTENSIONS.has(ext) || CAMERA_RAW_EXTENSIONS.has(ext);
  }
  return VIDEO_EXTENSIONS.has(ext);
}
