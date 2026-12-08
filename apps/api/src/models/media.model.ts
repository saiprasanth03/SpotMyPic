import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type {
  MediaAiStatus,
  MediaProcessingStatus,
  MediaPublicationStatus,
  MediaType,
  MediaUploadStatus,
  UploadSource,
} from '@spotmypic/shared-types';

export interface MediaDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  subEventId?: Types.ObjectId | null;
  uploadedByMembershipId: Types.ObjectId;
  uploadedByUserId: Types.ObjectId;
  deviceId?: string;
  uploadSource: UploadSource;
  mediaType: MediaType;
  originalFilename: string;
  detectedMimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  sha256Checksum?: string;
  capturedAt?: Date;
  uploadedAt?: Date;
  width?: number;
  height?: number;
  durationSec?: number;
  frameRate?: number;
  videoCodec?: string;
  audioCodec?: string;
  browserPlayable?: boolean;
  requiresProxyTranscode?: boolean;
  orientation?: number;
  exifMetadata?: Record<string, unknown>;
  uploadStatus: MediaUploadStatus;
  processingStatus: MediaProcessingStatus;
  publicationStatus: MediaPublicationStatus;
  aiStatus: MediaAiStatus;
  duplicateOfMediaId?: Types.ObjectId;
  processingErrorCode?: string;
  processingErrorMessage?: string;
  retentionSnapshot: {
    sourceCopyDays: number;
    previewDays: number;
    thumbnailDays: number;
    videoDays: number;
  };
  expiresAt: Date;
  deletedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const mediaSchema = new Schema<MediaDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    subEventId: { type: Schema.Types.ObjectId, ref: 'SubEvent', default: null },
    uploadedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: 'StudioMembership',
      required: true,
    },
    uploadedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceId: { type: String, trim: true },
    uploadSource: {
      type: String,
      required: true,
      enum: [
        'web_manual',
        'mobile_manual',
        'desktop_folder_watch',
        'desktop_usb_tether',
        'desktop_ftp',
        'desktop_sd_import',
        'desktop_manual',
        'future_camera_sdk',
      ],
      default: 'web_manual',
    },
    mediaType: { type: String, required: true, enum: ['photo', 'video'] },
    originalFilename: { type: String, required: true, trim: true },
    detectedMimeType: { type: String, required: true, trim: true },
    fileExtension: { type: String, required: true, trim: true, lowercase: true },
    fileSizeBytes: { type: Number, required: true, min: 0 },
    sha256Checksum: { type: String, trim: true, lowercase: true },
    capturedAt: { type: Date },
    uploadedAt: { type: Date },
    width: { type: Number },
    height: { type: Number },
    durationSec: { type: Number },
    frameRate: { type: Number },
    videoCodec: { type: String, trim: true },
    audioCodec: { type: String, trim: true },
    browserPlayable: { type: Boolean },
    requiresProxyTranscode: { type: Boolean },
    orientation: { type: Number },
    exifMetadata: { type: Schema.Types.Mixed },
    uploadStatus: {
      type: String,
      required: true,
      enum: ['pending', 'uploading', 'uploaded', 'failed', 'cancelled', 'expired'],
      default: 'pending',
    },
    processingStatus: {
      type: String,
      required: true,
      enum: ['pending', 'validating', 'processing', 'ready', 'partially_ready', 'failed', 'unsupported'],
      default: 'pending',
    },
    publicationStatus: {
      type: String,
      required: true,
      enum: ['private', 'pending_eligibility', 'eligible', 'published', 'unpublished', 'expired'],
      default: 'private',
    },
    aiStatus: {
      type: String,
      required: true,
      enum: ['not_requested', 'awaiting_eligibility', 'queued', 'processing', 'completed', 'failed'],
      default: 'not_requested',
    },
    duplicateOfMediaId: { type: Schema.Types.ObjectId, ref: 'Media' },
    processingErrorCode: { type: String, trim: true },
    processingErrorMessage: { type: String, trim: true },
    retentionSnapshot: {
      sourceCopyDays: { type: Number, required: true, default: 7 },
      previewDays: { type: Number, required: true, default: 15 },
      thumbnailDays: { type: Number, required: true, default: 15 },
      videoDays: { type: Number, required: true, default: 7 },
    },
    expiresAt: { type: Date, required: true },
    deletedAt: { type: Date },
  },
  { timestamps: true, collection: 'media' }
);

mediaSchema.index({ studioId: 1, eventId: 1, _id: -1 });
mediaSchema.index({ studioId: 1, eventId: 1, subEventId: 1, _id: -1 });
mediaSchema.index({ studioId: 1, eventId: 1, processingStatus: 1 });
mediaSchema.index({ studioId: 1, eventId: 1, sha256Checksum: 1 });
mediaSchema.index({ expiresAt: 1 });

export const MediaModel: Model<MediaDocument> =
  (mongoose.models.Media as Model<MediaDocument> | undefined) ||
  mongoose.model<MediaDocument>('Media', mediaSchema);
