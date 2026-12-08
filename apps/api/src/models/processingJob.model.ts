import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { ProcessingJobStatus, ProcessingJobType } from '@spotmypic/shared-types';

export interface ProcessingJobDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  mediaId: Types.ObjectId;
  jobType: ProcessingJobType;
  idempotencyKey: string;
  status: ProcessingJobStatus;
  attemptCount: number;
  maxAttempts: number;
  priority: number;
  scheduledAt: Date;
  leaseExpiresAt?: Date;
  workerId?: string;
  sanitizedErrorCode?: string;
  sanitizedErrorMessage?: string;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const processingJobSchema = new Schema<ProcessingJobDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    mediaId: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
    jobType: {
      type: String,
      required: true,
      enum: ['validate_media', 'process_image', 'process_video'],
    },
    idempotencyKey: { type: String, required: true, unique: true },
    status: {
      type: String,
      required: true,
      enum: ['queued', 'leased', 'completed', 'failed', 'dead_letter', 'cancelled'],
      default: 'queued',
    },
    attemptCount: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 3, min: 1 },
    priority: { type: Number, default: 10 },
    scheduledAt: { type: Date, required: true, default: () => new Date() },
    leaseExpiresAt: { type: Date },
    workerId: { type: String, trim: true },
    sanitizedErrorCode: { type: String, trim: true },
    sanitizedErrorMessage: { type: String, trim: true },
    completedAt: { type: Date },
  },
  { timestamps: true, collection: 'processingJobs' }
);

processingJobSchema.index({ status: 1, scheduledAt: 1, priority: 1 });
processingJobSchema.index({ studioId: 1, eventId: 1, status: 1 });

export const ProcessingJobModel: Model<ProcessingJobDocument> =
  (mongoose.models.ProcessingJob as Model<ProcessingJobDocument> | undefined) ||
  mongoose.model<ProcessingJobDocument>('ProcessingJob', processingJobSchema);
