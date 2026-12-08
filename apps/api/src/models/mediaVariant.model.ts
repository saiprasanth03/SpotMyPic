import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type {
  MediaVariantStatus,
  MediaVariantType,
  StorageProviderName,
} from '@spotmypic/shared-types';

export interface MediaVariantDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  mediaId: Types.ObjectId;
  variantType: MediaVariantType;
  storageProvider: StorageProviderName;
  storageObjectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  checksumSha256?: string;
  posterSource?: 'ffmpeg_frame' | 'placeholder_svg';
  status: MediaVariantStatus;
  expiresAt: Date;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const mediaVariantSchema = new Schema<MediaVariantDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    mediaId: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
    variantType: {
      type: String,
      required: true,
      enum: [
        'source_copy',
        'optimized_preview',
        'thumbnail',
        'video_poster',
        'video_proxy',
        'watermarked_preview',
        'approved_full_resolution_deliverable',
        'future_personalized_clip',
      ],
    },
    storageProvider: { type: String, required: true, enum: ['local', 's3'] },
    storageObjectKey: { type: String, required: true, unique: true },
    mimeType: { type: String, required: true, trim: true },
    fileSizeBytes: { type: Number, required: true, min: 0 },
    width: { type: Number },
    height: { type: Number },
    durationSec: { type: Number },
    checksumSha256: { type: String, trim: true, lowercase: true },
    posterSource: { type: String, enum: ['ffmpeg_frame', 'placeholder_svg'] },
    status: {
      type: String,
      required: true,
      enum: ['pending', 'ready', 'failed', 'pending_deletion', 'deleted', 'expired'],
      default: 'pending',
    },
    expiresAt: { type: Date, required: true },
    deletedAt: { type: Date },
  },
  { timestamps: true, collection: 'mediaVariants' }
);

mediaVariantSchema.index({ studioId: 1, eventId: 1, mediaId: 1, variantType: 1 });
mediaVariantSchema.index({ expiresAt: 1, status: 1 });

export const MediaVariantModel: Model<MediaVariantDocument> =
  (mongoose.models.MediaVariant as Model<MediaVariantDocument> | undefined) ||
  mongoose.model<MediaVariantDocument>('MediaVariant', mediaVariantSchema);
