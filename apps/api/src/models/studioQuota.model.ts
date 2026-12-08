import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface StudioQuotaDocument extends Document {
  studioId: Types.ObjectId;
  maxStorageBytes: number;
  maxEvents: number;
  maxTeamMembers: number;
  maxAiOpsMonthly: number;
  maxVideoMinutesMonthly: number;
  maxDownloadBytesMonthly: number;
  maxRetentionDays: number;
  maxDevices: number;
  usedStorageBytes: number;
  reservedStorageBytes: number;
  sourceCopyBytes: number;
  previewBytes: number;
  thumbnailBytes: number;
  videoBytes: number;
  processingTempBytes: number;
  usedEvents: number;
  usedTeamMembers: number;
  usedAiOpsMonthly: number;
  usedVideoMinutesMonthly: number;
  usedDownloadBytesMonthly: number;
  processingPaused: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const studioQuotaSchema = new Schema<StudioQuotaDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true, unique: true },
    maxStorageBytes: { type: Number, required: true },
    maxEvents: { type: Number, required: true },
    maxTeamMembers: { type: Number, required: true },
    maxAiOpsMonthly: { type: Number, required: true },
    maxVideoMinutesMonthly: { type: Number, required: true },
    maxDownloadBytesMonthly: { type: Number, required: true },
    maxRetentionDays: { type: Number, required: true },
    maxDevices: { type: Number, required: true },
    usedStorageBytes: { type: Number, default: 0, min: 0 },
    reservedStorageBytes: { type: Number, default: 0, min: 0 },
    sourceCopyBytes: { type: Number, default: 0, min: 0 },
    previewBytes: { type: Number, default: 0, min: 0 },
    thumbnailBytes: { type: Number, default: 0, min: 0 },
    videoBytes: { type: Number, default: 0, min: 0 },
    processingTempBytes: { type: Number, default: 0, min: 0 },
    usedEvents: { type: Number, default: 0, min: 0 },
    usedTeamMembers: { type: Number, default: 1, min: 0 },
    usedAiOpsMonthly: { type: Number, default: 0 },
    usedVideoMinutesMonthly: { type: Number, default: 0 },
    usedDownloadBytesMonthly: { type: Number, default: 0 },
    processingPaused: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'studioQuotas' }
);

export const StudioQuotaModel: Model<StudioQuotaDocument> =
  (mongoose.models.StudioQuota as Model<StudioQuotaDocument> | undefined) ||
  mongoose.model<StudioQuotaDocument>('StudioQuota', studioQuotaSchema);
