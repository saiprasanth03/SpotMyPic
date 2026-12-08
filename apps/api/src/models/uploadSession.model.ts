import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type {
  StorageProviderName,
  UploadSessionStatus,
  UploadSource,
} from '@spotmypic/shared-types';

export interface UploadSessionDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  subEventId?: Types.ObjectId | null;
  mediaId: Types.ObjectId;
  authorizedUserId: Types.ObjectId;
  authorizedMembershipId: Types.ObjectId;
  deviceId?: string;
  uploadSource: UploadSource;
  targetVariantType: 'source_copy' | 'optimized_preview';
  storageProvider: StorageProviderName;
  storageObjectKey: string;
  originalFilename: string;
  declaredMimeType: string;
  expectedSizeBytes: number;
  reservedStorageBytes: number;
  expectedSha256?: string;
  multipart: boolean;
  multipartUploadId?: string;
  uploadedParts: { partNumber: number; etag: string; sizeBytes: number }[];
  idempotencyKey: string;
  status: UploadSessionStatus;
  expiresAt: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const uploadSessionSchema = new Schema<UploadSessionDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    subEventId: { type: Schema.Types.ObjectId, ref: 'SubEvent', default: null },
    mediaId: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
    authorizedUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorizedMembershipId: {
      type: Schema.Types.ObjectId,
      ref: 'StudioMembership',
      required: true,
    },
    deviceId: { type: String, trim: true },
    uploadSource: { type: String, required: true, default: 'web_manual' },
    targetVariantType: {
      type: String,
      required: true,
      enum: ['source_copy', 'optimized_preview'],
      default: 'source_copy',
    },
    storageProvider: { type: String, required: true, enum: ['local', 's3'] },
    storageObjectKey: { type: String, required: true },
    originalFilename: { type: String, required: true },
    declaredMimeType: { type: String, required: true },
    expectedSizeBytes: { type: Number, required: true, min: 1 },
    reservedStorageBytes: { type: Number, required: true, min: 0 },
    expectedSha256: { type: String, trim: true, lowercase: true },
    multipart: { type: Boolean, default: false },
    multipartUploadId: { type: String },
    uploadedParts: {
      type: [
        {
          partNumber: Number,
          etag: String,
          sizeBytes: Number,
        },
      ],
      default: [],
    },
    idempotencyKey: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ['initialized', 'uploading', 'completed', 'failed', 'aborted', 'expired'],
      default: 'initialized',
    },
    expiresAt: { type: Date, required: true },
    completedAt: { type: Date },
  },
  { timestamps: true, collection: 'uploadSessions' }
);

uploadSessionSchema.index({ studioId: 1, idempotencyKey: 1 }, { unique: true });
uploadSessionSchema.index({ studioId: 1, eventId: 1, status: 1 });
uploadSessionSchema.index({ status: 1, expiresAt: 1 });

export const UploadSessionModel: Model<UploadSessionDocument> =
  (mongoose.models.UploadSession as Model<UploadSessionDocument> | undefined) ||
  mongoose.model<UploadSessionDocument>('UploadSession', uploadSessionSchema);
