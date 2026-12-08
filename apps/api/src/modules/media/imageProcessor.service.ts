import crypto from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import type { ApiEnvConfig } from '@spotmypic/configuration';

export interface ProcessedImageResult {
  width: number;
  height: number;
  orientation?: number;
  format: string;
  capturedAt?: Date;
  thumbnailBuffer: Buffer;
  thumbnailWidth: number;
  thumbnailHeight: number;
  thumbnailSha256: string;
  previewBuffer: Buffer;
  previewWidth: number;
  previewHeight: number;
  previewSha256: string;
}

export class ImageProcessingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export class ImageProcessorService {
  private readonly env: ApiEnvConfig;

  constructor(env: ApiEnvConfig) {
    this.env = env;
  }

  /**
   * Decodes image safely, prevents decompression bombs, normalizes EXIF orientation,
   * strips GPS/sensitive metadata from derivatives, and never upscales small images.
   */
  async processPhotoBuffer(sourceBuffer: Buffer): Promise<ProcessedImageResult> {
    let metadata: Metadata;
    try {
      metadata = await sharp(sourceBuffer, {
        limitInputPixels: this.env.MEDIA_MAX_IMAGE_PIXELS,
        failOn: 'error',
      }).metadata();
    } catch (err) {
      const msg = (err as Error).message || 'Invalid or corrupted image';
      if (msg.toLowerCase().includes('pixel limit')) {
        throw new ImageProcessingError(
          'IMAGE_PIXEL_LIMIT_EXCEEDED',
          'Image decoded pixel count exceeds configured decompression-bomb safety limit.'
        );
      }
      throw new ImageProcessingError('CORRUPTED_OR_UNSUPPORTED_IMAGE', msg);
    }

    const rawWidth = metadata.width ?? 0;
    const rawHeight = metadata.height ?? 0;
    if (rawWidth <= 0 || rawHeight <= 0) {
      throw new ImageProcessingError('INVALID_IMAGE_DIMENSIONS', 'Image lacks valid dimensions.');
    }
    if (
      rawWidth > this.env.MEDIA_MAX_IMAGE_DIM ||
      rawHeight > this.env.MEDIA_MAX_IMAGE_DIM
    ) {
      throw new ImageProcessingError(
        'IMAGE_DIMENSIONS_EXCEEDED',
        `Image dimensions (${rawWidth}x${rawHeight}) exceed limit (${this.env.MEDIA_MAX_IMAGE_DIM}px).`
      );
    }

    // Account for 90/270-degree EXIF orientations (5, 6, 7, 8)
    const rotatedDims =
      metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8
        ? { width: rawHeight, height: rawWidth }
        : { width: rawWidth, height: rawHeight };

    try {
      // Base pipeline applies EXIF orientation and strips GPS/EXIF from derivatives by default (no .withMetadata)
      const [thumbResult, previewResult] = await Promise.all([
        sharp(sourceBuffer, { limitInputPixels: this.env.MEDIA_MAX_IMAGE_PIXELS, failOn: 'error' })
          .rotate()
          .resize({
            width: 480,
            height: 480,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .jpeg({ quality: 80, mozjpeg: true })
          .toBuffer({ resolveWithObject: true }),
        sharp(sourceBuffer, { limitInputPixels: this.env.MEDIA_MAX_IMAGE_PIXELS, failOn: 'error' })
          .rotate()
          .resize({
            width: 2048,
            height: 2048,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .jpeg({ quality: 86, mozjpeg: true })
          .toBuffer({ resolveWithObject: true }),
      ]);

      return {
        width: rotatedDims.width,
        height: rotatedDims.height,
        orientation: metadata.orientation,
        format: metadata.format || 'jpeg',
        thumbnailBuffer: thumbResult.data,
        thumbnailWidth: thumbResult.info.width,
        thumbnailHeight: thumbResult.info.height,
        thumbnailSha256: crypto.createHash('sha256').update(thumbResult.data).digest('hex'),
        previewBuffer: previewResult.data,
        previewWidth: previewResult.info.width,
        previewHeight: previewResult.info.height,
        previewSha256: crypto.createHash('sha256').update(previewResult.data).digest('hex'),
      };
    } catch (err) {
      throw new ImageProcessingError(
        'IMAGE_DERIVATIVE_GENERATION_FAILED',
        (err as Error).message || 'Failed to generate image derivatives.'
      );
    }
  }
}
